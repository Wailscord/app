package app

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/url"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/session"
)

func TestMainActivityDeveloperOriginAuthority(t *testing.T) {
	for _, status := range []int{0, 199, 200, 204, 299, 300, 401, 403, 429, 500} {
		t.Run(strconv.Itoa(status), func(t *testing.T) {
			var hosts paymentSDKHosts
			active := true
			lease := testPaymentLease(&hosts, "test", func() bool { return active })
			calls := 0
			rc := rest.New(mainActivityDoer(func(req *httpx.Request) (*httpx.Response, error) {
				calls++
				if req.Method != "GET" || req.Path != "/activities/42/test-mode" {
					t.Fatalf("unexpected developer check: %s %s", req.Method, req.Path)
				}
				return &httpx.Response{Status: status, Body: []byte(`{}`)}, nil
			}))
			h := mainActivityHost{lease: lease, rest: rc, app: mainActivityApplication{ID: 42, Surfaces: []int{0}}}
			if origin, err := h.resolveOrigin(t.Context(), 42); err != nil || origin != "https://42.discordsays.com" || calls != 0 {
				t.Fatal("ordinary application did not stay canonical")
			}
			h.testOrigin = "https://localhost:3000/dev/index.html?room=art"
			origin, err := h.resolveOrigin(t.Context(), 42)
			if status < 200 || status >= 300 {
				if err == nil || h.location.testOrigin != "" || h.location.testURL != "" {
					t.Fatal("denied developer access granted a custom guest")
				}
				return
			}
			if err != nil || origin != "https://localhost:3000" || h.location.testURL != h.testOrigin || calls != 1 {
				t.Fatalf("developer URL lost its verified destination: %q, %v", origin, err)
			}
			for _, target := range []string{"http://localhost:3000/dev?room=art", "http://127.0.0.1:3000/", "http://[::1]:3000/", "https://developer.example/dev?room=art"} {
				h.testOrigin = target
				if _, err := h.resolveOrigin(t.Context(), 42); err != nil || h.location.testURL != target {
					t.Fatalf("developer destination rejected: %q, %v", target, err)
				}
			}
			active = false
			if _, err := h.resolveOrigin(t.Context(), 42); err == nil {
				t.Fatal("expired session retained developer authority")
			}
		})
	}
}

func TestMainActivityDeveloperOriginRejectsForeignAndUnsafeTargets(t *testing.T) {
	var hosts paymentSDKHosts
	lease := testPaymentLease(&hosts, "test", func() bool { return true })
	calls := 0
	rc := rest.New(mainActivityDoer(func(req *httpx.Request) (*httpx.Response, error) {
		calls++
		return &httpx.Response{Status: 204}, nil
	}))
	h := mainActivityHost{lease: lease, rest: rc, app: mainActivityApplication{ID: 42, Surfaces: []int{0}}}
	for _, raw := range []string{"http://developer.example", "https://user:password@localhost:3000", "file:///tmp/game", "https://localhost:3000/\"<"} {
		h.testOrigin = raw
		if _, err := h.resolveOrigin(t.Context(), 42); err == nil {
			t.Fatalf("unsafe developer target accepted: %q", raw)
		}
	}
	h.testOrigin = "https://localhost:3000"
	if _, err := h.resolveOrigin(t.Context(), 43); err == nil || calls != 0 {
		t.Fatal("another application inherited test authority")
	}
	h.app.Surfaces = nil
	if _, err := h.resolveOrigin(t.Context(), 42); err == nil || calls != 0 {
		t.Fatal("non-embedded application gained a guest origin")
	}
}

func TestMainActivityDeveloperOriginSessionChangesDuringCheck(t *testing.T) {
	var hosts paymentSDKHosts
	active := true
	lease := testPaymentLease(&hosts, "test", func() bool { return active })
	rc := rest.New(mainActivityDoer(func(req *httpx.Request) (*httpx.Response, error) {
		active = false
		return &httpx.Response{Status: 204}, nil
	}))
	h := mainActivityHost{lease: lease, rest: rc, app: mainActivityApplication{ID: 42, Surfaces: []int{0}}, testOrigin: "https://localhost:3000"}
	if _, err := h.resolveOrigin(t.Context(), 42); err == nil || h.location.testOrigin != "" {
		t.Fatal("late developer response revived an expired session")
	}
}

