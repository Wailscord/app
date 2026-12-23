package rest

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/httpx"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type sent struct {
	method, path, body, contentType string
	header                          http.Header
	noAuth                          bool
}

type fakeDoer struct {
	reqs  []sent
	resps []func() (*httpx.Response, error)
}

func (f *fakeDoer) Do(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
	s := sent{method: r.Method, path: r.Path, contentType: r.ContentType, header: r.Header, noAuth: r.NoAuth}
	if r.Body != nil {
		b, err := io.ReadAll(r.Body)
		if err != nil {
			return nil, err
		}
		s.body = string(b)
	}
	f.reqs = append(f.reqs, s)
	if len(f.resps) > 0 {
		next := f.resps[0]
		f.resps = f.resps[1:]
		return next()
	}
	return &httpx.Response{Status: 200, Header: http.Header{}, Body: []byte(`{}`)}, nil
}

var (
	chID  = snowflake.MustParse("111111111111111111")
	msgID = snowflake.MustParse("222222222222222222")
	gID   = snowflake.MustParse("333333333333333333")
	uID   = snowflake.MustParse("444444444444444444")
)

func TestGiftCredentialsStayOutOfTraces(t *testing.T) {
	f := &fakeDoer{resps: []func() (*httpx.Response, error){
		func() (*httpx.Response, error) { return nil, errors.New("invalid PIN: private") },
	}}
	client := New(f)
	b := &bus.Bus{}
	client.SetBus(b)
	var routes []string
	defer b.Subscribe(TraceTopic, func(e bus.Event) { routes = append(routes, e.Payload.(Trace).Route) })()
	_, err := client.Do(t.Context(), "POST", "/billing/gift-card/view", nil, json.RawMessage(`{"pin":"private"}`))
	if err == nil {
		t.Fatal("expected a rejected PIN")
	}
	for _, path := range []string{"/entitlements/gift-codes/private", "/users/@me/entitlements/gift-codes/private", "/users/@me/outbound-promotions/codes", "/users/@me"} {
		if _, err := client.Do(t.Context(), "GET", path, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	if f.reqs[1].path != "/entitlements/gift-codes/private" || len(routes) != 1 || routes[0] != "/users/@me" {
		t.Fatalf("unexpected request or published routes %v", routes)
	}
}

func TestInvitationCodePrivacy(t *testing.T) {
	f := &fakeDoer{resps: []func() (*httpx.Response, error){
		func() (*httpx.Response, error) {
			return nil, &httpx.APIError{Status: 404, Message: "expired private-code"}
		},
	}}
	client := New(f)
	b := &bus.Bus{}
	client.SetBus(b)
	var routes []string
	defer b.Subscribe(TraceTopic, func(e bus.Event) { routes = append(routes, e.Payload.(Trace).Route) })()
	if _, err := client.ResolveInvite(t.Context(), "private-code", InviteQuery{InputValue: "private-code"}); err == nil {
		t.Fatal("expected expired invite")
	}
	for _, path := range []string{"/invites/private-code", "/guilds/42/invites"} {
		if _, err := client.Do(t.Context(), "GET", path, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	if len(f.reqs) != 3 || len(routes) != 1 || routes[0] != "/guilds/xxx/invites" {
		t.Fatal("only the list request should be visible")
	}
}

func TestConversationSummaryPrivacy(t *testing.T) {
	f := &fakeDoer{resps: []func() (*httpx.Response, error){
		func() (*httpx.Response, error) { return nil, &httpx.APIError{Status: 403, Message: "private history"} },
	}}
	client := New(f)
	b := &bus.Bus{}
	client.SetBus(b)
	var traces []Trace
	defer b.Subscribe(TraceTopic, func(e bus.Event) { traces = append(traces, e.Payload.(Trace)) })()
	if _, err := client.Do(t.Context(), "GET", "/channels/42/summaries", nil, nil); err == nil {
		t.Fatal("expected a rejected summary request")
	}
	for _, req := range []struct{ method, path string }{
		{"GET", "/channels/42/summaries/11"}, {"DELETE", "/channels/42/summaries/11"},
		{"GET", "/channels/42/messages/../%73ummaries/?limit=1"}, {"GET", "/channels/42/messages?query=summaries"},
		{"GET", "/channels/42/conversations"}, {"GET", "/channels/42/conversations/11"},
		{"GET", "/channels/42/conversations/11/messages"}, {"GET", "/channels/42/%63onversations/11/messages?limit=4"},
		{"POST", "/guilds/42/intelligence/search"}, {"POST", "/guilds/42/intelligence/search/suggestions"},
		{"POST", "/guilds/42/channels/../%69ntelligence/search?query=private"},
	} {
		if _, err := client.Do(t.Context(), req.method, req.path, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	if len(f.reqs) != 12 || f.reqs[2].method != "DELETE" || f.reqs[2].path != "/channels/42/summaries/11" || f.reqs[2].body != "" {
		t.Fatal("private requests changed or did not reach the transport")
	}
	if len(traces) != 1 || traces[0].Route != "/channels/xxx/messages" {
		t.Fatal("topic requests must be private without suppressing ordinary channel traces")
	}
}

func TestConnectionPrivacy(t *testing.T) {
	client := New(&fakeDoer{resps: []func() (*httpx.Response, error){
		func() (*httpx.Response, error) { return nil, errors.New("provider rejected private account") },
	}})
	b := &bus.Bus{}
	client.SetBus(b)
	defer b.Subscribe(TraceTopic, func(bus.Event) { t.Error("published a private connection trace") })()
	if _, err := client.Do(t.Context(), "POST", "/users/@me/connections/reddit/private/refresh", nil, nil); err == nil {
		t.Fatal("expected refresh rejection")
	}
	if _, err := client.Do(t.Context(), "POST", "/integrations/twitch-partners/join", nil, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := client.Do(t.Context(), "PUT", "/users/@me/relationships/42", nil, json.RawMessage(`{"note":"private"}`)); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/users/@me/connections", "/users/@me/connections/github/private", "/connections/spotify/authorize",
		"/friend-suggestions", "/friend-suggestions/42", "/connections/steam/callback/session-handoff"} {
		if _, err := client.Do(t.Context(), "GET", path, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
}

func TestMFAPrivacy(t *testing.T) {
	client := New(&fakeDoer{resps: []func() (*httpx.Response, error){
		func() (*httpx.Response, error) { return nil, errors.New("invalid key: private") },
	}})
	b := &bus.Bus{}
	client.SetBus(b)
	defer b.Subscribe(TraceTopic, func(bus.Event) { t.Error("published an account security trace") })()
	if _, err := client.Do(t.Context(), "POST", "/users/@me/mfa/codes-verification", nil, json.RawMessage(`{"key":"private"}`)); err == nil {
		t.Fatal("expected a rejected code")
	}
	for _, path := range []string{"/users/@me/mfa/totp/enable", "/users/@me/mfa/webauthn/credentials/abc",
		"/auth/verify/view-backup-codes-challenge", "/mfa/finish", "/auth/mfa/totp"} {
		if _, err := client.Do(t.Context(), "POST", path, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
}

func TestReferralPrivacy(t *testing.T) {
	client := New(&fakeDoer{})
	b := &bus.Bus{}
	client.SetBus(b)
	defer b.Subscribe(TraceTopic, func(bus.Event) { t.Error("published a private referral trace") })()
	if _, err := client.Do(t.Context(), "GET", "/referrals/123", nil, nil); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{
		"/users/@me/referrals/eligible-users", "/users/@me/referrals/456",
		"/users/@me/billing/subscriptions/preview", "/users/@me/billing/subscriptions",
	} {
		if _, err := client.Do(t.Context(), "POST", path, nil, json.RawMessage(`{"metadata":{"user_trial_offer_id":"123"}}`)); err != nil {
			t.Fatal(err)
		}
	}
}

func TestPremiumGroupPrivacy(t *testing.T) {
	f := &fakeDoer{resps: []func() (*httpx.Response, error){
		func() (*httpx.Response, error) { return nil, errors.New("ineligible friend: private") },
	}}
	client := New(f)
	b := &bus.Bus{}
	client.SetBus(b)
	var routes []string
	defer b.Subscribe(TraceTopic, func(e bus.Event) { routes = append(routes, e.Payload.(Trace).Route) })()
	const sub = "/users/@me/billing/subscriptions/123"
	if _, err := client.Do(t.Context(), "POST", sub+"/invites", nil, nil); err == nil {
		t.Fatal("expected a rejected invitation")
	}
	for _, path := range []string{
		"/users/@me/premium-group/membership", "/users/@me/premium-group/invites/123",
		sub + "/eligible-users?search_query=private", sub + "/members", sub + "/members/456/invite",
		"/users/@me/billing/subscriptions",
	} {
		if _, err := client.Do(t.Context(), "GET", path, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	if f.reqs[0].path != sub+"/invites" || len(routes) != 1 || routes[0] != "/users/@me/billing/subscriptions" {
		t.Fatalf("unexpected request or published routes %v", routes)
	}
}

func TestGameInvitePrivacy(t *testing.T) {
	f := &fakeDoer{resps: []func() (*httpx.Response, error){
		func() (*httpx.Response, error) {
			return nil, &httpx.APIError{Status: 400, Message: "private activity session"}
		},
	}}
	client := New(f)
	b := &bus.Bus{}
	client.SetBus(b)
	defer b.Subscribe(TraceTopic, func(bus.Event) { t.Error("published a private game invitation trace") })()
	if err := client.SendGameInvite(t.Context(), chID, 42, "activity", "party"); err == nil {
		t.Fatal("expected a rejected invitation")
	}
}

func TestWatchInvitePrivacy(t *testing.T) {
	f := &fakeDoer{resps: []func() (*httpx.Response, error){func() (*httpx.Response, error) {
		return nil, &httpx.APIError{Status: 503, Message: "private activity session"}
	}}}
	client := New(f)
	b := &bus.Bus{}
	client.SetBus(b)
	defer b.Subscribe(TraceTopic, func(bus.Event) { t.Error("published a private watch invitation trace") })()
	if err := client.SendWatchInvite(t.Context(), chID, 42, "activity", ""); err == nil || len(f.reqs) != 1 {
		t.Fatal("retried a watch invitation or lost the error")
	}
}

func TestAskToStreamPrivateFailure(t *testing.T) {
	f := &fakeDoer{resps: []func() (*httpx.Response, error){
		func() (*httpx.Response, error) {
			return nil, &httpx.APIError{Status: 503, Message: "private activity session"}
		},
	}}
	client := New(f)
	b := &bus.Bus{}
	client.SetBus(b)
	defer b.Subscribe(TraceTopic, func(bus.Event) { t.Error("published a stream request trace") })()
	if raw, err := client.AskToStream(t.Context(), 8, 11, 42, "activity", ""); err == nil || raw != nil || len(f.reqs) != 1 {
		t.Fatal("retried a stream request or returned a receipt on failure")
	}
}

func TestAskToStreamReceipt(t *testing.T) {
	for _, tc := range []struct{ response, want string }{
		{`{"id":"123","channel_id":"8","activity":{"session_id":"private"},"content":"<@11>"}`, `{"id":"123"}`},
		{`{"id":"123","channel_id":"9"}`, ""},
		{`{"id":"123"}`, ""},
		{`{"id":"0","channel_id":"8"}`, ""},
		{`{"id":"18446744073709551616","channel_id":"8"}`, ""},
		{`{"id":"123","id":"321","channel_id":"8"}`, ""},
		{"", ""},
	} {
		f := &fakeDoer{resps: []func() (*httpx.Response, error){
			func() (*httpx.Response, error) {
				return &httpx.Response{Status: 200, Body: []byte(tc.response)}, nil
			},
		}}
		got, err := New(f).AskToStream(t.Context(), 8, 11, 42, "activity", "")
		if err != nil || len(f.reqs) != 1 || string(got) != tc.want {
			t.Fatalf("receipt for %q = %s, %v (%d posts); want %q after one post", tc.response, got, err, len(f.reqs), tc.want)
		}
	}
}

func TestReportPrivacy(t *testing.T) {
	f := &fakeDoer{resps: []func() (*httpx.Response, error){
		func() (*httpx.Response, error) { return nil, errors.New("invalid report: private") },
	}}
	client := New(f)
	b := &bus.Bus{}
	client.SetBus(b)
	defer b.Subscribe(TraceTopic, func(bus.Event) { t.Error("published a private report trace") })()
	if _, err := client.Do(t.Context(), "POST", "/reporting/message", nil, json.RawMessage(`{"elements":{"details":"private"}}`)); err == nil {
		t.Fatal("expected a rejected report")
	}
	if _, err := client.Do(t.Context(), "POST", "/family-center/share-iar-with-parents", nil, nil); err != nil {
		t.Fatal(err)
	}
}

func TestBirthdayPrivacy(t *testing.T) {
	client := New(&fakeDoer{resps: []func() (*httpx.Response, error){
		func() (*httpx.Response, error) { return nil, errors.New("date_of_birth: private") },
	}})
	b := &bus.Bus{}
	client.SetBus(b)
	var traces []Trace
	defer b.Subscribe(TraceTopic, func(e bus.Event) { traces = append(traces, e.Payload.(Trace)) })()
	if _, err := client.Do(t.Context(), "PATCH", "/users/@me", nil, json.RawMessage(`{"date_of_birth":"private"}`)); err == nil {
		t.Fatal("expected a rejected account update")
	}
	if _, err := client.Do(t.Context(), "GET", "/users/@me", nil, nil); err != nil {
		t.Fatal(err)
	}
	if len(traces) != 1 || traces[0].Method != "GET" {
		t.Fatal("private account update entered the trace stream or account read was lost")
	}
}

func TestFamilyInvitePrivacy(t *testing.T) {
	f := &fakeDoer{resps: []func() (*httpx.Response, error){
		func() (*httpx.Response, error) { return nil, errors.New("invalid link_code: private") },
	}}
	client := New(f)
	b := &bus.Bus{}
	client.SetBus(b)
	var routes []string
	defer b.Subscribe(TraceTopic, func(e bus.Event) { routes = append(routes, e.Payload.(Trace).Route) })()
	const links = "/users/@me/linked-users"
	if _, err := client.Do(t.Context(), "POST", links, nil, json.RawMessage(`{"code":"private"}`)); err == nil {
		t.Fatal("expected a rejected link")
	}
	for _, method := range []string{"PATCH", "DELETE"} {
		if _, err := client.Do(t.Context(), method, links, nil, json.RawMessage(`{"linked_user_id":"123"}`)); err != nil {
			t.Fatal(err)
		}
	}
	for _, path := range []string{"/family-center/@me/link-code", "/family-center/connection-prerequisites", links} {
		if _, err := client.Do(t.Context(), "GET", path, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	if len(routes) != 0 {
		t.Fatalf("unexpected published routes %v", routes)
	}
}

func TestSafetyRequestPrivacy(t *testing.T) {
	apiErr := &httpx.APIError{Status: 400, Message: "invalid interview: private"}
	appealErr := errors.New("cannot send /safety-hub/request-review/sensitive-id")
	f := &fakeDoer{resps: []func() (*httpx.Response, error){
		func() (*httpx.Response, error) { return nil, apiErr },
		func() (*httpx.Response, error) { return nil, appealErr },
	}}
	client := New(f)
	b := &bus.Bus{}
	client.SetBus(b)
	var routes []string
	defer b.Subscribe(TraceTopic, func(e bus.Event) { routes = append(routes, e.Payload.(Trace).Route) })()
	if _, err := client.Do(t.Context(), "POST", "/age-verification/incode/interview", nil, nil); err != apiErr {
		t.Fatal("private error was lost to the caller")
	}
	if _, err := client.Do(t.Context(), "PUT", "/safety-hub/request-review/sensitive-id", nil, json.RawMessage(`{`)); err != appealErr {
		t.Fatal("private transport error was lost to the caller")
	}
	for _, tc := range []struct{ method, path string }{
		{"GET", "/family-center/@me"}, {"GET", "/family-center/123/activity"}, {"GET", "/family-center/more-activity/123/1/2/3"},
		{"PATCH", "/family-center/123/consents"}, {"GET", "/users/@me/parental-consent/warning"},
		{"GET", "/users/%40me/linked-users?code=private"}, {"GET", "/users/@me/linked-users/#private"},
		{"GET", "/age-verification/methods/v2"},
		{"POST", "/age-verification/verify/v2"}, {"POST", "/age-verification/manual-review"},
		{"POST", "/users/@me/age-verification/reset"}, {"POST", "/safety-hub/suspended/request-verification/v2"},
		{"GET", "/safety-hub/@me"}, {"PUT", "/safety-hub/request-review/123"},
		{"GET", "/users/@me/settings?filter=/family-center/@me"},
	} {
		if _, err := client.Do(t.Context(), tc.method, tc.path, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	if len(routes) != 1 || routes[0] != "/users/@me/settings" {
		t.Fatalf("unexpected published routes %v", routes)
	}
}

func TestFamilySchedulePrivacy(t *testing.T) {
	client := New(&fakeDoer{})
	b := &bus.Bus{}
	client.SetBus(b)
	var routes []string
	defer b.Subscribe(TraceTopic, func(e bus.Event) { routes = append(routes, e.Payload.(Trace).Route) })()
	const base = "/family-center/123/restricted-schedule/rule"
	for _, tc := range []struct{ method, path string }{
		{"POST", base}, {"PATCH", base + "s/bedtime"}, {"DELETE", base + "s/bedtime"}, {"GET", "/gateway"},
	} {
		if _, err := client.Do(t.Context(), tc.method, tc.path, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	if len(routes) != 1 || routes[0] != "/gateway" {
		t.Fatalf("unexpected published routes %v", routes)
	}
}

func TestTypedRequests(t *testing.T) {
	tests := []struct {
		name    string
		call    func(context.Context, *Client) error
		method  string
		path    string
		body    string
		context string
		noAuth  bool
	}{
		{
			name: "login",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.Login(ctx, LoginParams{Login: "a@b.c", Password: "pw"})
				return err
			},
			method: "POST", path: "/auth/login", noAuth: true,
			body: `{"login":"a@b.c","password":"pw","undelete":false,"login_source":null,"gift_code_sku_id":null}`,
		},
		{
			name: "login mfa",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.LoginMFA(ctx, MFATOTP, LoginMFAParams{Code: "123456", Ticket: "tk", LoginInstanceID: "li"})
				return err
			},
			method: "POST", path: "/auth/mfa/totp", noAuth: true,
			body: `{"code":"123456","ticket":"tk","login_source":null,"gift_code_sku_id":null,"login_instance_id":"li"}`,
		},
		{
			name: "sms send",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.SendMFASMS(ctx, "tk")
				return err
			},
			method: "POST", path: "/auth/mfa/sms/send", noAuth: true, body: `{"ticket":"tk"}`,
		},
		{
			name: "webauthn login",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.LoginWebAuthn(ctx, "tk", `{"id":"x"}`, nil, nil)
				return err
			},
			method: "POST", path: "/auth/conditional/finish", noAuth: true,
			body: `{"credential":"{\"id\":\"x\"}","ticket":"tk","source":null,"giftCodeSKUId":null}`,
		},
		{
			name:   "logout",
			call:   func(ctx context.Context, c *Client) error { return c.Logout(ctx, PushDevice{}) },
			method: "POST", path: "/auth/logout", body: `{"provider":null,"voip_provider":null}`,
		},
		{
			name: "logout of a phone",
			call: func(ctx context.Context, c *Client) error {
				return c.Logout(ctx, PushDevice{Provider: "gcm", Token: "device"})
			},
			method: "POST", path: "/auth/logout", body: `{"provider":"gcm","token":"device","voip_provider":null}`,
		},
		{
			name: "register device",
			call: func(ctx context.Context, c *Client) error {
				return c.RegisterDevice(ctx, PushDevice{Provider: "gcm", Token: "device"})
			},
			method: "POST", path: "/users/@me/devices",
			body: `{"provider":"gcm","token":"device","bypass_server_throttling_supported":true,"bundle_id":"com.discord"}`,
		},
		{
			name: "sync devices",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.SyncDevices(ctx, PushDevice{Provider: "gcm", Token: "device"}, []string{"a", "b"})
				return err
			},
			method: "PUT", path: "/users/@me/devices/sync",
			body: `{"provider":"gcm","token":"device","push_sync_tokens":["a","b"],"bypass_server_throttling_supported":true,"bundle_id":"com.discord"}`,
		},
		{
			name: "location metadata",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.LocationMetadata(ctx)
				return err
			},
			method: "GET", path: "/auth/location-metadata",
		},
		{
			name: "remote auth login",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.RemoteAuthLogin(ctx, "tk")
				return err
			},
			method: "POST", path: "/users/@me/remote-auth/login", noAuth: true, body: `{"ticket":"tk"}`,
		},
		{
			name: "messages before",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.Messages(ctx, chID, MessagesQuery{Before: msgID, Limit: 50})
				return err
			},
			method: "GET", path: "/channels/111111111111111111/messages?before=222222222222222222&limit=50",
		},
		{
			name: "messages around",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.Messages(ctx, chID, MessagesQuery{Limit: 30, Around: msgID, Preload: true})
				return err
			},
			method: "GET", path: "/channels/111111111111111111/messages?limit=30&around=222222222222222222&preload=true",
		},
		{
			name: "send reply",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.SendMessage(ctx, chID, SendMessageParams{
					Content:          "<@1> & hi",
					Nonce:            "1",
					MessageReference: &MessageReference{GuildID: gID, ChannelID: chID, MessageID: msgID},
					AllowedMentions:  NoReplyPing(),
				})
				return err
			},
			method: "POST", path: "/channels/111111111111111111/messages", context: `{"location":"chat_input"}`,
			body: `{"mobile_network_type":"unknown","content":"<@1> & hi","nonce":"1","tts":false,` +
				`"message_reference":{"guild_id":"333333333333333333","channel_id":"111111111111111111","message_id":"222222222222222222"},` +
				`"allowed_mentions":{"parse":["users","roles","everyone"],"replied_user":false},"flags":0}`,
		},
		{
			name: "wave sticker",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.SendMessage(ctx, chID, SendMessageParams{Nonce: "7", StickerIDs: []snowflake.ID{749054660769218631}, Location: "send_wave"})
				return err
			},
			method: "POST", path: "/channels/111111111111111111/messages", context: `{"location":"send_wave"}`,
			body: `{"mobile_network_type":"unknown","content":"","nonce":"7","tts":false,"flags":0,` +
				`"sticker_ids":["749054660769218631"]}`,
		},
		{
			name: "share theme with empty caption and zero-valued controls",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.SendMessage(ctx, chID, SendMessageParams{Nonce: "8", SharedTheme: &types.SharedTheme{Colors: []string{"223dF0"}}})
				return err
			},
			method: "POST", path: "/channels/111111111111111111/messages", context: `{"location":"share_custom_theme"}`,
			body: `{"mobile_network_type":"unknown","content":"","nonce":"8","tts":false,"flags":0,` +
				`"shared_client_theme":{"colors":["223dF0"],"gradient_angle":0,"base_mix":0,"base_theme":0}}`,
		},
		{
			name: "ask to join a playing session without a party id",
			call: func(ctx context.Context, c *Client) error {
				c.nonces.now = func() time.Time { return time.UnixMilli(snowflake.Epoch + 1) }
				return c.AskToJoinGame(ctx, chID, 42, "activity", "")
			},
			method: "POST", path: "/channels/111111111111111111/messages", context: `{"location":"activity_share"}`,
			body: `{"mobile_network_type":"unknown","content":"","nonce":"4194304","tts":false,"flags":0,` +
				`"application_id":"42","activity":{"type":5,"session_id":"activity"}}`,
		},
		{
			name: "ask to stream a game",
			call: func(ctx context.Context, c *Client) error {
				c.nonces.now = func() time.Time { return time.UnixMilli(snowflake.Epoch + 1) }
				_, err := c.AskToStream(ctx, chID, 123, 42, "activity", "party")
				return err
			},
			method: "POST", path: "/channels/111111111111111111/messages", context: `{"location":"activity_share"}`,
			body: `{"mobile_network_type":"unknown","content":"<@123>","nonce":"4194304","tts":false,"flags":0,` +
				`"application_id":"42","activity":{"type":6,"session_id":"activity","party_id":"party","target_user_id":"123"}}`,
		},
		{
			name: "ask to stream without a game",
			call: func(ctx context.Context, c *Client) error {
				c.nonces.now = func() time.Time { return time.UnixMilli(snowflake.Epoch + 1) }
				_, err := c.AskToStream(ctx, chID, 123, 0, "gateway", "")
				return err
			},
			method: "POST", path: "/channels/111111111111111111/messages", context: `{"location":"activity_share"}`,
			body: `{"mobile_network_type":"unknown","content":"<@123>","nonce":"4194304","tts":false,"flags":0,` +
				`"activity":{"type":6,"session_id":"gateway","target_user_id":"123"}}`,
		},
		{
			name: "invite to live game",
			call: func(ctx context.Context, c *Client) error {
				c.nonces.now = func() time.Time { return time.UnixMilli(snowflake.Epoch + 1) }
				return c.SendGameInvite(ctx, chID, 42, "activity", "party")
			},
			method: "POST", path: "/channels/111111111111111111/messages", context: `{"location":"activity_share"}`,
			body: `{"mobile_network_type":"unknown","content":"","nonce":"4194304","tts":false,"flags":0,` +
				`"application_id":"42","activity":{"type":1,"session_id":"activity","party_id":"party"}}`,
		},
		{
			name: "invite to watch without a party",
			call: func(ctx context.Context, c *Client) error {
				c.nonces.now = func() time.Time { return time.UnixMilli(snowflake.Epoch + 1) }
				return c.SendWatchInvite(ctx, chID, 42, "gateway", "")
			},
			method: "POST", path: "/channels/111111111111111111/messages", context: `{"location":"activity_share"}`,
			body: `{"mobile_network_type":"unknown","content":"","nonce":"4194304","tts":false,"flags":0,` +
				`"application_id":"42","activity":{"type":4,"session_id":"gateway"}}`,
		},
		{
			name: "invite to listening party",
			call: func(ctx context.Context, c *Client) error {
				c.nonces.now = func() time.Time { return time.UnixMilli(snowflake.Epoch + 1) }
				return c.SendSpotifyInvite(ctx, chID, 10, "activity")
			},
			method: "POST", path: "/channels/111111111111111111/messages", context: `{"location":"activity_share"}`,
			body: `{"mobile_network_type":"unknown","content":"","nonce":"4194304","tts":false,"flags":0,` +
				`"activity":{"type":3,"session_id":"activity","party_id":"spotify:10"}}`,
		},
		{
			name: "send with uploads and stickers",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.SendMessage(ctx, chID, SendMessageParams{
					Nonce:       "2",
					Flags:       FlagSuppressNotifications,
					StickerIDs:  []snowflake.ID{uID},
					Attachments: []Attachment{{ID: "0", Filename: "a.png", UploadedFilename: "abc/a.png", OriginalContentType: "image/png"}},
				})
				return err
			},
			method: "POST", path: "/channels/111111111111111111/messages", context: `{"location":"chat_input"}`,
			body: `{"mobile_network_type":"unknown","content":"","nonce":"2","tts":false,"flags":4096,` +
				`"sticker_ids":["444444444444444444"],` +
				`"attachments":[{"id":"0","filename":"a.png","uploaded_filename":"abc/a.png","original_content_type":"image/png"}]}`,
		},
		{
			name: "forward from dm",
			call: func(ctx context.Context, c *Client) error {
				c.nonces.now = func() time.Time { return time.UnixMilli(snowflake.Epoch + 1) }
				_, err := c.ForwardMessage(ctx, chID, MessageReference{ChannelID: chID, MessageID: msgID})
				return err
			},
			method: "POST", path: "/channels/111111111111111111/messages", context: `{"location":"forwarding"}`,
			body: `{"mobile_network_type":"unknown","content":"","nonce":"4194304","tts":false,` +
				`"message_reference":{"guild_id":null,"channel_id":"111111111111111111","message_id":"222222222222222222","type":1},"flags":0}`,
		},
		{
			name: "edit",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.EditMessage(ctx, chID, msgID, EditMessageParams{Content: "x"})
				return err
			},
			method: "PATCH", path: "/channels/111111111111111111/messages/222222222222222222", body: `{"content":"x"}`,
		},
		{
			name:   "delete",
			call:   func(ctx context.Context, c *Client) error { return c.DeleteMessage(ctx, chID, msgID) },
			method: "DELETE", path: "/channels/111111111111111111/messages/222222222222222222",
		},
		{
			name: "first ack",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.AckMessage(ctx, chID, msgID, AckParams{LastViewed: new(4000)})
				return err
			},
			method: "POST", path: "/channels/111111111111111111/messages/222222222222222222/ack",
			body: `{"token":null,"last_viewed":4000}`,
		},
		{
			name: "mark unread",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.MarkUnread(ctx, chID, msgID, 2)
				return err
			},
			method: "POST", path: "/channels/111111111111111111/messages/222222222222222222/ack",
			body: `{"manual":true,"mention_count":2}`,
		},
		{
			name: "bulk ack",
			call: func(ctx context.Context, c *Client) error {
				return c.BulkAck(ctx, []ReadStateAck{{ChannelID: chID, MessageID: msgID}})
			},
			method: "POST", path: "/read-states/ack-bulk",
			body: `{"read_states":[{"channel_id":"111111111111111111","message_id":"222222222222222222","read_state_type":0}]}`,
		},
		{
			name: "typing",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.Typing(ctx, chID)
				return err
			},
			method: "POST", path: "/channels/111111111111111111/typing",
		},
		{
			name: "pins",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.Pins(ctx, chID, 0, time.Date(2026, 1, 2, 3, 4, 5, 6e6, time.UTC))
				return err
			},
			method: "GET", path: "/channels/111111111111111111/messages/pins?limit=25&before=2026-01-02T03%3A04%3A05.006Z",
		},
		{
			name:   "pin",
			call:   func(ctx context.Context, c *Client) error { return c.PinMessage(ctx, chID, msgID) },
			method: "PUT", path: "/channels/111111111111111111/messages/pins/222222222222222222",
		},
		{
			name: "add unicode reaction",
			call: func(ctx context.Context, c *Client) error {
				return c.AddReaction(ctx, chID, msgID, Emoji{Name: "👍"}, "", false)
			},
			method: "PUT", path: "/channels/111111111111111111/messages/222222222222222222/reactions/%F0%9F%91%8D/@me?location=Message&type=0",
		},
		{
			name: "add custom burst reaction",
			call: func(ctx context.Context, c *Client) error {
				return c.AddReaction(ctx, chID, msgID, Emoji{Name: "blob", ID: uID}, "Message Shortcut", true)
			},
			method: "PUT", path: "/channels/111111111111111111/messages/222222222222222222/reactions/blob:444444444444444444/@me?location=Message%20Shortcut&type=1",
		},
		{
			name: "remove reaction",
			call: func(ctx context.Context, c *Client) error {
				return c.RemoveReaction(ctx, chID, msgID, Emoji{Name: "blob", ID: uID}, 0, "", false)
			},
			method: "DELETE", path: "/channels/111111111111111111/messages/222222222222222222/reactions/blob:444444444444444444/0/@me?location=Message&burst=false",
		},
		{
			name: "list reactions",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.Reactions(ctx, chID, msgID, Emoji{Name: "x"}, 100, 0, ReactionNormal)
				return err
			},
			method: "GET", path: "/channels/111111111111111111/messages/222222222222222222/reactions/x?limit=100&type=0",
		},
		{
			name: "vote poll",
			call: func(ctx context.Context, c *Client) error {
				return c.VotePoll(ctx, chID, msgID, []string{"1"})
			},
			method: "PUT", path: "/channels/111111111111111111/polls/222222222222222222/answers/@me", body: `{"answer_ids":["1"]}`,
		},
		{
			name: "search dm channel",
			call: func(ctx context.Context, c *Client) error {
				q := Query{{"content", "hello world"}, {"offset", "0"}}
				_, err := c.SearchMessages(ctx, SearchChannel, chID, q)
				return err
			},
			method: "GET", path: "/channels/111111111111111111/messages/search?content=hello%20world&offset=0",
		},
		{
			name: "thread from message",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.CreateThread(ctx, chID, msgID, CreateThreadParams{Name: "t", Type: 11, AutoArchiveDuration: 4320, Location: "Message"})
				return err
			},
			method: "POST", path: "/channels/111111111111111111/messages/222222222222222222/threads",
			body: `{"name":"t","type":11,"auto_archive_duration":4320,"location":"Message"}`,
		},
		{
			name: "forum post",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.CreateForumPost(ctx, chID, ForumPostParams{Name: "p", AutoArchiveDuration: 4320, Message: ForumMessage{Content: "c"}})
				return err
			},
			method: "POST", path: "/channels/111111111111111111/threads?use_nested_fields=true",
			body: `{"name":"p","auto_archive_duration":4320,"message":{"content":"c"}}`,
		},
		{
			name: "create upload",
			call: func(ctx context.Context, c *Client) error {
				c.d.(*fakeDoer).resps = []func() (*httpx.Response, error){func() (*httpx.Response, error) {
					return &httpx.Response{Status: 200, Body: []byte(`{"attachments":[{"id":0,"upload_url":"https://u","upload_filename":"x/a.png"}]}`)}, nil
				}}
				_, err := c.CreateUpload(ctx, chID, UploadFile{Filename: "a.png", FileSize: 3, ID: "7", OriginalContentType: "image/png"})
				return err
			},
			method: "POST", path: "/channels/111111111111111111/attachments",
			body: `{"files":[{"filename":"a.png","file_size":3,"id":"7","is_clip":false,"original_content_type":"image/png"}]}`,
		},
		{
			name: "profile popout",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.UserProfile(ctx, uID, ProfileQuery{Type: "popout", WithMutualGuilds: new(true), WithMutualFriends: new(true), GuildID: gID})
				return err
			},
			method: "GET", path: "/users/444444444444444444/profile?type=popout&with_mutual_guilds=true&with_mutual_friends=true&guild_id=333333333333333333",
		},
		{
			name: "profile modal",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.UserProfile(ctx, uID, ProfileQuery{Type: "modal", WithMutualGuilds: new(true), WithMutualFriends: new(false), WithMutualFriendsCount: new(true)})
				return err
			},
			method: "GET", path: "/users/444444444444444444/profile?type=modal&with_mutual_guilds=true&with_mutual_friends=false&with_mutual_friends_count=true",
		},
		{
			name: "current user",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.FetchCurrentUser(ctx, false)
				return err
			},
			method: "GET", path: "/users/@me?with_analytics_token=false",
		},
		{
			name:   "set note",
			call:   func(ctx context.Context, c *Client) error { return c.SetNote(ctx, uID, "n") },
			method: "PUT", path: "/users/@me/notes/444444444444444444", body: `{"note":"n"}`,
		},
		{
			name: "friend request pomelo",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.SendFriendRequest(ctx, "someone", Location("Add Friend"))
				return err
			},
			method: "POST", path: "/users/@me/relationships", context: `{"location":"Add Friend"}`,
			body: `{"username":"someone","discriminator":null}`,
		},
		{
			name: "accept friend",
			call: func(ctx context.Context, c *Client) error {
				return c.PutRelationship(ctx, uID, RelationshipParams{}, Location("Friends"))
			},
			method: "PUT", path: "/users/@me/relationships/444444444444444444", context: `{"location":"Friends"}`, body: `{}`,
		},
		{
			name:   "block",
			call:   func(ctx context.Context, c *Client) error { return c.BlockUser(ctx, uID, nil) },
			method: "PUT", path: "/users/@me/relationships/444444444444444444", body: `{"type":2}`,
		},
		{
			name: "open dm",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.CreateDM(ctx, []snowflake.ID{uID}, "Friends")
				return err
			},
			method: "POST", path: "/users/@me/channels", context: `{"location":"Friends"}`, body: `{"recipients":["444444444444444444"]}`,
		},
		{
			name: "settings proto patch",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.UpdateSettingsProto(ctx, SettingsPreloaded, "AAA=", new(5))
				return err
			},
			method: "PATCH", path: "/users/@me/settings-proto/1", body: `{"settings":"AAA=","required_data_version":5}`,
		},
		{
			name: "dm guild settings",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.UpdateGuildSettings(ctx, 0, json.RawMessage(`{"muted":true}`))
				return err
			},
			method: "PATCH", path: "/users/@me/guilds/@me/settings", body: `{"muted":true}`,
		},
		{
			name: "consent",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.SetConsent(ctx, nil, []string{"personalization"})
				return err
			},
			method: "POST", path: "/users/@me/consent", body: `{"grant":[],"revoke":["personalization"]}`,
		},
		{
			name: "archived threads",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.ArchivedThreads(ctx, chID, ArchivedThreadsQuery{Tags: []snowflake.ID{uID, gID}, TagSetting: TagMatchAll})
				return err
			},
			method: "GET", path: "/channels/111111111111111111/threads/search?archived=true&sort_by=last_message_time&sort_order=desc&limit=25&tag=444444444444444444%2C333333333333333333&tag_setting=match_all&offset=0",
		},
		{
			name:   "join thread",
			call:   func(ctx context.Context, c *Client) error { return c.JoinThread(ctx, chID, "Thread Browser") },
			method: "POST", path: "/channels/111111111111111111/thread-members/@me?location=Thread%20Browser",
		},
		{
			name: "resolve invite",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.ResolveInvite(ctx, "abc", InviteQuery{InputValue: "discord.gg/abc"})
				return err
			},
			method: "GET", path: "/invites/abc?inputValue=discord.gg%2Fabc&with_counts=true&with_expiration=true&with_permissions=true",
		},
		{
			name: "accept invite",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.AcceptInvite(ctx, "abc", AcceptInviteParams{SessionID: "s"}, Location("Join Guild"))
				return err
			},
			method: "POST", path: "/invites/abc", context: `{"location":"Join Guild"}`, body: `{"session_id":"s"}`,
		},
		{
			name:   "leave guild",
			call:   func(ctx context.Context, c *Client) error { return c.LeaveGuild(ctx, gID, false) },
			method: "DELETE", path: "/users/@me/guilds/333333333333333333", body: `{"lurking":false}`,
		},
		{
			name: "voice regions",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.VoiceRegions(ctx, 0)
				return err
			},
			method: "GET", path: "/voice/regions",
		},
		{
			name: "event users",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.ScheduledEventUsers(ctx, gID, uID, 0, 0)
				return err
			},
			method: "GET", path: "/guilds/333333333333333333/scheduled-events/444444444444444444/users?limit=100&with_member=true",
		},
		{
			name: "command index",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.ApplicationCommandIndex(ctx, CommandIndexTarget{GuildID: gID})
				return err
			},
			method: "GET", path: "/guilds/333333333333333333/application-command-index",
		},
		{
			name: "slash command",
			call: func(ctx context.Context, c *Client) error {
				_, err := c.RunApplicationCommand(ctx, ApplicationCommandParams{
					ApplicationID: uID, ChannelID: chID, SessionID: "s", Data: json.RawMessage(`{"name":"x"}`), Nonce: "9",
				})
				return err
			},
			method: "POST", path: "/interactions",
			body: `{"type":2,"application_id":"444444444444444444","channel_id":"111111111111111111","session_id":"s","data":{"name":"x"},"nonce":"9"}`,
		},
		{
			name: "kick",
			call: func(ctx context.Context, c *Client) error {
				return c.KickMember(ctx, gID, uID, "spam & bots")
			},
			method: "DELETE", path: "/guilds/333333333333333333/members/444444444444444444?reason=spam%20%26%20bots",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := &fakeDoer{}
			c := New(f)
			if err := tt.call(t.Context(), c); err != nil {
				t.Fatalf("call: %v", err)
			}
			if len(f.reqs) != 1 {
				t.Fatalf("sent %d requests, want 1", len(f.reqs))
			}
			r := f.reqs[0]
			if r.method != tt.method || r.path != tt.path {
				t.Errorf("request = %s %s; want %s %s", r.method, r.path, tt.method, tt.path)
			}
			if r.body != tt.body {
				t.Errorf("body = %s; want %s", r.body, tt.body)
			}
			if tt.body != "" && r.contentType != "application/json" {
				t.Errorf("content type = %q; want application/json", r.contentType)
			}
			if r.noAuth != tt.noAuth {
				t.Errorf("NoAuth = %v; want %v", r.noAuth, tt.noAuth)
			}
			got := r.header.Get("X-Context-Properties")
			want := ""
			if tt.context != "" {
				want = base64.StdEncoding.EncodeToString([]byte(tt.context))
			}
			if got != want {
				t.Errorf("X-Context-Properties = %q; want %q", got, want)
			}
		})
	}
}

