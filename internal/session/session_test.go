package session

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/identity"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/extension"
	"github.com/Wailscord/app/sdk"
	"github.com/Wailscord/app/sdk/settingsproto"
	"github.com/Wailscord/app/sdk/snowflake"
)

func TestLoginResponseWaitsForDesktopConsent(t *testing.T) {
	s := testSession(t, &fakeDoer{})
	result, err := s.finishLogin(json.RawMessage(`{"token":"pending-login"}`))
	if err != nil || result.Token != "pending-login" || s.LoggedIn() {
		t.Fatalf("unexpected login state before consent: %v", err)
	}
	data, err := json.Marshal(result)
	if err != nil || bytes.Contains(data, []byte(result.Token)) {
		t.Fatalf("login credential was not kept private: %v", err)
	}
}

func TestIncompleteMFAChallenge(t *testing.T) {
	s := testSession(t, &fakeDoer{})
	for _, raw := range []string{
		`{"mfa":true,"ticket":"first","token":"unexpected"}`,
		`{"mfa":true,"totp":true}`,
	} {
		result, err := s.finishLogin(json.RawMessage(raw))
		if err != nil || result.Message == "" || result.MFA != nil || result.Token != "" {
			t.Fatalf("incomplete MFA challenge did not return a sign-in error: %v", err)
		}
	}
	passkey, err := s.finishLogin(json.RawMessage(`{"mfa":true,"ticket":"second","webauthn":"challenge"}`))
	if err != nil || passkey.MFA == nil || len(passkey.MFA.Methods) != 1 || passkey.MFA.Methods[0] != "webauthn" {
		t.Fatalf("missing security key option: %v", err)
	}
}

func TestMFADoesNotDefaultToTextWhenAnotherMethodIsAvailable(t *testing.T) {
	s := testSession(t, &fakeDoer{})
	for _, tc := range []struct{ extra, first string }{
		{`"backup":true`, "backup"},
		{`"backup":true,"totp":true`, "totp"},
		{`"totp":true,"webauthn":"challenge"`, "webauthn"},
	} {
		raw := json.RawMessage(`{"mfa":true,"ticket":"pending","sms":true,` + tc.extra + `}`)
		r, err := s.finishLogin(raw)
		if err != nil || r.MFA == nil || len(r.MFA.Methods) < 2 || r.MFA.Methods[0] != tc.first {
			t.Errorf("expected %s before SMS for %s: %v", tc.first, tc.extra, err)
		}
	}
}

func TestQRLoginIsPrivate(t *testing.T) {
	s := &Session{bus: &bus.Bus{}}
	s.bus.Subscribe("*", func(e bus.Event) { t.Errorf("QR sign-in reached extension topic %s", e.Topic) })
	var progress RemoteAuthEvent
	ra := remoteAuth{s: s, spki: []byte("public key"), publish: func(e RemoteAuthEvent) { progress = e }}
	digest := sha256.Sum256(ra.spki)
	fp := base64.RawURLEncoding.EncodeToString(digest[:])
	if _, err := ra.handle(t.Context(), remoteAuthMessage{Op: "pending_remote_init", Fingerprint: fp}); err != nil {
		t.Fatal(err)
	}
	if progress.Stage != "qr" || progress.URL != "https://discord.com/ra/"+fp {
		t.Fatal("login screen did not receive the verified QR URL")
	}
}

func TestInstallationRotationAcrossExperimentsAndGateway(t *testing.T) {
	host := identity.Host{OSVersion: "27.2.1", KernelRelease: "27.2.0", Arch: "arm64", AppArch: "arm64"}
	id, err := identity.New(identity.Pinned, identity.Options{Host: &host})
	if err != nil {
		t.Fatal(err)
	}
	s := &Session{id: id, st: state.New(), bus: &bus.Bus{}}
	dispatch := func(event, data string) {
		t.Helper()
		if !s.onDispatch(gateway.Dispatch{Type: event, Data: json.RawMessage(data)}) {
			t.Fatalf("rejected %s", event)
		}
	}
	s.identifyProperties(true)
	dispatch("STATE_UPDATE", `{"apex_experiments":{"installation":"premature"}}`)
	if id.InstallationID() != "" {
		t.Fatal("accepted a delta before the first READY")
	}
	s.rest = rest.New(requestDoerFunc(func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
		if !strings.HasPrefix(r.Path, "/experiments") {
			return nativeResponse(`{}`)
		}
		dispatch("READY", `{"user":{"id":"1"},"apex_experiments":{"installation":"first"}}`)
		return nativeResponse(`{"installation":"late"}`)
	}))
	if err := s.PrepareLogin(t.Context()); err != nil {
		t.Fatal(err)
	}
	if id.InstallationID() != "first" {
		t.Fatal("late experiments response overwrote READY")
	}

	s.identifyProperties(false)
	dispatch("READY", `{"user":{"id":"1"}}`)
	dispatch("STATE_UPDATE", `{"apex_experiments":{"installation":"second"}}`)
	dispatch("STATE_UPDATE", `{"apex_experiments":{"installation":"late"}}`)
	if id.InstallationID() != "second" {
		t.Fatal("STATE_UPDATE did not rotate exactly once against the last IDENTIFY")
	}

	s.identifyProperties(false)
	s.rest = rest.New(requestDoerFunc(func(context.Context, *httpx.Request) (*httpx.Response, error) {
		return nativeResponse(`{"installation":"third"}`)
	}))
	if err := s.PrepareLogin(t.Context()); err != nil {
		t.Fatal(err)
	}
	dispatch("READY", `{"user":{"id":"1"},"apex_experiments":{"installation":"late"}}`)
	if id.InstallationID() != "third" {
		t.Fatal("late READY overwrote experiments")
	}

	s.identifyProperties(false)
	dispatch("READY", `{"user":{"id":"1"}}`)
	s.onState(gateway.StateChange{State: gateway.StateResuming})
	dispatch("STATE_UPDATE", `{"apex_experiments":{"installation":"replayed"}}`)
	if s.Connected() || id.InstallationID() != "replayed" {
		t.Fatal("a replayed rotation must apply without marking the connection ready")
	}
	s.onState(gateway.StateChange{State: gateway.StateResumed})
	dispatch("STATE_UPDATE", `{"apex_experiments":{"installation":"late"}}`)
	if !s.Connected() || id.InstallationID() != "replayed" {
		t.Fatal("resume discarded the original IDENTIFY guard")
	}
}

func TestLoggedOutExperimentRequests(t *testing.T) {
	for name, tc := range map[string]struct {
		stored, issued  string
		failExperiments bool
		want            []string
		final           string
	}{
		"first launch":  {issued: "first", want: []string{"/experiments?with_guild_experiments=true ", "/apex/experiments?surface=2 first"}, final: "first"},
		"failed first":  {failExperiments: true, want: []string{"/experiments?with_guild_experiments=true ", "/apex/experiments?surface=2 "}, final: "apex"},
		"unchanged":     {stored: "same", issued: "same", want: []string{"/experiments?with_guild_experiments=true "}, final: "same"},
		"without an ID": {stored: "same", want: []string{"/experiments?with_guild_experiments=true "}, final: "same"},
		"failed later":  {stored: "same", failExperiments: true, want: []string{"/experiments?with_guild_experiments=true "}, final: "same"},
		"replaced ID":   {stored: "old", issued: "new", want: []string{"/experiments?with_guild_experiments=true ", "/apex/experiments?surface=2 new"}, final: "new"},
	} {
		t.Run(name, func(t *testing.T) {
			s := testSession(t, &fakeDoer{})
			s.id.SetAuthToken("")
			if err := s.id.SetInstallationID("", tc.stored); err != nil {
				t.Fatal(err)
			}
			if err := s.id.SetFingerprint("kept"); err != nil {
				t.Fatal(err)
			}
			var got []string
			s.rest = rest.New(requestDoerFunc(func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
				got = append(got, r.Path+" "+r.Header.Get("X-Installation-ID"))
				if strings.HasPrefix(r.Path, "/apex") {
					if tc.stored == "" && tc.issued == "" {
						return nativeResponse(`{"installation":"apex"}`)
					}
					return nativeResponse(`{"assignments":{}}`)
				}
				if tc.failExperiments {
					return nil, errors.New("offline")
				}
				return nativeResponse(`{"fingerprint":"replacement","installation":"` + tc.issued + `"}`)
			}))
			if err := s.LoadLoggedOut(t.Context()); (err != nil) != tc.failExperiments {
				t.Fatal(err)
			}
			if !slices.Equal(got, tc.want) || s.id.InstallationID() != tc.final || s.id.Fingerprint() != "kept" {
				t.Fatalf("sent %q, installation %q, fingerprint %q", got, s.id.InstallationID(), s.id.Fingerprint())
			}
			sent := len(got)
			if err := s.PrepareLogin(t.Context()); err != nil || len(got) != sent {
				t.Fatalf("login fetched experiments again: %v %q", err, got)
			}
		})
	}
}

func TestInstallationIDStaysPrivate(t *testing.T) {
	s := testSession(t, &fakeDoer{})
	s.bus, s.st = &bus.Bus{}, state.New()
	var published []json.RawMessage
	s.bus.Subscribe(TopicDispatchPrefix+"*", func(e bus.Event) {
		published = append(published, e.Payload.(gateway.Dispatch).Data)
	})
	s.identifyProperties(false)
	const experiments = `"apex_experiments":{"installation":"private-id","assignments":{"1":{"1":{"assignments":[[7,1]]}}}}`
	for name, data := range map[string]string{
		"READY":        `{"user":{"id":"1"},` + experiments + `,"guilds":[]}`,
		"STATE_UPDATE": `{` + experiments + `,"future":"private-field"}`,
	} {
		if !s.onDispatch(gateway.Dispatch{Type: name, Data: json.RawMessage(data)}) {
			t.Fatalf("rejected %s", name)
		}
	}
	snapshot, err := s.st.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	if len(published) != 2 {
		t.Fatalf("published %d events", len(published))
	}
	for _, data := range append(published, snapshot) {
		if bytes.Contains(data, []byte("private-")) || !bytes.Contains(data, []byte(`[[7,1]]`)) {
			t.Fatalf("installation leaked or assignments lost: %s", data)
		}
	}
	for _, malformed := range []string{`[]`, `{"apex_experiments":[]}`} {
		if s.onDispatch(gateway.Dispatch{Type: "STATE_UPDATE", Data: json.RawMessage(malformed)}) {
			t.Fatalf("published %s", malformed)
		}
	}
	if !s.onDispatch(gateway.Dispatch{Type: "READY", Data: json.RawMessage(`{"user":{"id":"1"},"apex_experiments":[]}`)}) {
		t.Fatal("malformed assignments refused a login")
	}
}