func TestMainActivityRequiresLiveDesktopWindow(t *testing.T) {
	s := &AppService{c: &Core{}}
	ctx := t.Context()
	_, start := s.StartMainActivity(ctx, 10, "session", 100, MainActivityPreferences{}, false, MainActivityLink{}, nil, "document")
	_, next := s.NextMainActivityEvent(ctx, "id", "document")
	_, toast := s.NextMainActivityToast(ctx, "id", "document")
	_, invite := s.CreateMainActivityInvite(ctx, "id", "request", rest.ActivityInviteOptions{}, "document")
	_, roomLink := s.CreateActivityRoomLink(ctx, "id", state.ActivityMenuTarget{}, rest.ActivityInviteOptions{}, "document")
	_, send := s.SendMainActivityInvite(ctx, "id", "request", 1, state.GameInviteAudience{}, "document")
	_, moment := s.PreviewMainActivityMoment(ctx, "id", "request", "document")
	_, save := s.SaveMainActivityMenuImage(ctx, "id", "request", "document")
	for _, err := range []error{start, next, toast, invite, roomLink, send, moment, save, s.LayoutMainActivity(ctx, "id", MainActivityBounds{}, "document"),
		s.ShareActivityRoomLink(ctx, "id", state.ActivityMenuTarget{}, "document"),
		s.UploadMainActivityImage(ctx, "id", "request", "", "document"),
		s.CheckMainActivityPurchase(ctx, "id", "request", "document"),
		s.CompleteMainActivityPurchase(ctx, "id", "request", "canceled", nil, "document"),
		s.SendMainActivityShare(ctx, "id", "request", 1, state.GameInviteAudience{}, "", "document"),
		s.CompleteMainActivityConsent(ctx, "id", "request", true, "document"), s.MainActivityViewerMounted(ctx, "id", "request", "document"),
		s.CompleteMainActivityMenu(ctx, "id", "request", "choice", "document"),
		s.StopMainActivity(ctx, "id", "document")} {
		if !errors.Is(err, errNoApp) {
			t.Fatalf("unbound activity request: %v", err)
		}
	}
}

func TestMainActivityPolicy(t *testing.T) {
	var app mainActivityApplication
	if err := json.Unmarshal([]byte(`{"id":"42","name":"Game","flags_new":"9007199254741504","embedded_surfaces":[0,1]}`), &app); err != nil {
		t.Fatal(err)
	}
	adult, teen := true, false
	if !app.eligible(&teen, false) {
		t.Fatal("large decimal bitset lost the MAIN grant")
	}
	app.Flags = "512"
	off := json.Number("0")
	app.FlagsNew = &off
	if app.eligible(&adult, true) {
		t.Fatal("legacy flags overrode current flags")
	}
	if !app.supported(&teen, false) {
		t.Fatal("the contextless bit is not required for a confirmed channel")
	}
	app.FlagsNew = nil
	app.Surfaces = []int{1, 5}
	if !app.supportsSurface(1, &adult, false) {
		t.Fatal("app-only channel required MAIN")
	}
	if app.eligible(&adult, true) {
		t.Fatal("a channel surface enabled MAIN")
	}
	app.Surfaces = []int{2}
	if !app.supportsSurface(voiceChannelSurface, &adult, false) || app.eligible(&adult, true) || app.supportsSurface(appChannelSurface, &adult, false) {
		t.Fatal("voice app was not isolated to its own surface")
	}
	app.Surfaces = []int{0}
	app.Config.Platforms = []string{"ios"}
	if app.eligible(&adult, true) {
		t.Fatal("mobile-only app allowed on desktop")
	}
	app.Config.Platforms = []string{"web"}
	app.Config.AgeGate = true
	if app.eligible(&teen, true) || app.eligible(nil, false) || !app.eligible(nil, true) {
		t.Fatal("age gate did not distinguish unknown from a restricted user")
	}
	app.Classification.Ratings.IGDB.Themes = []int{21}
	if app.eligible(nil, true) || !app.eligible(&adult, false) {
		t.Fatal("content classification bypassed")
	}
	app.Classification.Ratings.IGDB.Themes = nil
	app.Classification.Flags = "16"
	if app.eligible(nil, true) {
		t.Fatal("Discord restricted content allowed after age prompt")
	}
}