func TestRejectInvalidSharedTheme(t *testing.T) {
	f := &fakeDoer{}
	c := New(f)
	for _, theme := range []types.SharedTheme{
		{}, {Colors: []string{"#aa8844"}}, {Colors: []string{"000000", "zz33ff"}},
		{Colors: []string{"000000", "001122", "334455", "ff36ff", "fff699", "cc1144"}},
		{Colors: []string{"ad3d8e"}, GradientAngle: 361}, {Colors: []string{"000099"}, BaseMix: -1},
		{Colors: []string{"000099"}, BaseTheme: 5},
	} {
		if _, err := c.SendMessage(t.Context(), chID, SendMessageParams{Content: "caption", SharedTheme: &theme}); err == nil {
			t.Fatalf("sent invalid theme %+v", theme)
		}
	}
	if len(f.reqs) != 0 {
		t.Fatal("an invalid theme sent its caption")
	}
}

func TestNonceFormat(t *testing.T) {
	ms := snowflake.Epoch + 1_000_000
	g := &NonceGenerator{now: func() time.Time { return time.UnixMilli(ms) }}
	base := uint64(1_000_000) << 22
	for i := range uint64(3) {
		if got := uint64(g.Next()); got != base+i {
			t.Fatalf("Next() #%d = %d; want %d", i, got, base+i)
		}
	}
	ms++
	if got := g.NextString(); got != snowflake.ID(uint64(1_000_001)<<22).String() {
		t.Errorf("NextString() after new millisecond = %s; want sequence 0", got)
	}
	if got, want := InteractionNonce(time.UnixMilli(snowflake.Epoch+5)), "20971520"; got != want {
		t.Errorf("InteractionNonce = %s; want %s", got, want)
	}
}

