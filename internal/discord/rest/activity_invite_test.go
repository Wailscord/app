package rest

import (
	"context"
	"encoding/base64"
	"errors"
	"io"
	"strings"
	"testing"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/httpx"
	types "github.com/Wailscord/app/sdk/discord"
)

const goodActivityInvite = `{"code":"test-code_9","guild":{"id":"10"},"channel":{"id":"20"},"target_type":2,"target_application":{"id":"42"}}`

func activityInvitePost(t *testing.T, req *httpx.Request, path, location string) string {
	t.Helper()
	var want string
	if location != "" {
		want = base64.StdEncoding.EncodeToString([]byte(`{"location":"` + location + `"}`))
	}
	if req.Method != "POST" || req.Path != path || req.Header.Get("X-Context-Properties") != want {
		t.Fatalf("unexpected invite request: %s %s, context %q", req.Method, req.Path, req.Header.Get("X-Context-Properties"))
	}
	body, err := io.ReadAll(req.Body)
	if err != nil {
		t.Fatal(err)
	}
	return string(body)
}

func TestCreateActivityInvite(t *testing.T) {
	response := goodActivityInvite
	calls := 0
	client := New(activityDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		calls++
		body := activityInvitePost(t, req, "/channels/20/invites", "")
		if body != `{"max_age":86400,"max_uses":1,"temporary":true,"target_type":2,"target_application_id":"42"}` {
			t.Fatalf("wrong activity target: %s", body)
		}
		return &httpx.Response{Status: 200, Body: []byte(response)}, nil
	}))
	b := &bus.Bus{}
	defer b.Subscribe(TraceTopic, func(bus.Event) { t.Error("activity invite leaked into tracing") })()
	client.SetBus(b)
	opts := ActivityInviteOptions{MaxAge: 86400, MaxUses: 1, Temporary: true}
	if code, err := client.CreateActivityInvite(t.Context(), 42, 10, 20, opts); err != nil || code != "test-code_9" {
		t.Fatalf("valid activity link failed: %s %v", code, err)
	}
	for _, bad := range []ActivityInviteOptions{{MaxAge: -1}, {MaxUses: 101}, {MaxUses: -1}, {MaxAge: 604801}} {
		if _, err := client.CreateActivityInvite(t.Context(), 42, 10, 20, bad); err == nil || calls != 1 {
			t.Fatal("invalid options reached Discord")
		}
	}
	for from, to := range map[string]string{
		`"42"`: `"43"`, `"20"`: `"21"`, `"10"`: `"11"`, `"target_type":2`: `"target_type":1`,
		`"test-code_9"`: `"test-code_9?x"`, `"code"`: `"expires_at":"1970-01-01T00:00:00Z","code"`,
	} {
		response = strings.Replace(goodActivityInvite, from, to, 1)
		if code, err := client.CreateActivityInvite(t.Context(), 42, 10, 20, opts); err == nil || code != "" || strings.Contains(err.Error(), "test-code_9") {
			t.Errorf("returned a mismatched or expired invite for %s", from)
		}
	}
}

func TestCreateActivityRoomLink(t *testing.T) {
	calls := 0
	client := New(activityDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		calls++
		body := activityInvitePost(t, req, "/channels/20/invites", "Context Menu")
		if body != `{"max_age":0,"max_uses":0,"temporary":false,"target_type":2,"target_application_id":"42"}` {
			t.Fatalf("missing explicit invite form choices: %s", body)
		}
		return &httpx.Response{Status: 200, Body: []byte(goodActivityInvite)}, nil
	}))
	b := &bus.Bus{}
	defer b.Subscribe(TraceTopic, func(bus.Event) { t.Error("room invite entered tracing") })()
	client.SetBus(b)
	for _, opts := range []ActivityInviteOptions{{MaxAge: -1}, {MaxAge: 604801}, {MaxUses: -1}, {MaxUses: 101}} {
		if code, err := client.CreateActivityRoomLink(t.Context(), 42, 10, 20, opts); err == nil || code != "" || calls != 0 {
			t.Fatal("invalid voice invite options reached Discord")
		}
	}
	code, err := client.CreateActivityRoomLink(t.Context(), 42, 10, 20, ActivityInviteOptions{})
	if err != nil || code != "test-code_9" || calls != 1 {
		t.Fatalf("voice link creation: code = %q, err = %v, requests = %d", code, err, calls)
	}
}

const defaultActivityInvite = `{"target_type":2,"target_application_id":"42"}`

func activityInviteMessage(t *testing.T, req *httpx.Request, location, content string) string {
	t.Helper()
	body := activityInvitePost(t, req, "/channels/30/messages", location)
	nonce, err := decodeField([]byte(body), "nonce")
	if err != nil || nonce == "" || body != `{"mobile_network_type":"unknown","content":"`+content+`","nonce":"`+nonce+`","tts":false,"allowed_mentions":{"parse":[],"replied_user":false},"flags":0}` {
		t.Fatalf("unexpected invite message: %s", body)
	}
	return nonce
}