func TestMainActivitySharedTarget(t *testing.T) {
	start := session.ChannelActivityTarget{ChannelID: 45, GuildID: 46}
	bot := session.ChannelActivityTarget{ChannelID: 47, BotID: 41}
	join := session.ChannelActivityTarget{ChannelID: 45, GuildID: 46, InstanceID: "gc:45:9"}
	for _, surfaces := range [][]int{{0, 1}, {0, 2}, {0, 1, 2}} {
		a := mainActivityApplication{ID: 42, Name: "Orbit", Surfaces: surfaces}
		if !a.sharedTarget(start) || !a.sharedTarget(bot) {
			t.Fatal("an unused surface without a project disabled a legacy game")
		}
		a.ProjectID = "77"
		if a.sharedTarget(start) || a.sharedTarget(bot) || !a.sharedTarget(join) {
			t.Fatal("project start was confused with an explicit gateway join")
		}
	}
	mask := json.Number("9007199254741504")
	a := mainActivityApplication{ID: 42, Name: "Orbit", Surfaces: []int{0}, Flags: "0", FlagsNew: &mask}
	if a.sharedTarget(start) || a.sharedTarget(bot) || !a.sharedTarget(join) {
		t.Fatal("contextless MAIN enabled a shared start")
	}
	bot.InstanceID = "pc:47:9"
	if a.sharedTarget(bot) {
		t.Fatal("bot fallback borrowed an instance ID")
	}
	mask, a.Flags = "0", "512"
	if !a.sharedTarget(start) || !a.sharedTarget(bot) {
		t.Fatal("a cleared contextless bit still prevented a shared start")
	}
}

func TestMainActivityFrameAndConsentRevocation(t *testing.T) {
	var hosts paymentSDKHosts
	newLease := func(id string) *paymentSDKLease {
		l := testPaymentLease(&hosts, id, func() bool { return true })
		ctx, cancel := context.WithCancel(t.Context())
		l.main = &mainActivityHost{ctx: ctx, cancel: cancel, lease: l, inbox: make(chan string, 1)}
		l.cancelStartup = cancel
		return l
	}
	first, second := newLease("a"), newLease("b")
	if !hosts.track(first) || hosts.track(second) || !hosts.add(first) || hosts.track(second) {
		t.Fatal("more than one MAIN admitted")
	}
	hosts.invalidate(false)
	if first.main.ctx.Err() == nil || first.valid() || hosts.track(second) {
		t.Fatal("old activity survived a new READY")
	}
	third := newLease("c")
	if !hosts.track(third) || !hosts.add(third) {
		t.Fatal("failed to reclaim MAIN after revocation")
	}
	first.revoke()
	if !third.valid() {
		t.Fatal("stale close removed the next activity")
	}
	third.main.receive(2, "loaded")
	if third.valid() {
		t.Fatal("new guest document inherited authorization")
	}
	decision := mainActivityDecision{id: "current", answer: make(chan bool, 1)}
	if decision.decide("other", true) == nil || decision.decide("current", false) != nil || decision.decide("current", true) == nil || <-decision.answer {
		t.Fatal("a stale or repeated approval overrode cancellation")
	}
}

func TestMainActivityPacketLimits(t *testing.T) {
	active := true
	r, frame := reviewGuest(t, "legacy", &active)
	h := r.host
	cmd := mainActivityCommand{Command: "GET_SKUS", Nonce: "catalog"}
	tooLarge := strings.Repeat("é", mainActivityReplyLimit/2)
	if !h.post(cmd.reply(tooLarge)) || len(frame.packets) != 1 || len(frame.packets[0]) > 256 {
		t.Fatal("oversized response closed the guest or leaked a partial catalog")
	}
	var data [2]json.RawMessage
	var failure struct {
		Cmd, Nonce, Evt string
		Data            mainActivityError
	}
	if json.Unmarshal([]byte(frame.packets[0]), &data) != nil || json.Unmarshal(data[1], &failure) != nil || failure.Cmd != cmd.Command ||
		failure.Nonce != cmd.Nonce || failure.Evt != "ERROR" || failure.Data.Code != 1000 || !h.post(cmd.reply([]string{"ok"})) {
		t.Fatal("oversized command did not leave the guest usable with a correlated error")
	}
	if h.post(activityDispatch(participantEvent, tooLarge)) || len(frame.packets) != 2 {
		t.Fatal("oversized event silently skipped or delivered")
	}
	h.inbox = make(chan string, 1)
	packet := strings.Repeat("x", 64<<10)
	h.receive(1, packet)
	if !h.lease.valid() || len(h.inbox) != 1 || <-h.inbox != packet {
		t.Fatal("request at the guest limit refused")
	}
	h.receive(1, packet+"x")
	if h.lease.valid() || len(h.inbox) != 0 {
		t.Fatal("larger responses increased guest request authority")
	}
}

