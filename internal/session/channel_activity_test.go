package session

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"testing/synctest"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	types "github.com/Wailscord/app/sdk/discord"
)

const (
	channelReady = `{"session_id":"here","user":{"id":"10"},"guilds":[{"id":"100","owner_id":"10","channels":[{"id":"101","type":0},{"id":"102","type":2}]}],"private_channels":[{"id":"201","type":1,"recipients":[{"id":"11"}]}]}`
	channelV2    = "EMBEDDED_ACTIVITY_UPDATE_V2"
	channelRoom  = `{"application_id":"42","launch_id":"900","composite_instance_id":"pc:201:900","location":{"id":"room-201","kind":"pc","channel_id":"201"},"content_classification":{"loaded":true},"participants":[{"user_id":"11","session_id":"peer","member":{"nick":"peer"}}]}`
	channelSelf  = `{"user_id":"10","session_id":"here"}`
)

func channelTestSession(t *testing.T) *Session {
	t.Helper()
	s := statusSession(t.Context())
	s.userID, s.token = "10", "original-login"
	s.ready.Store(true)
	raw := json.RawMessage(channelReady)
	if err := s.st.Apply("READY", raw); err != nil {
		t.Fatal(err)
	}
	s.beginEmbeddedActivityReady(raw)
	s.onEmbeddedActivityDispatch(gateway.Dispatch{Type: "READY", Data: raw})
	t.Cleanup(func() {
		s.mu.Lock()
		s.clearEmbeddedActivitiesLocked()
		s.mu.Unlock()
	})
	return s
}

func activityUpdate(s *Session, data string) {
	s.onDispatch(gateway.Dispatch{Type: channelV2, Data: json.RawMessage(data)})
}

func channelWithSelf() string {
	return strings.Replace(channelRoom, `"participants":[`, `"participants":[`+channelSelf+`,`, 1)
}

func joinTestRoom(ctx context.Context, s *Session, ticket func(context.Context) error) (*ChannelActivity, error) {
	return s.JoinChannelActivity(ctx, 10, "here", 42, ChannelActivityTarget{ChannelID: 201, InstanceID: "pc:201:900"}, ticket)
}

func TestChannelActivityEarlyConfirmationAndOrderedLeave(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s := channelTestSession(t)
		activityUpdate(s, channelRoom)
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		ticket := false
		var leaves int
		s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
			if !ticket || req.Method != http.MethodPost || req.Header.Get("Authorization") != "original-login" {
				t.Errorf("unexpected request before authorization: %s %s", req.Method, req.Path)
			}
			switch req.Path {
			case "/activities/201/42":
				activityUpdate(s, channelWithSelf())
			case "/applications/42/activities/room-201/instances/900/leave":
				leaves++
				if body, err := io.ReadAll(req.Body); err != nil || string(body) != `{"session_id":"here"}` {
					t.Errorf("leave body = %s, error = %v", body, err)
				}
			default:
				t.Errorf("unexpected path %s", req.Path)
			}
			return &httpx.Response{Status: 204}, nil
		}))
		a, err := joinTestRoom(ctx, s, func(context.Context) error { ticket = true; return nil })
		if err != nil {
			t.Fatal(err)
		}
		cancel()
		synctest.Wait()
		row, ok := a.Instance()
		if !ok || row.LaunchID != "900" || len(row.Participants) != 2 {
			t.Fatalf("startup cancellation lost confirmed membership: %+v", row)
		}
		row.Participants[0].UserID = 20
		row.Participants[1].Member[0] = '['
		row.Classification[0] = '['
		latest, ok := a.Instance()
		if !ok || latest.Participants[0].UserID != 10 || string(latest.Participants[1].Member) != `{"nick":"peer"}` || string(latest.Classification) != `{"loaded":true}` {
			t.Fatalf("caller mutated gateway snapshot: %+v", latest)
		}
		if _, err := s.OpenEmbeddedActivity(10, "here", 42, latest.InstanceID); err == nil {
			t.Fatal("MAIN membership granted a Whiteboard lease")
		}
		activityUpdate(s, strings.ReplaceAll(channelWithSelf(), "peer", "middle"))
		activityUpdate(s, strings.ReplaceAll(channelWithSelf(), "peer", "latest"))
		select {
		case <-a.Updates():
		default:
			t.Fatal("participant change was lost")
		}
		if row, ok := a.Instance(); !ok || row.Participants[1].SessionID != "latest" {
			t.Fatalf("stale participants: %+v", row)
		}
		a.Close()
		a.Close()
		<-a.Done()
		synctest.Wait()
		select {
		case <-a.Updates():
			t.Fatal("participant updates did not coalesce or Updates closed")
		default:
		}
		if _, ok := a.Instance(); ok || leaves != 1 {
			t.Fatalf("closed membership valid = %t, leaves = %d", ok, leaves)
		}
	})
}