func TestReadyObserverCanSnapshotAccount(t *testing.T) {
	s := testSession(t, &fakeDoer{})
	s.bus, s.st = &bus.Bus{}, state.New()
	var accounts []string
	s.bus.Subscribe(TopicConnection, func(e bus.Event) {
		if e.Payload.(ConnectionEvent).State != "ready" {
			return
		}
		raw, err := s.State().Snapshot()
		if err != nil {
			t.Fatal(err)
		}
		var snapshot struct {
			User struct {
				ID string `json:"id"`
			} `json:"user"`
			Seq int64 `json:"gateway_seq"`
		}
		if err := json.Unmarshal(raw, &snapshot); err != nil {
			t.Fatal(err)
		}
		if !s.Connected() || snapshot.Seq != 1 {
			t.Errorf("ready observer saw connected=%v seq=%d, want true and 1", s.Connected(), snapshot.Seq)
		}
		accounts = append(accounts, snapshot.User.ID)
	})
	s.onState(gateway.StateChange{State: gateway.StateReady})
	s.onDispatch(gateway.Dispatch{Type: "READY", Seq: 1, Data: json.RawMessage(`{"user":{"id":"1"}}`)})
	s.onState(gateway.StateChange{State: gateway.StateDisconnected})
	s.onState(gateway.StateChange{State: gateway.StateReady})
	for _, payload := range []string{`{"user":{"id":"2"},"guilds":false}`, `{"user":{}}`, `{"user":null}`} {
		if s.onDispatch(gateway.Dispatch{Type: "READY", Seq: 1, Data: json.RawMessage(payload)}) {
			t.Fatalf("accepted malformed READY: %s", payload)
		}
		if _, ok := s.ExtensionAccess().State().Me(); ok || s.Connected() {
			t.Fatal("invalid READY exposed a partial account")
		}
	}
	s.onDispatch(gateway.Dispatch{Type: "READY", Seq: 1, Data: json.RawMessage(`{"user":{"id":"2"}}`)})
	if len(accounts) != 2 || accounts[0] != "1" || accounts[1] != "2" {
		t.Fatalf("accounts visible at ready = %v, want [1 2]", accounts)
	}
}

func TestDisconnectClearsOnlyDMCalls(t *testing.T) {
	s := &Session{bus: &bus.Bus{}, st: state.New()}
	if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"1"},"guilds":[{"id":"2","properties":{"id":"2"},
		"voice_states":[{"channel_id":"3","user_id":"4"}]}]}`)); err != nil {
		t.Fatal(err)
	}
	if err := s.st.Apply("CALL_CREATE", json.RawMessage(`{"channel_id":"5","region":"eu",
		"voice_states":[{"channel_id":"5","user_id":"4"}]}`)); err != nil {
		t.Fatal(err)
	}
	s.onState(gateway.StateChange{State: gateway.StateReady})
	if got := s.st.VoiceStates(0); len(got) != 1 {
		t.Fatalf("DM participants at ready = %+v, want user 4", got)
	}
	s.onState(gateway.StateChange{State: gateway.StateDisconnected})
	s.onState(gateway.StateChange{State: gateway.StateResumed})
	raw, err := s.st.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Calls        []json.RawMessage `json:"cached_calls"`
		Participants []json.RawMessage `json:"cached_call_voice_states"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	if len(doc.Calls) != 0 || len(doc.Participants) != 0 {
		t.Fatal("DM call or participants survived gateway disconnect")
	}
	if got := s.st.VoiceStates(2); len(got) != 1 || got[0].UserID != 4 {
		t.Fatalf("guild voice after reconnect = %+v, want user 4", got)
	}
}

func TestPrivateGatewayFields(t *testing.T) {
	s := testSession(t, &fakeDoer{})
	s.bus, s.st, s.token = &bus.Bus{}, state.New(), "private"
	var events []gateway.Dispatch
	s.bus.Subscribe(TopicDispatchPrefix+"*", func(e bus.Event) {
		events = append(events, e.Payload.(gateway.Dispatch))
	})
	for i, tc := range []struct{ event, payload string }{
		{"READY", `{"user":{"id":"14"},"auth_token":"private","analytics_token":"private-stats","qos_token":"private","resume_gateway_url":"private",
			"connected_accounts":[{"type":"twitch","integrations":[{"guild":{"name":"private"}}]}],"calls":[{"token":"private"}],"extra":9007199254740993}`},
		{"READY_SUPPLEMENTAL", `{"authToken":"private","connectedAccounts":[{"name":"private"}],"calls":[{"ongoing_rings":{"14":{"token":"private"}}}],"extra":9007199254740993,
			"cached_calls":[{"region":"private"}],"cached_call_voice_states":[{"session_id":"private"}],"cached_dm_activities":[{"launch_id":"private"}],"cached_messages":{"private":[]},"gateway_seq":999}`},
		{"AUTH_SESSION_CHANGE", `{"auth_session_id_hash":"current","token":"private","extra":9007199254740993}`},
		{"VOICE_SERVER_UPDATE", `{"guild_id":"10","endpoint":"private.discord.media","token":"private","extra":9007199254740993}`},
		{"STREAM_SERVER_UPDATE", `{"stream_key":"guild:3:4:2","endpoint":"private.discord.media","token":"private","extra":9007199254740993}`},
		{"STREAM_CREATE", `{"stream_key":"guild:3:4:2","rtc_server_id":"80","viewer_ids":["private"],"extra":9007199254740993}`},
		{"STREAM_UPDATE", `{"stream_key":"guild:3:4:2","viewerIds":["private"],"paused":true,"extra":9007199254740993}`},
		{"STREAM_DELETE", `{"stream_key":"guild:3:4:2","reason":"private","viewer_ids":["private"],"extra":9007199254740993}`},
		{"USER_CONNECTIONS_LINK_CALLBACK", `{"code":"private","access_token":"private","refreshToken":"private","extra":9007199254740993}`},
	} {
		s.onDispatch(gateway.Dispatch{Type: tc.event, Seq: int64(i), Data: json.RawMessage(tc.payload)})
		if len(events) != i+1 {
			t.Fatalf("missing %s event", tc.event)
		}
		d := events[i]
		if d.Seq != int64(i) || bytes.Contains(d.Data, []byte("private")) || bytes.Contains(d.Data, []byte(`"calls"`)) || bytes.Contains(d.Data, []byte(`"gateway_seq"`)) ||
			!bytes.Contains(d.Data, []byte(`"extra":9007199254740993`)) {
			t.Fatalf("%s leaked a credential or lost public data", tc.event)
		}
	}
	s.onDispatch(gateway.Dispatch{Type: "READY", Data: json.RawMessage(`{"auth_token":{"unexpected":"private"}}`)})
	if len(events) != 9 || s.analyticsToken != "private-stats" {
		t.Fatal("malformed READY was delivered or replaced the current login")
	}
	raw, err := s.st.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(raw, []byte(`"private"`)) || bytes.Contains(raw, []byte("private-stats")) ||
		!bytes.Contains(raw, []byte(`"auth_session_id_hash":"current"`)) {
		t.Fatal("snapshot exposed credentials or lost the current device")
	}
}

func TestConnectionDispatchInvalidatesOnly(t *testing.T) {
	s := testSession(t, &fakeDoer{})
	s.bus, s.st = &bus.Bus{}, state.New()
	for i, name := range []string{"USER_CONNECTIONS_UPDATE", "FRIEND_SUGGESTION_CREATE", "FRIEND_SUGGESTION_DELETE"} {
		var event gateway.Dispatch
		s.bus.Subscribe(TopicDispatchPrefix+name, func(e bus.Event) { event = e.Payload.(gateway.Dispatch) })
		seq := int64(i + 9)
		s.onDispatch(gateway.Dispatch{Type: name, Seq: seq, Data: json.RawMessage(`{"type":"steam","name":"private"}`)})
		if event.Seq != seq || string(event.Data) != "{}" {
			t.Fatalf("expected a payload-free %s invalidation, got %s at %d", name, event.Data, event.Seq)
		}
	}
}

func TestSteamMatchingPrivacy(t *testing.T) {
	const endpoint = "/users/@me/connections/steam/friend-matches"
	calls := 0
	s := requestSession(t, func(ctx context.Context, req *httpx.Request) (*httpx.Response, error) {
		calls++
		if req.Method != "POST" || req.Path != endpoint || req.Body != nil {
			t.Fatal("unexpected friend search request")
		}
		if deadline, ok := ctx.Deadline(); !ok || time.Until(deadline) > 20*time.Second {
			t.Fatal("missing Steam search deadline")
		}
		return nativeResponse(`{"status":"private"}`)
	})
	for _, path := range []string{endpoint, "/users/@me/connections", "/connections/steam/callback/session-handoff",
		"/friend-suggestions", "/%66riend-suggestions/42", "/users/@me/profile/..%2fconnections/steam/42?test=1"} {
		if raw, err := s.ExtensionAccess().Request(t.Context(), "GET", path, nil, nil); err == nil || raw != nil {
			t.Fatal("extension received private account data")
		}
	}
	raw, status, err := s.Request(t.Context(), "POST", endpoint, nil, nil, RequestOptions{})
	if err != nil || status != 200 || string(raw) != `{"status":"private"}` || calls != 1 {
		t.Fatal("expected only the renderer to receive the match result")
	}
}

func TestConversationSummaryInvalidation(t *testing.T) {
	s := testSession(t, &fakeDoer{})
	s.bus, s.st = &bus.Bus{}, state.New()
	const name = "CONVERSATION_SUMMARY_UPDATE"
	var events []gateway.Dispatch
	s.bus.Subscribe(TopicDispatchPrefix+"*", func(e bus.Event) { events = append(events, e.Payload.(gateway.Dispatch)) })
	for _, payload := range []string{
		`{"channel_id":"1"}`, `{"guild_id":"2"}`, `{"channel_id":null,"guild_id":"2"}`,
		`{"channel_id":"0","guild_id":"2"}`, `{"channel_id":1,"guild_id":0}`,
		`{"channel_id":{"id":"private"},"guild_id":2}`, `{"channel_id":1,"guild_id":"private"}`,
		`{"channel_id":"18446744073709551616","guild_id":2}`, `{"channel_id":1,"guild_id":2,"guild_id":3}`,
	} {
		if s.onDispatch(gateway.Dispatch{Type: name, Data: json.RawMessage(payload)}) {
			t.Fatal("accepted a summary update without an unambiguous channel and guild")
		}
	}
	s.onDispatch(gateway.Dispatch{Type: name, Seq: 9, Data: json.RawMessage(`{
		"channel_id":9007199254740993,"guild_id":"123","unexpected":"private",
		"summaries":[{"topic":"private","summ_short":"private","people":["456"],"start_id":"4","end_id":"5"}]}`)})
	if len(events) != 1 || events[0].Type != name || events[0].Seq != 9 ||
		string(events[0].Data) != `{"channel_id":"9007199254740993","guild_id":"123"}` {
		t.Fatal("summary dispatch exposed history or lost the invalidation scope")
	}
}