func TestMainActivityGuestCloseCancelsPendingConsent(t *testing.T) {
	var hosts paymentSDKHosts
	lease := testPaymentLease(&hosts, "active", func() bool { return true })
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	lease.cancelStartup = cancel
	lease.main = &mainActivityHost{
		ctx: ctx, lease: lease, inbox: make(chan string, 1),
		pending: &mainActivityDecision{id: "consent", answer: make(chan bool, 1)},
	}
	if !hosts.track(lease) || !hosts.add(lease) {
		t.Fatal("could not open activity")
	}
	lease.main.receive(1, `[2,{"code":1000}]`)
	if ctx.Err() == nil || hosts.get(lease.info.ID) != nil {
		t.Fatal("approval could still reach a guest after close")
	}
}

func TestNativeGameOAuthPublisherFlags(t *testing.T) {
	for _, tc := range []struct{ fields, want string }{
		{`"flags":8589934592`, "8589934592"},
		{`"flags":"8589934592","flags_new":null`, "8589934592"},
		{`"flags":0,"flags_new":"9223372045444710401"`, "9223372045444710401"},
		{`"flags":8589934592,"flags_new":0`, "0"},
	} {
		raw := []byte(`{"application":{"id":"42","name":"Game",` + tc.fields + `},"user":{"id":"1"}}`)
		app, err := readConsentApplication(raw, 42, 1)
		if err != nil {
			t.Fatal(err)
		}
		wire, err := json.Marshal(app)
		if err != nil || !strings.Contains(string(wire), `"flags_new":"`+tc.want+`"`) {
			t.Errorf("%s: incorrect flags in review: %s (%v)", tc.fields, wire, err)
		}
	}
}

func TestMainActivityConsentDisclosure(t *testing.T) {
	for _, userInstall := range []bool{false, true} {
		t.Run(strconv.FormatBool(userInstall), func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				active := true
				rpc, _ := reviewGuest(t, "review", &active)
				h := rpc.host
				sess, err := session.New(session.Options{DataDir: t.TempDir()})
				if err != nil {
					t.Fatal(err)
				}
				h.session, h.account, h.app.ID = sess, 1, 42
				if err := sess.State().Apply("READY", json.RawMessage(`{"user":{"id":"1","nsfw_allowed":true}}`)); err != nil {
					t.Fatal(err)
				}
				if userInstall {
					h.app.Integrations = map[string]json.RawMessage{"1": json.RawMessage(`{}`)}
				}
				h.rest = rest.New(mainActivityDoer(func(req *httpx.Request) (*httpx.Response, error) {
					if req.Method != "GET" {
						t.Errorf("unexpected consent write to %s", req.Path)
						return &httpx.Response{Status: 403}, nil
					}
					if req.Path == "/applications/42/disclosures" {
						return &httpx.Response{Status: 200, Body: []byte(`{"disclosures":[1,2]}`)}, nil
					}
					return &httpx.Response{Status: 200, Body: []byte(`{"application":{"id":"42","name":"Game","rpc_origins":["private"],"content_classification":{"developer_age_restricted":true}},"user":{"id":"1","username":"private"},"userInstall":true,"scopes":["bot"]}`)}, nil
				}))
				done := make(chan error, 1)
				go func() {
					_, err := h.authorize(json.RawMessage(`{"client_id":"42","scope":["identify","applications.commands"]}`))
					done <- err
				}()
				synctest.Wait()
				if len(h.events) != 1 {
					t.Fatal("expected a consent request")
				}
				consent := (<-h.events).Consent
				if consent == nil || consent.UserInstall != userInstall || strings.Join(consent.Scopes, " ") != "identify applications.commands" || !reflect.DeepEqual(consent.Disclosures, []int{1, 2}) {
					t.Fatalf("incorrect review: %+v", consent)
				}
				wire, err := json.Marshal(consent)
				if err != nil || strings.Contains(string(wire), "private") || !strings.Contains(string(wire), `"name":"Game"`) {
					t.Fatal("incorrect application projection")
				}
				if err := sess.State().Apply("USER_UPDATE", json.RawMessage(`{"id":"1","nsfw_allowed":false}`)); err != nil {
					t.Fatal(err)
				}
				if consent.Application.allowed(sess.State(), 1) || h.pending.decide(consent.ID, true) != nil || <-done == nil {
					t.Fatal("approval survived a changed age restriction")
				}
			})
		})
	}
}