func TestNonceOverflowWaitsForNextMillisecond(t *testing.T) {
	ms := snowflake.Epoch + 10
	calls := 0
	g := &NonceGenerator{now: func() time.Time {
		calls++
		if calls > 4097 {
			return time.UnixMilli(ms + 1)
		}
		return time.UnixMilli(ms)
	}}
	for range 4096 {
		g.Next()
	}
	if got, want := uint64(g.Next()), uint64(11)<<22; got != want {
		t.Errorf("Next() after 4096 = %d; want %d", got, want)
	}
}

func TestRetriesFailedStatuses(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := &fakeDoer{resps: []func() (*httpx.Response, error){
			func() (*httpx.Response, error) { return nil, &httpx.APIError{Status: 502} },
			func() (*httpx.Response, error) { return &httpx.Response{Status: 200, Body: []byte(`[]`)}, nil },
		}}
		start := time.Now()
		if _, err := New(f).Messages(t.Context(), chID, MessagesQuery{Limit: 50}); err != nil {
			t.Fatalf("Messages: %v", err)
		}
		if d := time.Since(start); d < 500*time.Millisecond || d > 1500*time.Millisecond {
			t.Errorf("backoff = %s; want 500ms to 1.5s", d)
		}
		if len(f.reqs) != 2 {
			t.Fatalf("sent %d requests, want 2", len(f.reqs))
		}
		if got := f.reqs[0].header.Get("X-Failed-Requests"); got != "" {
			t.Errorf("first attempt X-Failed-Requests = %q; want none", got)
		}
		if got := f.reqs[1].header.Get("X-Failed-Requests"); got != "1" {
			t.Errorf("retry X-Failed-Requests = %q; want 1", got)
		}
	})
}