func TestAuthenticatorDispatchInvalidatesOnly(t *testing.T) {
	s := testSession(t, &fakeDoer{})
	s.bus, s.st = &bus.Bus{}, state.New()
	if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"14","username":"owner"}}`)); err != nil {
		t.Fatal(err)
	}
	var event gateway.Dispatch
	s.bus.Subscribe(TopicDispatchPrefix+"*", func(e bus.Event) { event = e.Payload.(gateway.Dispatch) })
	for i, name := range []string{"AUTHENTICATOR_CREATE", "AUTHENTICATOR_UPDATE", "AUTHENTICATOR_DELETE"} {
		finish := s.st.BeginAccountUpdate()
		seq := int64(i + 1)
		data := json.RawMessage(`{"id":"private-key","type":1,"name":"private-label","backup_codes":["private-code"]}`)
		s.onDispatch(gateway.Dispatch{Type: name, Seq: seq, Data: data})
		if event.Type != name || event.Seq != seq || string(event.Data) != "{}" {
			t.Fatalf("%s did not publish a payload-free invalidation", name)
		}
		reply, err := finish(json.RawMessage(`{"id":"14","username":"updated","mfa_enabled":true,"authenticator_types":[1]}`))
		if err != nil || bytes.Contains(reply, []byte("authenticator_types")) || bytes.Contains(reply, []byte("mfa_enabled")) ||
			!bytes.Contains(reply, []byte("updated")) {
			t.Fatalf("%s did not retire stale factor data independently of the profile", name)
		}
		snapshot, err := s.st.Snapshot()
		if err != nil || bytes.Contains(snapshot, []byte("private-")) {
			t.Fatal("authenticator details reached the state cache")
		}
	}
}

func TestProjectDispatchOnlyPublishesApplicationIdentity(t *testing.T) {
	s := testSession(t, &fakeDoer{})
	s.bus, s.st = &bus.Bus{}, state.New()
	var events []gateway.Dispatch
	s.bus.Subscribe(TopicDispatchPrefix+"*", func(e bus.Event) { events = append(events, e.Payload.(gateway.Dispatch)) })
	for _, tc := range []struct{ event, payload string }{
		{"CONJURING_PROJECT_CREATE_PROGRESS", `{"nonce":"private","ws_ticket":"private"}`},
		{"CONJURING_TURN_SETTLED", `{"project_id":"a","title":"private","body":"private"}`},
		{"CONJURING_PROJECT_UPDATE", `{"project_id":"a","project":{"id":"b","application_id":"123"}}`},
		{"CONJURING_PROJECT_UPDATE", `{"project_id":"a","running":true}`},
		{"CONJURING_PROJECT_UPDATE", `{"project_id":"a","project":{"id":"a","owner_user_id":"private","application_id":123,"preview_application_id":"9007199254740993","name":"private","source":"private"},"ws_ticket":"private"}`},
		{"CONJURING_PROJECT_UPDATE", `{"project_id":"a","removed":true,"project":{"id":"a","name":"private"}}`},
	} {
		s.onDispatch(gateway.Dispatch{Type: tc.event, Data: json.RawMessage(tc.payload)})
	}
	if len(events) != 2 || string(events[0].Data) != `{"project_id":"a","project":{"id":"a","application_id":"123","preview_application_id":"9007199254740993"}}` ||
		string(events[1].Data) != `{"project_id":"a","removed":true}` {
		t.Fatal("project updates lost application identity or exposed private project data")
	}
}

func TestApplicationFrameUpdateDispatch(t *testing.T) {
	s := testSession(t, &fakeDoer{})
	s.bus, s.st = &bus.Bus{}, state.New()
	var events []gateway.Dispatch
	s.bus.Subscribe(TopicDispatchPrefix+"*", func(e bus.Event) { events = append(events, e.Payload.(gateway.Dispatch)) })
	for _, payload := range []string{
		`{"project_id":"private"}`, `{"application_id":"0"}`, `{"application_id":"invalid"}`,
		`{"application_id":9007199254740993,"project_id":"private","ws_ticket":"private","updated_at":"2026-04-04T10:22:13.123+01:00"}`,
		`{"application_id":"23","updated_at":"private","build":{"source":"private"}}`,
		`{"application_id":"24","updated_at":null}`,
	} {
		s.onDispatch(gateway.Dispatch{Type: "APPLICATION_FRAME_UPDATE", Data: json.RawMessage(payload)})
	}
	if len(events) != 3 || string(events[0].Data) != `{"application_id":"9007199254740993","updated_at":"2026-04-04T09:22:13.123Z"}` ||
		string(events[1].Data) != `{"application_id":"23"}` || string(events[2].Data) != `{"application_id":"24"}` {
		t.Fatal("deployment invalidation lost application identity or exposed private project data")
	}
}

func TestPublicCallDispatch(t *testing.T) {
	s := testSession(t, &fakeDoer{})
	s.bus, s.st = &bus.Bus{}, state.New()
	if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"1"}}`)); err != nil {
		t.Fatal(err)
	}
	var event gateway.Dispatch
	s.bus.Subscribe(TopicDispatchPrefix+"*", func(e bus.Event) {
		event = e.Payload.(gateway.Dispatch)
	})
	dispatch := func(kind, data string) map[string]json.RawMessage {
		t.Helper()
		event = gateway.Dispatch{}
		s.onDispatch(gateway.Dispatch{Type: kind, Seq: 42, Data: json.RawMessage(data)})
		if event.Type != kind || event.Seq != 42 || bytes.Contains(event.Data, []byte("private")) ||
			bytes.Contains(event.Data, []byte(`"token"`)) || bytes.Contains(event.Data, []byte(`"member"`)) {
			t.Fatalf("%s missing or leaked private data: %s", kind, event.Data)
		}
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(event.Data, &fields); err != nil {
			t.Fatal(err)
		}
		return fields
	}
	check := func(incoming bool, region string, participants int) {
		t.Helper()
		raw, err := s.st.Snapshot()
		if err != nil {
			t.Fatal(err)
		}
		var doc struct {
			Calls []struct {
				Incoming bool   `json:"incoming"`
				Region   string `json:"region"`
			} `json:"cached_calls"`
		}
		if err := json.Unmarshal(raw, &doc); err != nil {
			t.Fatal(err)
		}
		if len(doc.Calls) != 1 || doc.Calls[0].Incoming != incoming || doc.Calls[0].Region != region {
			t.Fatalf("calls = %+v, want incoming=%t region=%q", doc.Calls, incoming, region)
		}
		if got := s.st.VoiceStates(0); len(got) != participants || participants == 1 && (got[0].UserID != 2 || !got[0].SelfMute) {
			t.Fatalf("DM voice states = %+v, want %d participants", got, participants)
		}
	}

	fields := dispatch("CALL_CREATE", `{"channel_id":"5","message_id":"6","region":"eu","token":"private","other":{"secret":"private"},
		"ongoing_rings":{"1":null,"3":{"details":{"secret":"private"}}},"ringing":["3"],
		"voice_states":[{"channel_id":"5","user_id":"2","self_mute":true,"session_id":"abc","member":{"nick":"private"},"future":{"secret":"private"}},
			{"channel_id":"5","user_id":"3","guild_id":"4"},{"channel_id":"7","user_id":"4"},{"channel_id":"5"},{"user_id":"5","channel_id":null}]}`)
	if string(fields["message_id"]) != `"6"` || string(fields["ongoing_rings"]) != `{"1":null,"3":{}}` ||
		!bytes.Contains(fields["voice_states"], []byte(`"session_id":"abc"`)) || bytes.Count(fields["voice_states"], []byte(`"user_id"`)) != 1 {
		t.Fatalf("public call data = %s", event.Data)
	}
	check(false, "eu", 1)
	fields = dispatch("CALL_UPDATE", `{"channel_id":"5","ongoing_rings":{"1":"private"}}`)
	if string(fields["ongoing_rings"]) != `{"1":{}}` {
		t.Fatalf("public ring target = %s", event.Data)
	}
	check(true, "eu", 1)
	fields = dispatch("CALL_UPDATE", `{"channel_id":"5","ongoing_rings":null,"ringing":[],"voice_states":[{"user_id":"private"}]}`)
	if string(fields["ongoing_rings"]) != "null" || fields["region"] != nil || fields["voice_states"] != nil {
		t.Fatalf("public call patch = %s", event.Data)
	}
	check(true, "eu", 1)
	fields = dispatch("CALL_UPDATE", `{"channel_id":"5","region":null,"ongoing_rings":{},"ringing":["1"],"token":"private"}`)
	if string(fields["region"]) != "null" || string(fields["ongoing_rings"]) != "{}" {
		t.Fatalf("public call clear = %s", event.Data)
	}
	check(false, "", 1)
	dispatch("CALL_UPDATE", `{"channel_id":"5","ringing":["1"]}`)
	check(true, "", 1)
	dispatch("CALL_UPDATE", `{"channel_id":"5","ringing":[]}`)
	check(false, "", 1)
	dispatch("CALL_CREATE", `{"channel_id":"5","message_id":"6","voice_states":null}`)
	check(false, "", 1)
	dispatch("CALL_CREATE", `{"channel_id":"5","message_id":"6"}`)
	check(false, "", 1)
	dispatch("CALL_CREATE", `{"channel_id":"5","message_id":"6","voice_states":[]}`)
	check(false, "", 0)
	const ring = `{"channel_id":"5","ongoing_rings":{"1":"2","3":"2"}}`
	for relationship, ringing := range map[string]bool{`{"id":"2","type":1}`: true, `{"id":"2","type":2}`: false, `{"id":"2","user_ignored":true}`: false} {
		if err := s.st.Apply("RELATIONSHIP_ADD", json.RawMessage(relationship)); err != nil {
			t.Fatal(err)
		}
		fields = dispatch("CALL_UPDATE", ring)
		if want := map[bool]string{true: `{"1":{},"3":{}}`, false: `{"3":{}}`}[ringing]; string(fields["ongoing_rings"]) != want {
			t.Fatalf("rings from %s = %s, want %s", relationship, fields["ongoing_rings"], want)
		}
		check(ringing, "", 0)
	}
	fields = dispatch("CALL_DELETE", `{"channel_id":"5","unavailable":true,"token":"private","other":{"secret":"private"}}`)
	if string(fields["unavailable"]) != "true" {
		t.Fatalf("public call delete = %s", event.Data)
	}
	check(false, "", 0)
}

func TestUsageConsentRevocation(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		s := statusSession(ctx)
		s.userID, s.token, s.analyticsToken = "42", "login", "analytics"
		if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"42"}}`)); err != nil {
			t.Fatal(err)
		}
		var result string
		s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
			if req.Path != "/users/@me/consent" || req.Header.Get("Authorization") != "login" {
				t.Fatal("consent request was not bound to the current login")
			}
			return &httpx.Response{Status: 200, Body: []byte(result)}, nil
		}))
		for _, tc := range []struct {
			reply  string
			active bool
		}{
			{`{"personalization":{"consented":true}}`, false},
			{`{"usage_statistics":{"consented":true}}`, true},
			{`{"usage_statistics":{"consented":false}}`, false},
			{`{"usage_statistics":{"consented":"true"}}`, false},
		} {
			result = tc.reply
			if _, err := s.Consent(ctx, "GET", nil); err != nil {
				t.Fatal(err)
			}
			synctest.Wait()
			if got, _ := s.st.ReadyField("consents"); string(got) != result || (s.stopTracking != nil) != tc.active {
				t.Errorf("consent %s: cached %s, tracking %t", result, got, s.stopTracking != nil)
			}
		}
		if _, err := s.Consent(extension.WithAccount(ctx, 43), "POST", nil); !errors.Is(err, sdk.ErrOffline) {
			t.Fatalf("consent change from a different account: %v", err)
		}
	})
}

func TestOptOutDuringConsentRead(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		s := statusSession(ctx)
		s.userID = "42"
		if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"42"}}`)); err != nil {
			t.Fatal(err)
		}
		tracking, stop := context.WithCancel(ctx)
		s.stopTracking, s.analyticsToken = stop, "analytics"
		wait := make(chan struct{})
		offline := errors.New("offline")
		s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
			if req.Method == "POST" {
				return nil, offline
			}
			<-wait
			return &httpx.Response{Status: 200, Body: []byte(`{"usage_statistics":{"consented":true}}`)}, nil
		}))
		read, write := make(chan error, 1), make(chan error, 1)
		go func() {
			_, err := s.Consent(ctx, "GET", nil)
			read <- err
		}()
		synctest.Wait()
		go func() {
			_, err := s.Consent(ctx, "POST", json.RawMessage(`{"revoke":["usage_statistics"]}`))
			write <- err
		}()
		<-tracking.Done()
		close(wait)
		if err := <-read; err == nil {
			t.Error("accepted a consent read that predates the opt-out")
		}
		if err := <-write; !errors.Is(err, offline) || s.stopTracking != nil {
			t.Fatalf("failed opt-out: %v, tracking %t", err, s.stopTracking != nil)
		}
		if _, err := s.Consent(ctx, "GET", nil); err != nil || s.stopTracking != nil {
			t.Fatalf("server still reports opt-in after failed opt-out: %v, tracking %t", err, s.stopTracking != nil)
		}
		s.rest = rest.New(settingsDoer(func(context.Context, *httpx.Request) (*httpx.Response, error) {
			return &httpx.Response{Status: 200, Body: []byte(`{"usage_statistics":{"consented":true}}`)}, nil
		}))
		if _, err := s.Consent(ctx, "POST", json.RawMessage(`{"grant":["usage_statistics"]}`)); err != nil || s.stopTracking == nil {
			t.Fatalf("explicit new grant: %v, tracking %t", err, s.stopTracking != nil)
		}
	})
}