func TestMainActivityOAuthBindsCodeAndScope(t *testing.T) {
	for _, request := range []string{
		`{"client_id":"43","scope":["identify"]}`, `{"client_id":"42","scope":["identify","bot"]}`,
		`{"client_id":"42","scope":["identify","rpc"]}`, `{"client_id":"42","scope":["identify","identify"]}`,
		`{"client_id":"42","scope":["identify"],"redirect_uri":"https://example.org/"}`,
		`{"client_id":"42","scope":["identify"],"response_type":"token"}`,
		`{"client_id":"42","scope":["identify"],"code_challenge_method":"plain","code_challenge":"x"}`,
	} {
		if _, _, err := activityOAuthQuery(json.RawMessage(request), 42, 1); err == nil {
			t.Errorf("allowed %s", request)
		}
	}
	q, _, err := activityOAuthQuery(json.RawMessage(`{"client_id":"42","response_type":"code","prompt":"none","state":"guest","scope":["identify","rpc.activities.write"],"code_challenge_method":"S256","code_challenge":"`+strings.Repeat("a", 43)+`"}`), 42, 1)
	if err != nil || q.Get("scope") != "identify rpc.activities.write" || q.Get("code_challenge_method") != "S256" || q.Get("integration_type") != "1" {
		t.Fatalf("authorized query: %v", err)
	}
	state := q.Get("state")
	if state == "" || state == "guest" {
		t.Fatal("untrusted redirect state")
	}
	location := "https://discord.com/oauth2/authorized?code=test&state=" + url.QueryEscape(state)
	if code, err := activityOAuthCode(location, state); err != nil || code != "test" {
		t.Fatal(err)
	}
	for _, bad := range []string{location + "&error=declined", location + "&state=guest", location + "&code=other", location + "#other", strings.Replace(location, "discord.com", "discord.com.example", 1), strings.Replace(location, "authorized", "authorize", 1), strings.Replace(location, state, "guest", 1)} {
		if _, err := activityOAuthCode(bad, state); err == nil {
			t.Fatal("accepted unbound approval")
		}
	}
}

func TestMainActivityRejectsInvalidLink(t *testing.T) {
	prefs := MainActivityPreferences{Theme: "dark", Density: "cozy", FontScale: 100}
	for _, custom := range []string{
		strings.Repeat("x", 65), strings.Repeat("\U00010000", 32) + "x", "\xff", "\xed\xa0\x80",
		"\x00", "\n", "\x1f", "\x7f", "\u200b", "\u200f", "\u202a", "\u202e", "\u2060", "\u206f", "\ufeff", "\ufffd",
	} {
		link := MainActivityLink{CustomID: "private" + custom}
		if q, err := prefs.query("frame", link); err == nil || q != nil || strings.Contains(err.Error(), "private") {
			t.Errorf("accepted or disclosed invalid custom ID %q", custom)
		}
	}
	for _, referrer := range []string{"0", "0123", "+1", "-1", " 1", "1.0", "1&channel_id=2", "18446744073709551616"} {
		if q, err := prefs.query("frame", MainActivityLink{ReferrerID: referrer}); err == nil || q != nil {
			t.Errorf("accepted invalid referrer %q", referrer)
		}
	}
}

func TestMainActivityChannelFrameContext(t *testing.T) {
	for _, surface := range []int{0, 1, 2} {
		t.Run(strconv.Itoa(surface), func(t *testing.T) { checkChannelFrame(t, surface) })
	}
}