func TestAckResendsAsNewRequest(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := &fakeDoer{resps: []func() (*httpx.Response, error){
			func() (*httpx.Response, error) { return nil, &httpx.APIError{Status: 400} },
			func() (*httpx.Response, error) {
				return &httpx.Response{Status: 200, Body: []byte(`{"token":"t"}`)}, nil
			},
		}}
		start := time.Now()
		if _, err := New(f).AckMessage(t.Context(), chID, msgID, AckParams{}); err != nil {
			t.Fatalf("AckMessage: %v", err)
		}
		if d := time.Since(start); d != 2*time.Second {
			t.Errorf("resend delay = %s; want 2s", d)
		}
		if len(f.reqs) != 2 || f.reqs[1].header.Get("X-Failed-Requests") != "" {
			t.Errorf("resend: %d requests, X-Failed-Requests %q; want 2 and none", len(f.reqs), f.reqs[len(f.reqs)-1].header.Get("X-Failed-Requests"))
		}
	})
}

func TestClientErrorsAreNotRetried(t *testing.T) {
	apiErr := &httpx.APIError{Status: 403, Code: 50001}
	f := &fakeDoer{resps: []func() (*httpx.Response, error){func() (*httpx.Response, error) { return nil, apiErr }}}
	_, err := New(f).Messages(t.Context(), chID, MessagesQuery{})
	if !errors.Is(err, apiErr) {
		t.Fatalf("err = %v; want the API error unchanged", err)
	}
	if len(f.reqs) != 1 {
		t.Errorf("sent %d requests, want 1", len(f.reqs))
	}
}