func TestQueuedAnalyticsDoNotOutliveConsent(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := &fakeDoer{}
		s := testSession(t, f)
		ctx, cancel := context.WithCancel(t.Context())
		tr := newTracker(s, "analytics", 42)
		tr.do = f.Do
		tr.track(ctx, "before_opt_out", nil)
		cancel()
		next := newTracker(s, "analytics", 42)
		next.do = f.Do
		next.track(t.Context(), "after_opt_in", nil)
		time.Sleep(time.Second)
		synctest.Wait()
		if len(f.reqs) != 1 || !bytes.Contains(f.reqs[0].body, []byte("after_opt_in")) || bytes.Contains(f.reqs[0].body, []byte("before_opt_out")) {
			t.Fatal("analytics from a previous consent period were sent")
		}
	})
}

func TestHistoryBoundToLogin(t *testing.T) {
	s := &Session{st: state.New(), conn: gateway.New(gateway.Options{}), token: "first"}
	s.runCtx, s.cancel = context.WithCancel(t.Context())
	defer s.cancel()
	const ready = `{"user":{"id":"1"},"private_channels":[{"id":"123","type":1}]}`
	if err := s.st.Apply("READY", json.RawMessage(ready)); err != nil {
		t.Fatal(err)
	}
	old := s.st
	s.rest = rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		if req.Header.Get("Authorization") != "first" {
			t.Fatal("history was not bound to the first login")
		}
		if req.Path != "/channels/123/messages?limit=50" {
			t.Fatalf("unexpected history page %q", req.Path)
		}
		s.cancel()
		s.st, s.token, s.runCtx = state.New(), "second", t.Context()
		if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"2"},"private_channels":[{"id":"123","type":1}]}`)); err != nil {
			t.Fatal(err)
		}
		return &httpx.Response{Status: 200, Body: []byte(`[{"id":"7","channel_id":"123","content":"first"}]`)}, nil
	}))
	page, err := s.FetchMessages(t.Context(), 123, rest.MessagesQuery{Limit: 50})
	if !errors.Is(err, context.Canceled) || page != nil || len(old.Messages(123, 0)) != 0 || len(s.st.Messages(123, 0)) != 0 {
		t.Fatalf("history crossed logins: %s, %v", page, err)
	}
}

func TestExtensionLoginRotation(t *testing.T) {
	f := &fakeDoer{}
	s := testSession(t, f)
	s.bus, s.st = &bus.Bus{}, state.New()
	d := s.ExtensionAccess()
	ready := gateway.Dispatch{Type: "READY", Seq: 1, Data: json.RawMessage(`{"user":{"id":"42"}}`)}
	if !s.onDispatch(ready) {
		t.Fatal("first READY rejected")
	}
	first := d.CurrentLogin()
	if first.AccountID != 42 || !s.onDispatch(ready) || d.CurrentLogin() == first {
		t.Fatal("fresh READY for the same account kept the original authorization")
	}
	second := d.CurrentLogin()
	s.conn = gateway.New(gateway.Options{})
	s.runCtx, s.cancel = context.WithCancel(t.Context())
	defer s.cancel()
	if !s.onDispatch(gateway.Dispatch{Type: "AUTH_SESSION_CHANGE", Data: json.RawMessage(`{"auth_session_id_hash":"current"}`)}) {
		t.Fatal("session change rejected")
	}
	for _, login := range []sdk.Login{first, second} {
		ctx := sdk.WithLogin(t.Context(), login)
		if _, err := d.Request(ctx, "POST", "/channels/1/messages", nil, nil); !errors.Is(err, sdk.ErrOffline) {
			t.Fatalf("previous authorization's post: %v", err)
		}
		if err := d.GatewaySend(ctx, 8, nil); !errors.Is(err, sdk.ErrOffline) {
			t.Fatalf("previous authorization's member lookup: %v", err)
		}
	}
	ctx := sdk.WithLogin(t.Context(), d.CurrentLogin())
	if _, err := d.Request(ctx, "GET", "/users/@me", nil, nil); err != nil || len(f.reqs) != 1 {
		t.Fatalf("fresh authorization failed or stale calls reached the transport: %v", err)
	}
	s.onState(gateway.StateChange{State: gateway.StateDisconnected})
	if d.CurrentLogin() != (sdk.Login{}) {
		t.Fatal("disconnected session still exposes an active login")
	}
	if _, err := d.Request(ctx, "POST", "/channels/1/messages", nil, nil); !errors.Is(err, sdk.ErrOffline) {
		t.Fatalf("disconnected authorization's post: %v", err)
	}
	s.onState(gateway.StateChange{State: gateway.StateResumed})
	if _, err := d.Request(ctx, "POST", "/channels/1/messages", nil, nil); !errors.Is(err, sdk.ErrOffline) || len(f.reqs) != 1 {
		t.Fatalf("resuming the gateway restored an old authorization: %v", err)
	}
}

func TestConversationSummaryRequestsStayInRenderer(t *testing.T) {
	const history = `[{"topic":"private","summ_short":"private"}]`
	calls := 0
	s := requestSession(t, func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		calls++
		if req.Method != "GET" || req.Path != "/channels/42/summaries" && req.Path != "/channels/42/conversations/11/messages" || req.Body != nil {
			t.Fatal("unexpected history request")
		}
		return nativeResponse(history)
	})
	for _, path := range []string{
		"/channels/42/summaries", "/channels/42/summaries/11", "/channels/42/%73ummaries/11?x=1",
		"/channels/42/conversations", "/channels/42/conversations/11", "/channels/42/conversations/11/messages",
		"/channels/42/%63onversations/11/messages?limit=4", "/channels/42/messages/..%2fconversations/11",
	} {
		if raw, err := s.ExtensionAccess().Request(t.Context(), "GET", path, nil, nil); err == nil || raw != nil {
			t.Fatal("extension request reached private channel history")
		}
	}
	for i, path := range []string{"/channels/42/summaries", "/channels/42/conversations/11/messages"} {
		raw, status, err := s.Request(t.Context(), "GET", path, nil, nil, RequestOptions{})
		if err != nil || status != 200 || string(raw) != history || calls != i+1 {
			t.Fatal("expected only the renderer to receive the history response")
		}
	}
}

func TestSmartSearchPrivateHistory(t *testing.T) {
	const endpoint = "/guilds/42/intelligence/search"
	const response = `{"answer_text":"private","message_citations":[]}`
	query := json.RawMessage(`{"query_text":"private","channel_ids":[]}`)
	calls := 0
	s := requestSession(t, func(ctx context.Context, req *httpx.Request) (*httpx.Response, error) {
		calls++
		if req.Method != "POST" || req.Path != endpoint || req.Body == nil {
			t.Fatal("unexpected smart search request")
		}
		if deadline, ok := ctx.Deadline(); !ok || time.Until(deadline) > 30*time.Second {
			t.Fatal("missing answer deadline")
		}
		return nativeResponse(response)
	})
	for _, path := range []string{endpoint, endpoint + "/suggestions", "/guilds/42/intelligence%2fsearch",
		"/guilds/42/messages/..%2fintelligence/search/suggestions?limit=20"} {
		if raw, err := s.ExtensionAccess().Request(t.Context(), "POST", path, nil, query); err == nil || raw != nil {
			t.Fatal("extension received private search data")
		}
	}
	raw, status, err := s.Request(t.Context(), "POST", endpoint, nil, query, RequestOptions{})
	if err != nil || status != 200 || string(raw) != response || calls != 1 {
		t.Fatal("expected only the renderer to receive the answer")
	}
}

func TestExtensionRequestAccount(t *testing.T) {
	f := &fakeDoer{}
	s := testSession(t, f)
	s.conn = gateway.New(gateway.Options{})
	s.runCtx, s.cancel = context.WithCancel(t.Context())
	defer s.cancel()
	s.userID, s.token = "42", "first"
	d := s.ExtensionAccess()
	ctx := extension.WithAccount(t.Context(), 42)
	if _, err := d.Request(ctx, "GET", "/users/@me", nil, nil); err != nil {
		t.Fatal(err)
	}
	s.cancel()
	s.userID, s.token = "43", "second"
	s.runCtx, s.cancel = context.WithCancel(t.Context())
	defer s.cancel()
	if _, err := d.Request(ctx, "POST", "/channels/1/messages", nil, nil); !errors.Is(err, sdk.ErrOffline) {
		t.Fatalf("previous account's request = %v, want offline", err)
	}
	if err := d.GatewaySend(ctx, 8, nil); !errors.Is(err, sdk.ErrOffline) {
		t.Fatalf("previous account's member request = %v, want offline", err)
	}
	if len(f.reqs) != 1 || f.reqs[0].header.Get("Authorization") != "first" {
		t.Fatal("expected only the first account's request with its own credential")
	}
}

func TestStopRingingTargetsOnlyTheCurrentCall(t *testing.T) {
	f := &fakeDoer{}
	s := testSession(t, f)
	s.st, s.conn, s.token = state.New(), gateway.New(gateway.Options{}), "current"
	s.runCtx, s.cancel = context.WithCancel(t.Context())
	defer s.cancel()
	if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"1"},"private_channels":[{"id":"20","type":3}]}`)); err != nil {
		t.Fatal(err)
	}
	for _, event := range []string{
		`{"channel_id":"20","message_id":"30","ringing":["1"]}`,
		`{"channel_id":"20","message_id":"31","ongoing_rings":{"1":{},"2":{}}}`,
	} {
		if err := s.st.Apply("CALL_CREATE", json.RawMessage(event)); err != nil {
			t.Fatal(err)
		}
	}
	for _, target := range [][3]snowflake.ID{{1, 20, 30}, {2, 20, 31}, {1, 21, 31}, {1, 20, 0}} {
		if err := s.StopRinging(t.Context(), target[0], target[1], target[2]); err == nil {
			t.Errorf("accepted outdated call %v", target)
		}
	}
	if err := s.StopRinging(t.Context(), 1, 20, 31); err != nil {
		t.Fatal(err)
	}
	if err := s.st.Apply("VOICE_STATE_UPDATE", json.RawMessage(`{"user_id":"1","channel_id":"20"}`)); err != nil {
		t.Fatal(err)
	}
	if err := s.StopRinging(t.Context(), 1, 20, 31); err == nil {
		t.Error("declined a call after joining")
	}
	if len(f.reqs) != 1 {
		t.Fatalf("sent %d requests, want one", len(f.reqs))
	}
	r := f.reqs[0]
	if r.method != "POST" || r.path != "/channels/20/call/stop-ringing" || string(r.body) != "{}" || r.header.Get("Authorization") != "current" {
		t.Fatal("decline must stop only this account's ring")
	}
}