func checkChannelFrame(t *testing.T, surface int) {
	code := strconv.Itoa(surface)
	active := true
	rpc := activityStoreRPC(t, func() bool { return active }, func(req *httpx.Request) (*httpx.Response, error) {
		raw, err := io.ReadAll(req.Body)
		if err != nil || req.Path != "/applications/42/proxy-tickets" || string(raw) != `{"use_stateless_ticket":true,"channel_id":"123","surface":`+code+`}` {
			t.Fatalf("refresh changed the app surface or channel: %s %s", req.Path, raw)
		}
		return &httpx.Response{Status: 200, Body: []byte(`{"ticket":"renewed"}`)}, nil
	})
	h := rpc.host
	prefs := MainActivityPreferences{Theme: "dark", Density: "cozy", FontScale: 100}
	q, err := prefs.query("frame", MainActivityLink{})
	if err != nil {
		t.Fatal(err)
	}
	if surface == 0 {
		h.source.channelID, h.source.guildID = 123, 10
		if h.room().Channel != 0 || h.room().Guild != 0 || h.location.joined() || h.acceptsChannelLink() {
			t.Fatal("MAIN source gained a channel grant")
		}
	} else {
		h.location = mainActivityLocation{surface: surface, guildID: 10, channelID: 123}
		h.location.apply(q)
	}
	if !h.location.matches(q) || q.Get("surface") != code || q.Get("instance_id") != "example-cl-instance" || q.Has("launch_id") || q.Has("location_id") {
		t.Fatalf("app room gained legacy launch fields: %v", q)
	}
	raw, err := json.Marshal(rpc.execute(mainActivityCommand{Command: "GET_CONTEXT"}))
	if err != nil || string(raw) != `{"launch":{},"platform":"desktop","surface":{"channel_id":"123","guild_id":"10","type":`+code+`}}` {
		t.Fatalf("app room SDK surface mismatch: %s %v", raw, err)
	}
	if len(h.participants().Participants) != 0 {
		t.Fatal("the room was presented as a joined game")
	}
	for _, invalid := range []mainActivityCommand{
		{Command: "REQUEST_PROXY_TICKET_REFRESH", Args: json.RawMessage(`{"channel_id":"99"}`)},
		{Command: "REQUEST_PROXY_TICKET_REFRESH", Event: "OTHER"},
	} {
		if e, ok := rpc.execute(invalid).(mainActivityError); !ok || e.Code != 4000 {
			t.Fatal("guest supplied a ticket selector")
		}
	}
	reply := rpc.execute(mainActivityCommand{Command: "REQUEST_PROXY_TICKET_REFRESH"})
	if reply.(map[string]string)["ticket"] != "renewed" {
		t.Fatal("no refreshed ticket")
	}
	if e, ok := rpc.execute(mainActivityCommand{Command: "REQUEST_PROXY_TICKET_REFRESH"}).(mainActivityError); !ok || e.Code != 4002 {
		t.Fatal("immediate repeat bypassed the refresh cooldown")
	}
	active = false
	if _, err := h.frameTicket(t.Context()); err == nil {
		t.Fatal("revoked frame received a ticket")
	}
}

func TestMainActivityLaunchContext(t *testing.T) {
	const getContext = `[1,{"cmd":"GET_CONTEXT","nonce":"ctx","args":{"channel_id":"42","custom_id":"override"}}]`
	prefs := MainActivityPreferences{Theme: "dark", Density: "cozy", FontScale: 100}
	for name, link := range map[string]MainActivityLink{
		"ordinary launch": {},
		"guild source":    {},
		"custom only":     {CustomID: strings.Repeat("\U00010000", 32)},
		"referrer only":   {ReferrerID: "18446744073709551615"},
		"link":            {CustomID: "a+b/#?&channel_id=7", ReferrerID: "123"},
	} {
		t.Run(name, func(t *testing.T) {
			h := &mainActivityHost{frameID: "frame", app: mainActivityApplication{ID: 42}, link: link}
			if name == "guild source" {
				h.source.channelID, h.source.guildID = 123, 10
			}
			q, err := prefs.query(h.frameID, h.link)
			if err != nil {
				t.Fatal(err)
			}
			q.Set("discord_proxy_ticket", "private-ticket")
			h.query = q
			r := mainActivityRPC{host: h}
			hello, _ := r.handle("loaded")
			if len(hello) != 1 || hello[0][0] != 3 || h.query != nil {
				t.Fatal("expected a single use HELLO")
			}
			params := hello[0][1].(map[string]string)
			wantSurface := map[string]any{"type": float64(0)}
			if name == "guild source" {
				if params["channel_id"] != "" || params["guild_id"] != "" || q.Has("channel_id") || q.Has("guild_id") {
					t.Fatal("guild source leaked into the guest URL or HELLO")
				}
				wantSurface["channel_id"], wantSurface["guild_id"] = "123", "10"
			}
			wantLaunch := map[string]any{}
			for key, want := range map[string]string{"custom_id": link.CustomID, "referrer_id": link.ReferrerID} {
				got, present := params[key]
				if got != want || present != (want != "") || q.Get(key) != want || q.Has(key) != present {
					t.Fatalf("incorrect %s in guest URL or HELLO", key)
				}
				if present {
					wantLaunch[key] = want
				}
			}
			if out, _ := r.handle(getContext); len(out) != 0 {
				t.Fatal("context available before frame handshake")
			}
			r.handle(`[0,{"v":1,"frame_id":"frame","client_id":"42"}]`)
			out, _ := r.handle(getContext)
			if len(out) != 1 || out[0][0] != 1 {
				t.Fatal("missing pre-OAuth context")
			}
			wire, err := json.Marshal(out[0][1])
			var got map[string]any
			want := map[string]any{
				"cmd": "GET_CONTEXT", "nonce": "ctx", "evt": nil,
				"data": map[string]any{"surface": wantSurface, "launch": wantLaunch, "platform": "desktop"},
			}
			if err != nil || json.Unmarshal(wire, &got) != nil || !reflect.DeepEqual(got, want) {
				t.Fatalf("unexpected context response: %s (%v)", wire, err)
			}
			for _, cmd := range []string{"GET_CURRENT_USER", "GET_CHANNEL", "SET_ACTIVITY", "REQUEST_PROXY_TICKET_REFRESH"} {
				out, _ := r.handle(`[1,{"cmd":"` + cmd + `","nonce":"n"}]`)
				if len(out) != 1 || out[0][1].(map[string]any)["evt"] != "ERROR" {
					t.Errorf("context granted %s", cmd)
				}
			}
		})
	}
}