func TestShareActivityRoomLink(t *testing.T) {
	const receipt = `{"id":"40","channel_id":"30","author":{"id":"11"},"nonce":"$nonce"}`
	for _, tc := range []struct {
		name, invite, message string
		wantOK                bool
	}{
		{"shared", goodActivityInvite, receipt, true},
		{"invite failure", "", "", false},
		{"invalid code", strings.Replace(goodActivityInvite, "test-code_9", "test-code_9?x", 1), "", false},
		{"wrong source", strings.Replace(goodActivityInvite, `"20"`, `"30"`, 1), "", false},
		{"message failure", goodActivityInvite, "", false},
		{"wrong nonce", goodActivityInvite, strings.Replace(receipt, "$nonce", "other", 1), false},
		{"wrong account", goodActivityInvite, strings.Replace(receipt, `"11"`, `"12"`, 1), false},
		{"wrong destination", goodActivityInvite, strings.Replace(receipt, `"30"`, `"20"`, 1), false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			checks, calls := 0, 0
			client := New(activityDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
				calls++
				if checks != calls {
					t.Fatal("request without a fresh approval check")
				}
				var reply string
				switch calls {
				case 1:
					if body := activityInvitePost(t, req, "/channels/20/invites", "Context Menu"); body != defaultActivityInvite {
						t.Fatalf("expected server invite defaults, got %s", body)
					}
					reply = tc.invite
				case 2:
					nonce := activityInviteMessage(t, req, "Context Menu", "https://discord.gg/test-code_9")
					reply = strings.Replace(tc.message, "$nonce", nonce, 1)
				default:
					t.Fatal("retried a room invitation")
				}
				if reply == "" {
					return nil, &httpx.APIError{Status: 502, Message: "https://discord.gg/test-code_9"}
				}
				return &httpx.Response{Status: 200, Body: []byte(reply)}, nil
			}))
			b := &bus.Bus{}
			defer b.Subscribe(TraceTopic, func(bus.Event) { t.Error("room share entered tracing") })()
			client.SetBus(b)
			err := client.ShareActivityRoomLink(t.Context(), 11, 42, 10, 20, 30, func() error {
				checks++
				return nil
			})
			wantCalls := 1
			if tc.invite == goodActivityInvite {
				wantCalls = 2
			}
			if calls != wantCalls || (err == nil) != tc.wantOK || err != nil && strings.Contains(err.Error(), "test-code_9") {
				t.Fatalf("requests = %d, want %d; err = %v", calls, wantCalls, err)
			}
		})
	}
}

func TestShareActivityRoomLinkRevoked(t *testing.T) {
	for _, revoke := range []int{1, 2} {
		checks, calls := 0, 0
		client := New(activityDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
			calls++
			if calls >= revoke || req.Path != "/channels/20/invites" {
				t.Fatal("invitation proceeded after revocation")
			}
			return &httpx.Response{Status: 200, Body: []byte(goodActivityInvite)}, nil
		}))
		revoked := errors.New("approval revoked")
		err := client.ShareActivityRoomLink(t.Context(), 11, 42, 10, 20, 30, func() error {
			checks++
			if checks == revoke {
				return revoked
			}
			return nil
		})
		if !errors.Is(err, revoked) || calls != revoke-1 {
			t.Fatalf("revoked at check %d: calls = %d, err = %v", revoke, calls, err)
		}
	}
}

func TestInviteActivityFriendLocation(t *testing.T) {
	const location = "RPC_ACTIVITY_INVITE_USER"
	calls := 0
	client := New(activityDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		calls++
		var reply string
		switch calls {
		case 1:
			if body := activityInvitePost(t, req, "/channels/20/invites", location); body != defaultActivityInvite {
				t.Fatalf("friend invite payload = %s", body)
			}
			reply = goodActivityInvite
		case 2:
			if body := activityInvitePost(t, req, "/users/@me/channels", ""); body != `{"recipients":["50"]}` {
				t.Fatalf("friend conversation payload = %s", body)
			}
			reply = `{"type":1,"id":"30"}`
		case 3:
			nonce := activityInviteMessage(t, req, location, `Join me\nhttps://discord.gg/test-code_9`)
			reply = `{"id":"40","channel_id":"30","author":{"id":"11"},"nonce":"` + nonce + `"}`
		default:
			t.Fatal("unexpected friend invitation request")
		}
		return &httpx.Response{Status: 200, Body: []byte(reply)}, nil
	}))
	err := client.InviteActivityFriend(t.Context(), 11, 42, 10, 20, 50, "Join me", func(*types.Channel) error { return nil })
	if err != nil || calls != 3 {
		t.Fatalf("friend invitation: calls = %d, err = %v", calls, err)
	}
}