func TestResendVerificationEmail(t *testing.T) {
	f := &fakeDoer{}
	s := testSession(t, f)
	s.st, s.conn, s.token, s.userID = state.New(), gateway.New(gateway.Options{}), "current", "1"
	s.runCtx, s.cancel = context.WithCancel(t.Context())
	defer s.cancel()
	if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"1","verified":false}}`)); err != nil {
		t.Fatal(err)
	}
	s.ready.Store(true)
	if err := s.ResendVerificationEmail(t.Context(), 1); err == nil {
		t.Fatal("sent a request for a user without an email address")
	}
	if err := s.st.Apply("USER_UPDATE", json.RawMessage(`{"id":"1","email":"a@example.invalid"}`)); err != nil {
		t.Fatal(err)
	}
	if err := s.ResendVerificationEmail(t.Context(), 2); err == nil {
		t.Fatal("accepted a request from a different account")
	}
	s.ready.Store(false)
	if err := s.ResendVerificationEmail(t.Context(), 1); !errors.Is(err, ErrNotLoggedIn) {
		t.Fatalf("disconnected account: %v", err)
	}
	s.ready.Store(true)
	if err := s.ResendVerificationEmail(t.Context(), 1); err != nil {
		t.Fatal(err)
	}
	if err := s.st.Apply("USER_UPDATE", json.RawMessage(`{"id":"1","verified":true}`)); err != nil {
		t.Fatal(err)
	}
	if err := s.ResendVerificationEmail(t.Context(), 1); err == nil {
		t.Fatal("accepted an already verified account")
	}
	if err := s.st.Apply("USER_REQUIRED_ACTION_UPDATE", json.RawMessage(`{"required_action":"REQUIRE_REVERIFIED_EMAIL"}`)); err != nil {
		t.Fatal(err)
	}
	if err := s.ResendVerificationEmail(t.Context(), 1); err != nil {
		t.Fatalf("email that must be confirmed again: %v", err)
	}
	s.cancel()
	if err := s.ResendVerificationEmail(t.Context(), 1); !errors.Is(err, ErrNotLoggedIn) {
		t.Fatalf("cancelled login: %v", err)
	}
	if len(f.reqs) != 2 {
		t.Fatalf("got %d requests, want two", len(f.reqs))
	}
	r := f.reqs[0]
	if r.method != "POST" || r.path != "/auth/verify/resend" || r.header.Get("Authorization") != "current" || len(r.body) != 0 {
		t.Fatal("expected a bodyless request for the current login")
	}
}

func TestLogoutDevicesBoundToCurrentLogin(t *testing.T) {
	f := &fakeDoer{}
	s := testSession(t, f)
	s.st, s.conn, s.token = state.New(), gateway.New(gateway.Options{}), "current"
	s.runCtx, s.cancel = context.WithCancel(t.Context())
	defer s.cancel()
	if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"1"},"auth_session_id_hash":"one"}`)); err != nil {
		t.Fatal(err)
	}
	for _, targets := range [][]string{nil, {""}, {"two", "one"}} {
		if err := s.LogoutDevices(t.Context(), "one", targets, nil, nil); err == nil {
			t.Errorf("accepted invalid device selection %q", targets)
		}
	}
	if err := s.st.Apply("AUTH_SESSION_CHANGE", json.RawMessage(`{"auth_session_id_hash":"two"}`)); err != nil {
		t.Fatal(err)
	}
	if err := s.LogoutDevices(t.Context(), "one", []string{"three"}, nil, nil); err == nil {
		t.Fatal("accepted a prompt from the previous session")
	}
	if err := s.LogoutDevices(t.Context(), "two", []string{"one", "three"}, nil, nil); err != nil {
		t.Fatal(err)
	}
	if err := s.st.Apply("AUTH_SESSION_CHANGE", json.RawMessage(`{}`)); err != nil {
		t.Fatal(err)
	}
	if err := s.LogoutDevices(t.Context(), "two", []string{"one"}, nil, nil); err == nil {
		t.Fatal("accepted a request without a known current device")
	}
	if len(f.reqs) != 1 {
		t.Fatalf("sent %d requests, want one", len(f.reqs))
	}
	r := f.reqs[0]
	if r.method != "POST" || r.path != "/auth/sessions/logout" || r.header.Get("Authorization") != "current" ||
		string(r.body) != `{"session_id_hashes":["one","three"]}` {
		t.Fatal("request did not target only the other devices under the confirmed login")
	}
}