func TestMainActivityLayoutSubscriptions(t *testing.T) {
	for name, location := range map[string]mainActivityLocation{
		"main": {}, "app channel": {surface: appChannelSurface, channelID: 20, guildID: 10},
		"voice":  {surface: voiceChannelSurface, channelID: 20, guildID: 10},
		"joined": {channelID: 20, guildID: 10, instanceID: "gc:20:30"},
	} {
		t.Run(name, func(t *testing.T) {
			r := mainActivityRPC{host: &mainActivityHost{frameID: "current", app: mainActivityApplication{ID: 42}, location: location}}
			const pip = `[1,{"cmd":"SUBSCRIBE","evt":"ACTIVITY_PIP_MODE_UPDATE","nonce":"layout"}]`
			if out, _ := r.handle(pip); len(out) != 0 {
				t.Fatal("layout available to an unregistered document")
			}
			r.handle(`[0,{"v":1,"frame_id":"current","client_id":"42"}]`)
			for evt, data := range map[string]any{
				"ACTIVITY_PIP_MODE_UPDATE":    map[string]bool{"is_pip_mode": false},
				"ACTIVITY_LAYOUT_MODE_UPDATE": map[string]int{"layout_mode": 0},
				"FRAME_LAYOUT_MODE_UPDATE":    map[string]int{"layout_mode": 0},
			} {
				sub := strings.Replace(pip, "ACTIVITY_PIP_MODE_UPDATE", evt, 1)
				out, _ := r.handle(sub)
				want := []activityPacket{{1, map[string]any{"cmd": "SUBSCRIBE", "evt": nil, "nonce": "layout", "data": map[string]string{"evt": evt}}}}
				if evt != "FRAME_LAYOUT_MODE_UPDATE" || name != "joined" {
					want = append(want, activityDispatch(evt, data))
				}
				if !reflect.DeepEqual(out, want) {
					t.Errorf("unexpected initial %s: %v", evt, out)
				}
				out, _ = r.handle(strings.Replace(sub, "SUBSCRIBE", "UNSUBSCRIBE", 1))
				if len(out) != 1 || out[0][1].(map[string]any)["evt"] != nil {
					t.Errorf("unexpected unsubscribe response for %s: %v", evt, out)
				}
				out, _ = r.handle(strings.Replace(sub, `"nonce"`, `"args":{"frame_id":"other"},"nonce"`, 1))
				if len(out) != 1 || out[0][1].(map[string]any)["evt"] != "ERROR" {
					t.Errorf("accepted guest-supplied frame for %s", evt)
				}
			}
		})
	}
}