func TestIndexingResponse(t *testing.T) {
	f := &fakeDoer{resps: []func() (*httpx.Response, error){func() (*httpx.Response, error) {
		return &httpx.Response{Status: 202, Header: http.Header{"Retry-After": {"3"}}, Body: []byte(`{}`)}, nil
	}}}
	_, err := New(f).SearchMessages(t.Context(), SearchGuild, gID, nil)
	ie, ok := errors.AsType[*IndexingError](err)
	if !ok || ie.RetryAfter != 3*time.Second {
		t.Fatalf("err = %v; want IndexingError with 3s", err)
	}
}

func TestCaptchaAndMFAHeaders(t *testing.T) {
	f := &fakeDoer{}
	c := New(f).WithCaptcha(Captcha{Key: "k", RqToken: "r", SessionID: "s"}).WithMFA("m")
	if _, err := c.Login(t.Context(), LoginParams{}); err != nil {
		t.Fatal(err)
	}
	h := f.reqs[0].header
	for k, want := range map[string]string{"X-Captcha-Key": "k", "X-Captcha-Rqtoken": "r", "X-Captcha-Session-Id": "s", "X-Discord-MFA-Authorization": "m"} {
		if got := h.Get(k); got != want {
			t.Errorf("%s = %q; want %q", k, got, want)
		}
	}
	f.reqs = nil
	if _, err := New(f).Login(t.Context(), LoginParams{}); err != nil {
		t.Fatal(err)
	}
	if got := f.reqs[0].header.Get("X-Captcha-Key"); got != "" {
		t.Errorf("base client leaked captcha header %q", got)
	}
}