func TestChannelActivityRequiresPrivateV2AndREST(t *testing.T) {
	for _, tc := range []struct {
		name   string
		fail   bool
		update string
	}{
		{"REST failure after self", true, channelWithSelf()},
		{"different gateway session", false, strings.Replace(channelWithSelf(), "here", "away", 1)},
		{"changed launch", false, strings.Replace(channelWithSelf(), `"launch_id":"900"`, `"launch_id":"901"`, 1)},
		{"changed composite", false, strings.Replace(channelWithSelf(), "pc:201:900", "pc:201:901", 1)},
		{"changed kind", false, strings.Replace(channelWithSelf(), `"kind":"pc"`, `"kind":"gc"`, 1)},
		{"changed channel", false, strings.Replace(channelWithSelf(), `"channel_id":"201"`, `"channel_id":"202"`, 1)},
		{"end before confirmation", false, `{"application_id":"42","location":{"id":"room-201"}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				s := channelTestSession(t)
				activityUpdate(s, channelRoom)
				requests := 0
				s.rest = rest.New(settingsDoer(func(_ context.Context, _ *httpx.Request) (*httpx.Response, error) {
					requests++
					s.bus.Publish(TopicDispatchPrefix+channelV2, gateway.Dispatch{Type: channelV2, Data: json.RawMessage(channelWithSelf())})
					activityUpdate(s, `{"instance":`+channelWithSelf()+`}`)
					activityUpdate(s, tc.update)
					if tc.fail {
						return nil, errors.New("join rejected")
					}
					return &httpx.Response{Status: 204}, nil
				}))
				a, err := joinTestRoom(t.Context(), s, func(context.Context) error { return nil })
				synctest.Wait()
				if a != nil || err == nil || requests != 1 {
					t.Fatalf("unconfirmed join: membership = %v, error = %v, requests = %d", a != nil, err, requests)
				}
			})
		})
	}
}

func TestChannelActivityNoTicketForStaleTarget(t *testing.T) {
	for _, tc := range []struct {
		name, row, instance string
	}{
		{"missing", "", "pc:201:900"},
		{"start over live room", channelRoom, ""},
		{"wrong room", channelRoom, "pc:201:99"},
		{"already participating", channelWithSelf(), "pc:201:900"},
		{"another device", strings.Replace(channelWithSelf(), "here", "away", 1), "pc:201:900"},
		{"invalid location", strings.Replace(channelRoom, "room-201", "../target", 1), "pc:201:900"},
		{"invalid launch", strings.Replace(channelRoom, `"launch_id":"900"`, `"launch_id":"900%2Fleave"`, 1), "pc:201:900"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := channelTestSession(t)
			if tc.row != "" {
				activityUpdate(s, tc.row)
			}
			target := ChannelActivityTarget{ChannelID: 201, InstanceID: tc.instance}
			if _, err := s.JoinChannelActivity(t.Context(), 10, "here", 42, target, func(context.Context) error {
				t.Fatal("requested a ticket for an unauthorized activity")
				return nil
			}); err == nil {
				t.Fatal("invalid target accepted")
			}
		})
	}
}

func TestChannelActivityBotDMMustArriveOnCurrentGateway(t *testing.T) {
	const created = `{"id":"202","type":1,"recipients":[{"id":"12","bot":true}]}`
	for _, scenario := range []string{"confirmed", "wrong recipient", "replacement READY", "timeout"} {
		t.Run(scenario, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				s := channelTestSession(t)
				ticket := errors.New("ticket refused")
				result := make(chan error, 1)
				go func() {
					target := ChannelActivityTarget{ChannelID: 202, BotID: 12}
					_, err := s.JoinChannelActivity(t.Context(), 10, "here", 42, target, func(context.Context) error { return ticket })
					result <- err
				}()
				synctest.Wait()
				d := gateway.Dispatch{Type: "CHANNEL_CREATE", Data: json.RawMessage(created)}
				s.bus.Publish(TopicDispatchPrefix+d.Type, d)
				synctest.Wait()
				select {
				case err := <-result:
					t.Fatalf("finished without gateway authority: %v", err)
				default:
				}
				switch scenario {
				case "confirmed":
					s.onDispatch(d)
				case "wrong recipient":
					d.Data = json.RawMessage(strings.Replace(created, `"12"`, `"13"`, 1))
					s.onDispatch(d)
				case "replacement READY":
					s.beginEmbeddedActivityReady(json.RawMessage(channelReady))
					s.onDispatch(d)
				}
				err := <-result
				if err == nil || errors.Is(err, ticket) != (scenario == "confirmed") {
					t.Fatalf("ticket gate returned %v", err)
				}
			})
		})
	}
}

func TestChannelActivityStartWaitsForOwnNonce(t *testing.T) {
	for _, scenario := range []string{"joined", "foreign", "canceled", "canceled foreign"} {
		t.Run(scenario, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				s := channelTestSession(t)
				ctx, cancel := context.WithCancel(t.Context())
				defer cancel()
				var nonce string
				leaves := 0
				s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
					switch req.Path {
					case activityAppIndexPath:
						return &httpx.Response{Status: 200, Body: []byte(activityIndex(activityIndexApp, activityLaunchCommand))}, nil
					case activityUserIndexPath:
						return &httpx.Response{Status: 200, Body: []byte(emptyActivityIndex)}, nil
					case "/interactions":
						var body struct{ Nonce string }
						if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
							return nil, err
						}
						nonce = body.Nonce
					case "/applications/42/activities/room-201/instances/900/leave":
						leaves++
					default:
						t.Errorf("unexpected request %s", req.Path)
					}
					return &httpx.Response{Status: 204}, nil
				}))
				type outcome struct {
					a   *ChannelActivity
					err error
				}
				done := make(chan outcome, 1)
				go func() {
					a, err := s.JoinChannelActivity(ctx, 10, "here", 42, ChannelActivityTarget{ChannelID: 201}, func(context.Context) error { return nil })
					done <- outcome{a, err}
				}()
				synctest.Wait()
				if nonce == "" || len(done) != 0 {
					t.Fatal("start did not wait for Discord after the interaction")
				}
				s.bus.Publish(TopicDispatchPrefix+channelV2, gateway.Dispatch{Type: channelV2, Data: json.RawMessage(channelWithSelf())})
				synctest.Wait()
				if len(done) != 0 {
					t.Fatal("local event authorized a start")
				}
				if strings.HasPrefix(scenario, "canceled") {
					cancel()
					synctest.Wait()
					if len(done) == 0 {
						t.Fatal("cancellation did not release the caller")
					}
				}
				if strings.HasSuffix(scenario, "foreign") {
					nonce = "foreign"
				}
				activityUpdate(s, strings.Replace(channelWithSelf(), `"here"`, `"here","nonce":"`+nonce+`"`, 1))
				out := <-done
				if (out.a != nil) != (scenario == "joined") || (out.err == nil) != (scenario == "joined") {
					t.Fatalf("membership = %t, error = %v", out.a != nil, out.err)
				}
				if out.a != nil {
					out.a.Close()
				}
				synctest.Wait()
				if leaves > 1 || (leaves == 0) != strings.HasSuffix(scenario, "foreign") {
					t.Fatalf("leaves = %d", leaves)
				}
			})
		})
	}
}

func TestChannelActivityLoadedContentRequiredByFilter(t *testing.T) {
	var row types.ActivityInstance
	if err := json.Unmarshal([]byte(channelRoom), &row); err != nil {
		t.Fatal(err)
	}
	a := &ChannelActivity{target: ChannelActivityTarget{ChannelID: 201}, filter: true}
	for _, tc := range []struct {
		raw  string
		want bool
	}{
		{"", false},
		{`{"loaded":false}`, false},
		{`{"loaded":true,"data":{"discord_classifications":"8"}}`, false},
		{`{"loaded":true,"data":{"discord_classifications":"invalid"}}`, false},
		{`{"loaded":true,"data":null}`, true},
		{`{"loaded":true,"data":{"discord_classifications":"38"}}`, true},
	} {
		row.Classification = json.RawMessage(tc.raw)
		if got := a.validInstance(row); got != tc.want {
			t.Errorf("classification %s accepted = %t, want %t", tc.raw, got, tc.want)
		}
	}
}

func TestChannelActivityTicketCannotOutliveAccess(t *testing.T) {
	s := channelTestSession(t)
	activityUpdate(s, channelRoom)
	s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		t.Fatalf("sent %s after access changed", req.Path)
		return nil, nil
	}))
	_, err := joinTestRoom(t.Context(), s, func(context.Context) error {
		s.onDispatch(gateway.Dispatch{Type: "RELATIONSHIP_ADD", Data: json.RawMessage(`{"id":"11","user_ignored":true}`)})
		return nil
	})
	if err == nil {
		t.Fatal("accepted a ticket issued after the recipient was ignored")
	}
}

func TestChannelActivityRequiresLocalVoiceOwner(t *testing.T) {
	s := channelTestSession(t)
	s.onDispatch(gateway.Dispatch{Type: "VOICE_STATE_UPDATE", Data: json.RawMessage(`{"guild_id":"100","channel_id":"102","user_id":"10","session_id":"here"}`)})
	refused := errors.New("ticket refused")
	request := func() error {
		_, err := s.JoinChannelActivity(t.Context(), 10, "here", 42, ChannelActivityTarget{GuildID: 100, ChannelID: 102}, func(context.Context) error { return refused })
		return err
	}
	if err := request(); err == nil || errors.Is(err, refused) {
		t.Fatalf("voice roster alone reached ticket: %v", err)
	}
	s.call = &voiceCall{account: 10, guild: 100, channel: 102, st: s.st, session: "here", joined: true, ctx: t.Context()}
	if err := request(); !errors.Is(err, refused) {
		t.Fatalf("local voice owner could not reach ticket: %v", err)
	}
}

func TestChannelActivityPrivateDispatchRevokesSynchronously(t *testing.T) {
	for _, tc := range []struct{ event, data string }{
		{channelV2, channelRoom},
		{channelV2, strings.ReplaceAll(channelWithSelf(), "900", "901")},
		{"CHANNEL_DELETE", `{"id":"201"}`},
		{"CHANNEL_UPDATE", `{"id":"201","is_message_request":true}`},
		{"RELATIONSHIP_ADD", `{"id":"11","type":2}`},
		{"USER_UPDATE", `{"id":"12"}`},
		{"READY", channelReady},
		{"disconnect", ""},
	} {
		t.Run(tc.event, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				s := channelTestSession(t)
				activityUpdate(s, channelRoom)
				requests := 0
				s.rest = rest.New(settingsDoer(func(_ context.Context, _ *httpx.Request) (*httpx.Response, error) {
					requests++
					activityUpdate(s, channelWithSelf())
					return &httpx.Response{Status: 204}, nil
				}))
				a, err := joinTestRoom(t.Context(), s, func(context.Context) error { return nil })
				if err != nil {
					t.Fatal(err)
				}
				switch tc.event {
				case "READY":
					s.beginEmbeddedActivityReady(json.RawMessage(tc.data))
				case "disconnect":
					s.onState(gateway.StateChange{State: gateway.StateDisconnected})
				default:
					s.onDispatch(gateway.Dispatch{Type: tc.event, Data: json.RawMessage(tc.data)})
				}
				select {
				case <-a.Done():
				default:
					t.Fatal("revoked activity remained accessible")
				}
				a.Close()
				synctest.Wait()
				if _, ok := a.Instance(); ok || requests != 1 {
					t.Fatalf("stale authority valid = %t, requests = %d", ok, requests)
				}
			})
		})
	}
}