func TestMainActivityRPCRejectsWrongFrameAndChannelAccess(t *testing.T) {
	h := &mainActivityHost{frameID: "this", app: mainActivityApplication{ID: 42}, query: url.Values{"surface": {"0"}}}
	r := mainActivityRPC{host: h}
	for _, bad := range []string{`[0,{"v":1,"frame_id":"this","client_id":"43"}]`, `[0,{"v":1,"frame_id":"old","client_id":"42"}]`, `[0,{"v":2,"frame_id":"this","client_id":"42"}]`, `[1,{"cmd":"GET_CURRENT_USER","nonce":"before"}]`} {
		if out, closeFrame := r.handle(bad); len(out) != 0 || closeFrame || r.ready {
			t.Fatal("accepted foreign frame")
		}
	}
	hello := `[0,{"v":1,"encoding":"json","frame_id":"this","client_id":"42"}]`
	if out, _ := r.handle(hello); len(out) != 1 || out[0][1].(map[string]any)["evt"] != "READY" {
		t.Fatal("missing SDK READY before load event")
	}
	if out, _ := r.handle("loaded"); len(out) != 1 || out[0][0] != 3 {
		t.Fatal("missing HELLO")
	}
	if out, _ := r.handle(hello); len(out) != 0 {
		t.Fatal("handshake replay")
	}
	if out, _ := r.handle(`[1,{"cmd":"GET_CURRENT_USER","nonce":"n"}]`); out[0][1].(map[string]any)["evt"] != "ERROR" {
		t.Fatal("unverified user disclosure")
	}
	var hosts paymentSDKHosts
	h.account, h.ctx, h.lease = 1, t.Context(), testPaymentLease(&hosts, "test", func() bool { return true })
	r.user.ID, r.scopes, r.expires = 1, []string{"identify"}, time.Now().Add(time.Hour)
	for _, cmd := range []string{"GET_CHANNEL", "GET_CHANNEL_PERMISSIONS", "GET_CURRENT_USER_GUILD_MEMBER", "SET_ACTIVITY", "CAPTURE_LOG", "SEND_ANALYTICS_EVENT", "OPEN_EXTERNAL_LINK", "START_PURCHASE", "INITIATE_IMAGE_UPLOAD"} {
		out, _ := r.handle(`[1,{"cmd":"` + cmd + `","nonce":"n"}]`)
		data := out[0][1].(map[string]any)
		if data["evt"] != "ERROR" || data["nonce"] != "n" {
			t.Fatalf("unexpected access to %s", cmd)
		}
	}
	if _, closed := r.handle(`[2,{"code":1000}]`); !closed {
		t.Fatal("guest could not close its own activity")
	}
}

type mainActivityDoer func(*httpx.Request) (*httpx.Response, error)

func (f mainActivityDoer) Do(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
	return f(req)
}

func TestMainActivityRPCDelegation(t *testing.T) {
	var hosts paymentSDKHosts
	lease := testPaymentLease(&hosts, "test", func() bool { return true })
	body := `{"application":{"id":"42","name":"Game"},"user":{"id":"1","username":"Player","email":"private"},"scopes":["identify"],"expires":"2099-01-01T00:00:00Z"}`
	response := body
	rc := rest.New(mainActivityDoer(func(req *httpx.Request) (*httpx.Response, error) {
		if req.Path != "/oauth2/@me" || req.Header.Get("Authorization") != "Bearer delegated" {
			t.Fatal("wrong delegated endpoint or credential")
		}
		return &httpx.Response{Status: 200, Body: []byte(response)}, nil
	}))
	sess, err := session.New(session.Options{DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	if err := sess.State().Apply("READY", json.RawMessage(`{"user":{"id":"1","username":"Player","email":"private"}}`)); err != nil {
		t.Fatal(err)
	}
	r := mainActivityRPC{host: &mainActivityHost{account: 1, app: mainActivityApplication{ID: 42}, ctx: t.Context(), lease: lease, rest: rc, session: sess}}
	defer r.logout()
	cmd := mainActivityCommand{Command: "AUTHENTICATE", Args: json.RawMessage(`{"access_token":"delegated"}`)}
	for _, bad := range []string{strings.Replace(body, `"42"`, `"43"`, 1), strings.Replace(body, `"1"`, `"2"`, 1), strings.Replace(body, "2099", "2000", 1), strings.Replace(body, "identify", "guilds", 1)} {
		response = bad
		if _, failed := r.execute(cmd).(mainActivityError); !failed || !r.expires.IsZero() {
			t.Fatal("foreign grant accepted")
		}
	}
	response = body
	answer, ok := r.execute(cmd).(gameRPCAuthorization)
	if !ok || answer.User.ID != 1 || answer.AccessToken != "delegated" {
		t.Fatal("no identity response")
	}
	wire, _ := json.Marshal(r.execute(mainActivityCommand{Command: "GET_CURRENT_USER"}))
	if !strings.Contains(string(wire), "Player") || strings.Contains(string(wire), "private") || strings.Contains(string(wire), "delegated") {
		t.Fatal("unsafe SDK user projection")
	}
}