func TestEncoding(t *testing.T) {
	tests := []struct{ in, component, uri string }{
		{"a b&c=d/é", "a%20b%26c%3Dd%2F%C3%A9", "a%20b&c=d/%C3%A9"},
		{"-_.!~*'()", "-_.!~*'()", "-_.!~*'()"},
	}
	for _, tt := range tests {
		if got := encodeURIComponent(tt.in); got != tt.component {
			t.Errorf("encodeURIComponent(%q) = %q; want %q", tt.in, got, tt.component)
		}
		if got := encodeURI(tt.in); got != tt.uri {
			t.Errorf("encodeURI(%q) = %q; want %q", tt.in, got, tt.uri)
		}
	}
	if got, want := pathSegment("a b👍:1"), "a%20b%F0%9F%91%8D:1"; got != want {
		t.Errorf("pathSegment = %q; want %q", got, want)
	}
}

func TestLastViewedDay(t *testing.T) {
	if got := LastViewedDay(time.UnixMilli(snowflake.Epoch + 1)); got != 1 {
		t.Errorf("LastViewedDay(epoch+1ms) = %d; want 1", got)
	}
	if got := LastViewedDay(time.UnixMilli(snowflake.Epoch + 86_400_000)); got != 1 {
		t.Errorf("LastViewedDay(epoch+1d) = %d; want 1", got)
	}
}

func TestGenericDo(t *testing.T) {
	f := &fakeDoer{}
	_, err := New(f).Do(t.Context(), "POST", "/x", map[string][]string{"b": {"2"}, "a": {"1"}}, json.RawMessage(`{"k":1}`))
	if err != nil {
		t.Fatal(err)
	}
	r := f.reqs[0]
	if r.path != "/x?a=1&b=2" || r.body != `{"k":1}` {
		t.Errorf("Do sent %s %s; want /x?a=1&b=2 {\"k\":1}", r.path, r.body)
	}
	if !strings.HasPrefix(r.contentType, "application/json") {
		t.Errorf("content type = %q", r.contentType)
	}
}