func TestExtensionStateFromSplitReady(t *testing.T) {
	s := &Session{st: state.New()}
	view := s.ExtensionAccess().State()
	apply := func(event, data string) {
		t.Helper()
		if err := s.st.Apply(event, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	apply("READY", `{"user":{"id":"1","username":"me"},"guilds":[{
		"id":"100","member_count":17,"properties":{"name":"Alpha","unmodeled":true},
		"roles":[{"id":"100","name":"@everyone","permissions":"1024"}],
		"channels":[{"id":"111","type":0,"name":"general"},{"id":"112","type":0,"name":"secret"}]
	}]}`)
	apply("GUILD_ROLE_UPDATE", `{"guild_id":"100","role":{"id":"100","name":"updated","permissions":"1024"}}`)
	list := view.Guilds()
	detail, ok := view.Lookup(sdk.EntityGuild, 100)
	if !ok || len(list) != 1 {
		t.Fatalf("server not available: %s %s", list, detail)
	}
	for i, payload := range []json.RawMessage{list[0], detail} {
		var g struct {
			ID          string
			Name        string
			MemberCount int `json:"member_count"`
			Unmodeled   bool
			Roles       []struct{ Name string }
			Channels    json.RawMessage
		}
		if err := json.Unmarshal(payload, &g); err != nil {
			t.Fatal(err)
		}
		if g.ID != "100" || g.Name != "Alpha" || g.MemberCount != 17 || !g.Unmodeled || g.Channels != nil {
			t.Errorf("incomplete or overbroad guild: %s", payload)
		}
		if i == 1 && (len(g.Roles) != 1 || g.Roles[0].Name != "updated") {
			t.Errorf("missing current roles: %s", payload)
		}
	}
	if err := s.st.PutMessages(111, json.RawMessage(`[{"id":"7","content":"first"},{"id":"8","content":"second"}]`)); err != nil {
		t.Fatal(err)
	}
	msg, ok := view.Lookup(sdk.EntityMessage, 111, 7)
	if !ok || !json.Valid(msg) {
		t.Fatalf("missing message: %s", msg)
	}
	msg[0] = '!'
	if again, ok := view.Lookup(sdk.EntityMessage, 111, 7); !ok || !json.Valid(again) {
		t.Errorf("caller changed cached message: %s", again)
	}
	if _, ok := view.Lookup(sdk.EntityMessage, 112, 7); ok {
		t.Error("message available in a different channel")
	}
}

func TestExtensionServerAccess(t *testing.T) {
	s := &Session{st: state.New()}
	view := s.ExtensionAccess().State()
	apply := func(kind, data string) {
		t.Helper()
		if err := s.st.Apply(kind, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	const guild = `{"id":"100","roles":[{"id":"100","name":"@everyone","permissions":"1024"}],
		"members":[{"user":{"id":"1"},"roles":[]}],"emojis":[{"id":"7","name":"wave","extra":42}],
		"stickers":[{"id":"8","name":"happy","guild_id":"100"}]}`
	apply("READY", `{"user":{"id":"1"},"guilds":[`+guild+`]}`)
	check := func(visible bool) {
		t.Helper()
		if view.CanViewGuild(100) != visible {
			t.Errorf("server visible %t, want %t", !visible, visible)
		}
		if rows := view.GuildExpressions(100); visible && len(rows) != 2 || !visible && len(rows) != 0 {
			t.Errorf("expressions = %+v, want visible %t", rows, visible)
		}
		for kind, ids := range map[sdk.Entity][]snowflake.ID{
			sdk.EntityGuild: {100}, sdk.EntityRole: {100, 100}, sdk.EntityMember: {100, 1},
			sdk.EntityEmoji: {7}, sdk.EntitySticker: {8},
		} {
			raw, ok := view.Lookup(kind, ids...)
			if ok != visible || (raw != nil) != visible {
				t.Errorf("%s = %s, %t, want visible %t", kind, raw, ok, visible)
			}
		}
	}
	check(true)
	emoji, owner := view.GuildExpression(sdk.EntityEmoji, 7)
	if owner != 100 || string(emoji) != `{"id":"7","name":"wave","extra":42}` {
		t.Fatalf("emoji = %s, owner %s", emoji, owner)
	}
	emoji[0] = '!'
	if data, ok := view.Lookup(sdk.EntityEmoji, 7, 100); !ok || !json.Valid(data) {
		t.Fatal("caller changed cached emoji")
	}
	if _, ok := view.Lookup(sdk.EntitySticker, 8, 200); ok {
		t.Fatal("found sticker in a different server")
	}
	apply("GUILD_UPDATE", `{"id":"100","nsfw_level":1}`)
	check(false)
	apply("USER_UPDATE", `{"id":"1","nsfw_allowed":true}`)
	check(true)
	apply("GUILD_UPDATE", `{"id":"100","geo_restricted":true}`)
	check(false)
	apply("GUILD_UPDATE", `{"id":"100","geo_restricted":false}`)
	check(true)
	apply("GUILD_DELETE", `{"id":"100","unavailable":true}`)
	check(false)
	if data, owner := view.GuildExpression(sdk.EntityEmoji, 7); data != nil || owner != 100 {
		t.Fatalf("inaccessible emoji = %s, owner %s", data, owner)
	}
	apply("GUILD_CREATE", guild)
	check(true)
	apply("GUILD_DELETE", `{"id":"100"}`)
	check(false)
}

func TestExtensionScheduledEventLifecycle(t *testing.T) {
	s := &Session{st: state.New()}
	view := s.ExtensionAccess().State()
	apply := func(kind, data string) {
		t.Helper()
		if err := s.st.Apply(kind, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	const event = `{"id":"7","guild_id":"100","name":"Reading","extra":42}`
	apply("READY", `{"user":{"id":"1"},"guilds":[{"id":"100","guild_scheduled_events":[`+event+`]}]}`)
	lookup := func() (json.RawMessage, bool) { return view.Lookup(sdk.EntityEvent, 100, 7) }
	first, ok := lookup()
	if !ok || string(first) != event {
		t.Fatalf("cached event = %s", first)
	}
	first[0] = '!'
	if again, _ := lookup(); string(again) != event {
		t.Errorf("caller changed cached event: %s", again)
	}
	if _, ok := view.Lookup(sdk.EntityEvent, 200, 7); ok {
		t.Fatal("event visible in another server")
	}
	const moved = `{"id":"7","guild_id":"100","channel_id":"111","name":"Reading"}`
	apply("GUILD_SCHEDULED_EVENT_UPDATE", moved)
	if latest, _ := lookup(); string(latest) != moved {
		t.Errorf("stale event after move: %s", latest)
	}
	apply("GUILD_SCHEDULED_EVENT_DELETE", moved)
	if _, ok := lookup(); ok {
		t.Fatal("deleted event still visible")
	}
	apply("GUILD_SCHEDULED_EVENT_CREATE", event)
	apply("GUILD_UPDATE", `{"id":"100","nsfw_level":1}`)
	if _, ok := lookup(); ok || view.CanViewGuild(100) {
		t.Fatal("event visible in an age-restricted server")
	}
	apply("GUILD_UPDATE", `{"id":"100","nsfw_level":0,"owner_configured_content_level":3}`)
	if _, ok := lookup(); ok || view.CanViewGuild(100) {
		t.Fatal("event visible to an ineligible account")
	}
	apply("USER_UPDATE", `{"id":"1","nsfw_allowed":true}`)
	if _, ok := lookup(); !ok || !view.CanViewGuild(100) {
		t.Fatal("missing event after eligibility change")
	}
	apply("GUILD_DELETE", `{"id":"100","unavailable":true}`)
	if _, ok := lookup(); ok || view.CanViewGuild(100) {
		t.Fatal("event still visible during outage")
	}
}

func TestExtensionGuildExpressions(t *testing.T) {
	s := &Session{st: state.New()}
	view := s.ExtensionAccess().State()
	apply := func(kind, data string) {
		t.Helper()
		if err := s.st.Apply(kind, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	apply("READY", `{"user":{"id":"1"},"guilds":[{"id":"100","emojis":[
		{"id":"7","name":"wave","roles":["931"],"animated":true,"user":{"id":"931","username":"hidden"}},
		{"id":"8","name":"hidden","guild_id":"200"},{"id":null,"name":"unicode"},{"id":"9","name":null}],
		"stickers":[{"id":"10","guild_id":"100","type":2,"name":"cheer","format_type":3,"available":false,"description":"hidden","tags":"hidden"},
		{"id":"11","guild_id":"200","name":"hidden"},{"id":"12","name":"premium","type":1,"pack_id":"23"}]}]}`)
	rows := view.GuildExpressions(100)
	if len(rows) != 2 || rows[0].ID != 7 || rows[0].GuildID != 100 || !rows[0].Animated || !rows[0].RoleRestricted || !rows[0].Available ||
		rows[1].ID != 10 || rows[1].Available || rows[1].FormatType != 3 {
		t.Fatalf("unexpected inventory: %+v", rows)
	}
	if data, err := json.Marshal(rows); err != nil || bytes.Contains(data, []byte("hidden")) || bytes.Contains(data, []byte("931")) {
		t.Fatalf("private expression fields in %s: %v", data, err)
	}
	rows[1].Name = "changed"
	apply("GUILD_EMOJIS_UPDATE", `{"guild_id":"100","emojis":[{"id":"13","name":"new","guild_id":"100"}]}`)
	rows = view.GuildExpressions(100)
	if len(rows) != 2 || rows[0].ID != 13 || rows[0].Kind != "emoji" || rows[1].Name != "cheer" || rows[1].Kind != "sticker" {
		t.Fatalf("replacement or isolation failure: %+v", rows)
	}
	apply("GUILD_STICKERS_UPDATE", `{"guild_id":"100","stickers":[]}`)
	if rows := view.GuildExpressions(100); len(rows) != 1 || rows[0].ID != 13 {
		t.Fatalf("removed sticker: %+v", rows)
	}
	apply("READY", `{"user":{"id":"2"},"guilds":[{"id":"100"}]}`)
	if rows := view.GuildExpressions(100); len(rows) != 0 {
		t.Fatalf("retained another account's expressions: %+v", rows)
	}
}

func TestExtensionScheduledEvents(t *testing.T) {
	s := &Session{st: state.New()}
	view := s.ExtensionAccess().State()
	apply := func(kind, data string) {
		t.Helper()
		if err := s.st.Apply(kind, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	const base = `"name":"Demo","scheduled_start_time":"2032-01-03T10:00:00Z"`
	const guild = `{"user":{"id":"1"},"guilds":[{"id":"100","roles":[{"id":"100","permissions":"1024"}],
		"channels":[{"id":"111","type":13},{"id":"112","type":2},{"id":"113","type":2,"permission_overwrites":[{"id":"100","type":0,"deny":"1024","allow":"0"}]}],
		"guild_scheduled_events":`
	const series = `{"id":"7","guild_id":"100","channel_id":"111","entity_type":1,"status":2,"recurrence_rule":{"frequency":2},` + base + `}`
	apply("READY", guild+`[`+series+`]}]}`)
	for _, bad := range []string{
		`"id":"8","guild_id":"100","channel_id":"113","entity_type":2,"status":1`,
		`"id":"9","guild_id":"100","channel_id":"111","entity_type":2,"status":1`,
		`"id":"10","guild_id":"100","channel_id":"112","entity_type":1,"status":1`,
		`"id":"11","guild_id":"100","channel_id":"0","entity_type":3,"status":1`,
		`"id":"12","guild_id":"100","channel_id":"112","entity_type":3,"status":1`,
		`"id":"13","guild_id":"100","entity_type":3,"status":3`,
		`"id":"14","guild_id":"100","entity_type":3,"status":4`,
		`"id":"15","guild_id":"100","entity_type":2,"status":1`,
		`"id":"16","guild_id":"100","entity_type":4,"status":1`,
	} {
		apply("GUILD_SCHEDULED_EVENT_CREATE", `{`+bad+`,`+base+`}`)
	}
	if rows := view.ScheduledEvents(100); len(rows) != 1 || rows[0].ID != 7 || !rows[0].Recurring || rows[0].ChannelID != 111 {
		t.Fatalf("expected just the visible Stage series without needing Connect: %+v", rows)
	}
	apply("GUILD_SCHEDULED_EVENT_UPDATE", `{"id":"7","guild_id":"100","channel_id":"113","entity_type":2,"status":1,`+base+`}`)
	if rows := view.ScheduledEvents(100); len(rows) != 0 {
		t.Fatalf("retained event moved to a hidden room: %+v", rows)
	}
	const external = `{"id":"20","guild_id":"100","channel_id":null,"entity_type":3,"status":1,` + base + `}`
	apply("GUILD_SCHEDULED_EVENT_CREATE", external)
	if rows := view.ScheduledEvents(100); len(rows) != 1 || rows[0].ID != 20 || rows[0].Recurring || rows[0].ChannelID != 0 {
		t.Fatalf("expected only the external event: %+v", rows)
	}
	apply("GUILD_SCHEDULED_EVENT_DELETE", external)
	if rows := view.ScheduledEvents(100); len(rows) != 0 {
		t.Fatalf("retained deleted event: %+v", rows)
	}
	apply("GUILD_SCHEDULED_EVENT_CREATE", series)
	apply("GUILD_DELETE", `{"id":"100","unavailable":true}`)
	if rows := view.ScheduledEvents(100); len(rows) != 0 {
		t.Fatalf("leaked event during outage: %+v", rows)
	}
	apply("READY", guild+`[{"id":"21","guild_id":"200","entity_type":3,"status":1,`+base+`}]}]}`)
	if rows := view.ScheduledEvents(100); len(rows) != 0 {
		t.Fatalf("stale or foreign event after reconnect: %+v", rows)
	}
}

func TestExtensionChannelFacts(t *testing.T) {
	s := &Session{st: state.New()}
	view := s.ExtensionAccess().State()
	ready := `{"user":{"id":"1"},"users":[{"id":"2"},{"id":"3","bot":true}],
		"guilds":[{"id":"100","properties":{"owner_id":"1"},"roles":[{"id":"100","permissions":"1024"}],
			"channels":[{"id":"110","type":0},{"id":"111","type":0,"permission_overwrites":[{"id":"100","type":0,"deny":"1024","allow":"0"}]},
				{"id":"112","type":21,"application_id":"700"},{"id":"113","type":2,"application_id":"701"},
				{"id":"114","type":13,"application_id":"702"}]}],
		"private_channels":[{"id":"200","type":1,"recipient_ids":["1","3"]},{"id":"201","type":1,"recipient_ids":["2"]},
			{"id":"202","type":3,"recipient_ids":["2","3"]},{"id":"203","type":1,"recipient_ids":["4"]}]}`
	if err := s.st.Apply("READY", json.RawMessage(ready)); err != nil {
		t.Fatal(err)
	}
	if app, ok := view.ChannelInfo(112); !ok || app.ApplicationID != 700 || app.DM || app.BotDM || app.GuildID != 100 {
		t.Fatalf("app channel binding = %+v", app)
	}
	if room, ok := view.ChannelInfo(113); !ok || room.AppBinding().ApplicationID != 701 || room.BotDM {
		t.Fatalf("voice assignment = %+v", room)
	}
	if stage, ok := view.ChannelInfo(114); !ok || stage.ApplicationID != 0 {
		t.Fatalf("Stage carried an assignment: %+v", stage)
	}
	if err := s.st.Apply("CHANNEL_UPDATE", json.RawMessage(`{"id":"113","application_id":null}`)); err != nil {
		t.Fatal(err)
	}
	if room, ok := view.ChannelInfo(113); !ok || room.ApplicationID != 0 {
		t.Fatalf("removed voice assignment = %+v", room)
	}
	for id, public := range map[snowflake.ID]bool{110: true, 111: false, 112: true, 113: true} {
		if c, ok := view.ChannelInfo(id); !ok || c.Public != public || c.ViewDenied || c.DM {
			t.Errorf("channel %s: %+v, want public=%t", id, c, public)
		}
	}
	for id, bot := range map[snowflake.ID]bool{200: true, 201: false, 202: false, 203: false} {
		if c, ok := view.ChannelInfo(id); !ok || c.BotDM != bot || c.DM == c.GroupDM {
			t.Errorf("DM %s: %+v, want bot=%t", id, c, bot)
		}
	}
	if err := s.st.Apply("GUILD_CREATE", json.RawMessage(`{"id":"300","roles":[{"id":"300","permissions":"1024"}],"channels":[{"id":"310","type":0}]}`)); err != nil {
		t.Fatal(err)
	}
	if c, ok := view.ChannelInfo(310); !ok || !c.Public || c.GuildID != 300 {
		t.Fatalf("channel of a new server: %+v", c)
	}
}

func TestExtensionParticipation(t *testing.T) {
	s := &Session{st: state.New()}
	view := s.ExtensionAccess().State()
	apply := func(event, data string) {
		t.Helper()
		if err := s.st.Apply(event, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	apply("READY", `{"user":{"id":"1","phone":"test"},"guilds":[{
		"id":"100","properties":{"owner_id":"2","verification_level":4,"verification_role_id":"101"},
		"roles":[{"id":"100","permissions":"66560"},{"id":"101","managed":true},{"id":"102","managed":false}],
		"channels":[{"id":"110","type":0}],"threads":[{"id":"111","parent_id":"110","type":11}]
	}],"merged_members":[[{"user_id":"1","roles":["102"]}]],
	"private_channels":[{"id":"200","type":1,"recipients":[{"id":"3","bot":true}]}]}`)
	check := func(allowed bool) {
		t.Helper()
		for _, id := range []snowflake.ID{110, 111, 200} {
			c, ok := view.ChannelInfo(id)
			if !ok || c.ViewDenied || c.HistoryDenied || c.ParticipationDenied != (!allowed && id != 200) {
				t.Fatalf("channel %d with participation %t: %+v", id, allowed, c)
			}
		}
	}
	check(false)
	apply("GUILD_UPDATE", `{"id":"100","name":"Renamed"}`)
	check(false)
	apply("GUILD_MEMBER_UPDATE", `{"guild_id":"100","user_id":"1","roles":["101","102"]}`)
	check(true)
	apply("GUILD_MEMBER_UPDATE", `{"guild_id":"100","user_id":"1","pending":true}`)
	check(false)
	apply("GUILD_MEMBER_UPDATE", `{"guild_id":"100","user_id":"1","pending":false}`)
	apply("USER_UPDATE", `{"id":"1","phone":null,"email":"me@example.invalid","verified":true}`)
	check(false)
	apply("GUILD_UPDATE", `{"id":"100","verification_role_id":null}`)
	check(true)
	apply("GUILD_UPDATE", `{"id":"100","features":["GUILD_ONBOARDING_EVER_ENABLED"]}`)
	apply("GUILD_MEMBER_UPDATE", `{"guild_id":"100","user_id":"1","joined_at":"2023-01-01T00:00:00Z"}`)
	check(false)
	apply("GUILD_MEMBER_UPDATE", `{"guild_id":"100","user_id":"1","joined_at":"2021-01-01T00:00:00Z"}`)
	check(true)
	apply("GUILD_ROLE_DELETE", `{"guild_id":"100","role_id":"102"}`)
	check(false)
	apply("USER_UPDATE", `{"id":"1","public_flags":1,"email":null}`)
	check(false)
	apply("USER_UPDATE", `{"id":"1","email":"me@example.invalid"}`)
	check(true)
	apply("GUILD_UPDATE", `{"id":"100","verification_role_id":"103"}`)
	check(false)
	apply("GUILD_MEMBER_UPDATE", `{"guild_id":"100","user_id":"1","flags":4}`)
	check(true)
	apply("GUILD_MEMBER_UPDATE", `{"guild_id":"100","user_id":"1","flags":0}`)
	apply("GUILD_UPDATE", `{"id":"100","owner_id":"1"}`)
	check(true)
	apply("USER_UPDATE", `{"id":"1","public_flags":0,"verified":false}`)
	apply("GUILD_UPDATE", `{"id":"100","owner_id":"2","verification_level":1,"verification_role_id":null}`)
	check(false)
	apply("USER_UPDATE", `{"id":"1","verified":true}`)
	check(true)
}

func TestExtensionChannelVisibility(t *testing.T) {
	s := &Session{st: state.New()}
	view := s.ExtensionAccess().State()
	apply := func(event, data string) {
		t.Helper()
		if err := s.st.Apply(event, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	apply("READY", `{"user":{"id":"1","nsfw_allowed":false},"guilds":[{
		"id":"100","properties":{"name":"Alpha","owner_id":"2"},
		"roles":[{"id":"100","permissions":"1024"}],
		"channels":[{"id":"111","type":16},{"id":"120","type":0,"nsfw":true}],
		"threads":[{"id":"112","type":19,"parent_id":"111"},{"id":"121","type":11,"parent_id":"120"}]
	}],"merged_members":[[{"user_id":"1","roles":[]}]]}`)
	check := func(visible bool, ids ...snowflake.ID) {
		t.Helper()
		for _, id := range ids {
			if c, ok := view.ChannelInfo(id); !ok || c.ViewDenied == visible {
				t.Errorf("channel %s, want visible %t: %+v", id, visible, c)
			}
		}
	}
	check(true, 111, 112)
	check(false, 120, 121)
	apply("CHANNEL_UPDATE", `{"id":"111","guild_id":"100","type":16,"permission_overwrites":[{"id":"1","type":1,"deny":"1024","allow":"0"}]}`)
	if !s.st.IsPublic(111) {
		t.Fatal("member overwrite must not change the @everyone classification")
	}
	check(false, 111, 112)
	apply("GUILD_MEMBER_REMOVE", `{"guild_id":"100","user":{"id":"1"}}`)
	check(false, 111, 112)
	apply("CHANNEL_UPDATE", `{"id":"111","guild_id":"100","type":16,"permission_overwrites":[]}`)
	apply("USER_UPDATE", `{"id":"1","nsfw_allowed":true}`)
	check(true, 111, 112, 120, 121)
	apply("USER_UPDATE", `{"id":"1","nsfw_allowed":null}`)
	apply("GUILD_UPDATE", `{"id":"100","owner_configured_content_level":3}`)
	check(false, 111, 112, 120, 121)
	apply("GUILD_UPDATE", `{"id":"100","owner_configured_content_level":0}`)
	check(true, 111, 112)
	apply("GUILD_DELETE", `{"id":"100","unavailable":true}`)
	check(false, 111, 112)
}

func TestExtensionMissingRoles(t *testing.T) {
	s := &Session{st: state.New()}
	view := s.ExtensionAccess().State()
	apply := func(event, data string) {
		t.Helper()
		if err := s.st.Apply(event, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	apply("READY", `{"user":{"id":"1"},"guilds":[{
		"id":"100","properties":{"owner_id":"2"},
		"roles":[{"id":"100","permissions":"1024"},{"id":"200","permissions":"0"}],
		"channels":[{"id":"111","type":16,"permission_overwrites":[
			{"id":"100","type":0,"allow":"1024"},{"id":"200","type":0,"allow":"65536"}]}],
		"threads":[{"id":"112","type":19,"parent_id":"111"}]
	}],"merged_members":[[{"user_id":"1","roles":["200"]}]]}`)
	check := func(visible, history bool) {
		t.Helper()
		for _, id := range []snowflake.ID{111, 112} {
			c, ok := view.ChannelInfo(id)
			if !ok || c.ViewDenied == visible || visible && !c.HistoryDenied != history {
				t.Errorf("channel %s = %+v, want visible %t, history %t", id, c, visible, history)
			}
			if s.st.CanNotify(1, id, false) != visible || s.st.CanNotify(1, id, true) != history {
				t.Errorf("channel %s notification eligibility, want live %t, reactions %t", id, visible, history)
			}
		}
	}
	check(true, true)
	apply("MESSAGE_CREATE", `{"id":"9","channel_id":"112","author":{"id":"2"},"content":"old"}`)
	if _, ok := view.Lookup(sdk.EntityMessage, 112, 9); !ok {
		t.Fatal("authorized post not cached")
	}
	apply("GUILD_ROLE_DELETE", `{"guild_id":"100","role_id":"200"}`)
	check(true, false)
	apply("GUILD_ROLE_DELETE", `{"guild_id":"100","role_id":"100"}`)
	check(false, false)
	apply("MESSAGE_CREATE", `{"id":"10","channel_id":"112","author":{"id":"2"},"mentions":[{"id":"1"}]}`)
	apply("GUILD_UPDATE", `{"id":"100","roles":[{"id":"100","permissions":"66560"}]}`)
	check(true, true)
	if rs, _ := s.st.ReadState(112); rs.MentionCount != 0 || len(view.Messages(112, 10)) != 0 {
		t.Fatal("restoring access exposed stale posts or a hidden mention")
	}
}

func TestExtensionPrivateThreadSync(t *testing.T) {
	s := &Session{st: state.New()}
	view := s.ExtensionAccess().State()
	apply := func(event, data string) {
		t.Helper()
		if err := s.st.Apply(event, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	check := func(id snowflake.ID, visible bool) {
		t.Helper()
		c, ok := view.ChannelInfo(id)
		if !ok || c.ViewDenied == visible {
			t.Errorf("thread %s: %+v, known %t, want access %t", id, c, ok, visible)
		}
	}
	apply("READY", `{"user":{"id":"1"},"guilds":[{
		"id":"100","properties":{"owner_id":"2"},"roles":[{"id":"100","permissions":"66560"}],
		"channels":[{"id":"111","type":0},{"id":"120","type":0}],
		"threads":[{"id":"112","type":12,"parent_id":"111","member":{"user_id":"1"}},
			{"id":"121","type":12,"parent_id":"120","member":{"user_id":"1"}},
			{"id":"122","type":12,"parent_id":"120","member":{"user_id":"2"}}]
	}],"merged_members":[[{"user_id":"1","roles":[]}]]}`)
	check(112, true)
	check(122, false)
	apply("THREAD_LIST_SYNC", `{"guild_id":"100","channel_ids":["111"],
		"threads":[{"id":"112","type":12,"parent_id":"111"}],
		"members":[{"id":"112","user_id":"2"},{"id":"122","user_id":"1"}]}`)
	check(112, false)
	check(121, true)
	check(122, false)
	apply("THREAD_MEMBERS_UPDATE", `{"id":"112","guild_id":"100","added_members":[{"user_id":"1","flags":2}]}`)
	check(112, true)
	apply("THREAD_LIST_SYNC", `{"guild_id":"100","channel_ids":[],"threads":[]}`)
	check(112, true)
	apply("THREAD_LIST_SYNC", `{"guild_id":"100","channel_ids":["111"],"threads":[]}`)
	if _, ok := view.ChannelInfo(112); ok {
		t.Error("removed private thread still available to extensions")
	}
	check(121, true)
	apply("THREAD_LIST_SYNC", `{"guild_id":"100","threads":[]}`)
	if _, ok := view.ChannelInfo(121); ok {
		t.Error("guild sync retained an inaccessible private thread")
	}
}

func TestExtensionHistoryFollowsPermissions(t *testing.T) {
	s := &Session{st: state.New()}
	view := s.ExtensionAccess().State()
	ready := `{"user":{"id":"1"},"guilds":[{
		"id":"100","properties":{"owner_id":"2"},"roles":[{"id":"100","permissions":"66560"}],
		"channels":[{"id":"111","type":16}],"threads":[{"id":"112","type":19,"parent_id":"111"}]
	}],"merged_members":[[{"user_id":"1","roles":[]}]]}`
	if err := s.st.Apply("READY", json.RawMessage(ready)); err != nil {
		t.Fatal(err)
	}
	for _, deny := range []string{"0", "65536", "0"} {
		update := `{"id":"111","guild_id":"100","type":16,"permission_overwrites":[{"id":"1","type":1,"allow":"0","deny":"` + deny + `"}]}`
		if err := s.st.Apply("CHANNEL_UPDATE", json.RawMessage(update)); err != nil {
			t.Fatal(err)
		}
		for _, id := range []snowflake.ID{111, 112} {
			d, ok := view.ChannelInfo(id)
			if !ok || d.ViewDenied || d.HistoryDenied != (deny == "65536") {
				t.Errorf("channel %s with deny %s: %+v", id, deny, d)
			}
		}
	}
}

func TestExtensionDMRecipientChanges(t *testing.T) {
	s := &Session{st: state.New()}
	view := s.ExtensionAccess().State()
	apply := func(event, data string) {
		t.Helper()
		if err := s.st.Apply(event, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	check := func(recipient snowflake.ID, bot bool) {
		t.Helper()
		if c, ok := view.ChannelInfo(301); !ok || len(c.Recipients) != 1 || c.Recipients[0] != recipient || c.BotDM != bot {
			t.Fatalf("DM = %+v, want %s with bot=%t", c, recipient, bot)
		}
	}
	apply("READY", `{"user":{"id":"1"},"private_channels":[{"id":"301","type":1,"recipient_ids":["3"]}]}`)
	check(3, false)
	apply("USER_UPDATE", `{"id":"3","username":"helper","bot":true}`)
	check(3, true)
	apply("CHANNEL_UPDATE", `{"id":"301","recipients":[{"id":"4","username":"Alice"}]}`)
	check(4, false)
	apply("CHANNEL_UPDATE", `{"id":"301","recipient_ids":["3"]}`)
	check(3, true)
	apply("USER_UPDATE", `{"id":"3","bot":false}`)
	check(3, false)
	apply("CHANNEL_DELETE", `{"id":"301"}`)
	if _, ok := view.ChannelInfo(301); ok {
		t.Fatal("a closed DM stayed available")
	}
	apply("CHANNEL_CREATE", `{"id":"301","type":1,"recipient_ids":["3"]}`)
	check(3, false)
}

func TestExtensionRequestConsent(t *testing.T) {
	s := &Session{st: state.New()}
	view := s.ExtensionAccess().State()
	apply := func(kind, data string) {
		t.Helper()
		if err := s.st.Apply(kind, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	const inbox = `{"user":{"id":"1"},"private_channels":[{"id":"301","type":1,"is_message_request":true,"recipients":[{"id":"3","bot":true}]}]`
	apply("READY", inbox+`,"regional_feature_config":{"teen_by_default_settings":"4"}}`)
	if err := s.st.PutMessages(301, json.RawMessage(`[{"id":"7","channel_id":"301","content":"secret","attachments":[{"id":"8","filename":"map"}]}]`)); err != nil {
		t.Fatal(err)
	}
	check := func(hidden, pending bool) {
		t.Helper()
		info, ok := view.ChannelInfo(301)
		if !ok || !info.BotDM || info.PendingRequest != pending || info.DownloadsHidden != hidden || info.HistoryDenied != hidden {
			t.Fatalf("pending=%t hidden=%t: %+v", pending, hidden, info)
		}
		_, message := view.Lookup(sdk.EntityMessage, 301, 7)
		_, file := view.Lookup(sdk.EntityAttachment, 301, 7, 8)
		if message == hidden || file == hidden || (len(view.Messages(301, 1)) == 1) == hidden {
			t.Fatalf("extension cache with hidden=%t: message=%t attachment=%t", hidden, message, file)
		}
		if _, _, err := s.st.BeginAttachment(1, 301, 7, 8); (err != nil) != hidden {
			t.Fatalf("download with hidden=%t: %v", hidden, err)
		}
		if context := activityCommandContext(s.st, 1, ChannelActivityTarget{ChannelID: 301}, 3); (context == activityBotDMContext) == pending {
			t.Fatalf("bot action context with pending=%t: %d", pending, context)
		}
	}
	check(true, true)
	apply("USER_UPDATE", `{"id":"1","age_verification_status":4}`)
	check(false, true)
	apply("USER_UPDATE", `{"id":"1","age_verification_status":3}`)
	check(false, true)
	_, valid, err := s.st.BeginAttachment(1, 301, 7, 8)
	if err != nil {
		t.Fatal(err)
	}
	apply("USER_UPDATE", `{"id":"1","age_verification_status":2}`)
	check(true, true)
	apply("CHANNEL_UPDATE", `{"id":"301","is_message_request":false}`)
	check(false, false)
	if valid() == nil {
		t.Fatal("an in-flight download survived losing access and later acceptance")
	}
	apply("CHANNEL_UPDATE", `{"id":"301","is_spam":true}`)
	check(false, true)
	apply("CHANNEL_UPDATE", `{"id":"301","is_spam":false,"flags":32}`)
	check(false, true)
	apply("READY", inbox+`}`)
	check(false, true)
}

func TestExtensionOfficialDMs(t *testing.T) {
	s := &Session{st: state.New()}
	view := s.ExtensionAccess().State()
	ready := `{"user":{"id":"1"},"users":[{"id":"2","bot":true,"system":true}],"private_channels":[
		{"id":"301","type":1,"recipient_ids":["1","2"]},
		{"id":"302","type":1,"recipients":[{"id":"3","system":true}]},
		{"id":"303","type":1,"recipients":[{"id":"4","bot":true}]}
	]}`
	if err := s.st.Apply("READY", json.RawMessage(ready)); err != nil {
		t.Fatal(err)
	}
	for _, id := range []snowflake.ID{301, 302} {
		if c, ok := view.ChannelInfo(id); !ok || !c.SystemDM || c.BotDM || !c.DM {
			t.Fatalf("system recipient: %+v", c)
		}
	}
	if err := s.st.Apply("USER_UPDATE", json.RawMessage(`{"id":"4","system":true}`)); err != nil {
		t.Fatal(err)
	}
	if c, _ := view.ChannelInfo(303); !c.SystemDM || c.BotDM {
		t.Fatalf("late system flag left a bot conversation: %+v", c)
	}
}

func TestExtensionInterviewChannels(t *testing.T) {
	s := &Session{st: state.New()}
	view := s.ExtensionAccess().State()
	ready := `{"user":{"id":"1"},"private_channels":[
		{"id":"301","type":1,"recipients":[{"id":"3","bot":true}]},
		{"id":"302","type":3,"flags":65536,"recipient_ids":[]}
	]}`
	if err := s.st.Apply("READY", json.RawMessage(ready)); err != nil {
		t.Fatal(err)
	}
	if c, ok := view.ChannelInfo(301); !ok || !c.BotDM {
		t.Fatalf("ordinary bot conversation: %+v", c)
	}
	if err := s.st.Apply("CHANNEL_UPDATE", json.RawMessage(`{"id":"301","flags":65538}`)); err != nil {
		t.Fatal(err)
	}
	for _, id := range []snowflake.ID{301, 302} {
		if c, ok := view.ChannelInfo(id); !ok || c.BotDM || c.GroupDM != (id == 302) {
			t.Errorf("interview %s = %+v, found %t", id, c, ok)
		}
	}
}

func TestChannelScopeTracksMediaAndDMChanges(t *testing.T) {
	s := &Session{st: state.New()}
	view := s.ExtensionAccess().State()
	ready := `{"user":{"id":"1"},"guilds":[{
		"id":"100","properties":{"name":"Alpha"},
		"roles":[{"id":"100","permissions":"1024"}],
		"channels":[{"id":"111","type":16,"parent_id":"101"}],
		"threads":[{"id":"112","type":19,"parent_id":"111"}]
	}],"private_channels":[{"id":"200","type":1,"recipients":[{"id":"3","bot":true}]}]}`
	if err := s.st.Apply("READY", json.RawMessage(ready)); err != nil {
		t.Fatal(err)
	}
	if c, ok := view.ChannelInfo(112); !ok || !c.Thread || !c.Public || c.ParentID != 111 || c.GuildID != 100 {
		t.Fatalf("media thread did not inherit public visibility: %+v", c)
	}
	for _, tc := range []struct {
		event, data    string
		parent, thread bool
	}{
		{"CHANNEL_UPDATE", `{"id":"111","flags":32768}`, true, true},
		{"THREAD_UPDATE", `{"id":"112","flags":32768}`, true, true},
		{"CHANNEL_UPDATE", `{"id":"111","flags":0}`, false, true},
		{"THREAD_UPDATE", `{"id":"112","flags":0}`, false, false},
	} {
		if err := s.st.Apply(tc.event, json.RawMessage(tc.data)); err != nil {
			t.Fatal(err)
		}
		parent, ok := view.ChannelInfo(111)
		thread, found := view.ChannelInfo(112)
		if !ok || !found || parent.DownloadsHidden != tc.parent || thread.DownloadsHidden != tc.thread {
			t.Fatalf("%s: hidden downloads parent=%t, thread=%t", tc.data, parent.DownloadsHidden, thread.DownloadsHidden)
		}
	}
	move := `{"id":"111","guild_id":"100","type":16,"parent_id":"102","permission_overwrites":[{"id":"100","type":0,"deny":"1024","allow":"0"}]}`
	if err := s.st.Apply("CHANNEL_UPDATE", json.RawMessage(move)); err != nil {
		t.Fatal(err)
	}
	if c, ok := view.ChannelInfo(111); !ok || c.ParentID != 102 || c.Public {
		t.Errorf("media parent after move: %+v", c)
	}
	if c, ok := view.ChannelInfo(112); !ok || !c.Thread || c.Public {
		t.Errorf("media thread after move: %+v", c)
	}
	dm, ok := view.ChannelInfo(200)
	if !ok || !dm.BotDM || !dm.DM || dm.GroupDM || dm.Public || len(dm.Recipients) != 1 || dm.Recipients[0] != 3 {
		t.Fatalf("inline bot DM: %+v", dm)
	}
	dm.Recipients[0] = 4
	if c, _ := view.ChannelInfo(200); !c.BotDM || c.Recipients[0] != 3 {
		t.Fatalf("mutated cache via extension: %+v", c)
	}
	if err := s.st.Apply("CHANNEL_UPDATE", json.RawMessage(`{"id":"200","type":3,"recipient_ids":["3","4"]}`)); err != nil {
		t.Fatal(err)
	}
	if c, ok := view.ChannelInfo(200); !ok || c.BotDM || c.DM || !c.GroupDM || c.Public {
		t.Errorf("group with a bot: %+v", c)
	}
}

func TestUserIDFromToken(t *testing.T) {
	first := base64.RawStdEncoding.EncodeToString([]byte("175928847299117063"))
	tests := []struct {
		token, want string
	}{
		{first + ".Gx1a2b.signature", "175928847299117063"},
		{"bm90LWFuLWlk.x.y", ""},
		{"", ""},
	}
	for _, tt := range tests {
		if got := userIDFromToken(tt.token); got != tt.want {
			t.Errorf("userIDFromToken(%q) = %q; want %q", tt.token, got, tt.want)
		}
	}
}

func TestFieldErrors(t *testing.T) {
	raw := json.RawMessage(`{
		"login": {"_errors": [{"code": "INVALID_LOGIN", "message": "Login or password is invalid."}]},
		"password": {"_errors": [{"code": "INVALID_LOGIN", "message": "Login or password is invalid."}]},
		"nested": {"inner": {"_errors": [{"code": "X", "message": "deep"}]}}
	}`)
	got := fieldErrors(raw)
	want := map[string]string{"login": "Login or password is invalid.", "password": "Login or password is invalid.", "nested": "deep"}
	for k, v := range want {
		if got[k] != v {
			t.Errorf("fieldErrors()[%q] = %q; want %q", k, got[k], v)
		}
	}
	if fieldErrors(nil) != nil {
		t.Error("fieldErrors(nil) is not nil")
	}
}

func TestCustomStatusActivity(t *testing.T) {
	s := &Session{}
	act := s.customStatusActivity(&settingsproto.CustomStatus{Text: "brb", EmojiName: "🍕"})
	if act == nil {
		t.Fatal("no activity for a set custom status")
	}
	if act["type"] != 4 || act["state"] != "brb" || act["name"] != "Custom Status" {
		t.Fatalf("activity = %v", act)
	}
	emoji, ok := act["emoji"].(map[string]any)
	if !ok || emoji["name"] != "🍕" || emoji["id"] != nil {
		t.Fatalf("emoji = %v", act["emoji"])
	}
	if s.customStatusActivity(&settingsproto.CustomStatus{Text: "old", ExpiresAtMs: 1}) != nil {
		t.Fatal("expired custom status produced an activity")
	}
	if s.customStatusActivity(&settingsproto.CustomStatus{}) != nil {
		t.Fatal("empty custom status produced an activity")
	}
}
