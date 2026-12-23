package session

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/storage"
)

type requestDoerFunc func(context.Context, *httpx.Request) (*httpx.Response, error)

func (f requestDoerFunc) Do(ctx context.Context, r *httpx.Request) (*httpx.Response, error) {
	return f(ctx, r)
}

func requestSession(t *testing.T, doer requestDoerFunc) *Session {
	t.Helper()
	s := savedSession(t, twoLogins())
	s.rest = rest.New(doer)
	s.id.SetAuthToken(s.token)
	s.http.SetToken(s.token)
	s.conn.SetAuthToken(s.token)
	if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"10","username":"first","discriminator":"0"},"auth_session_id_hash":"current-device"}`)); err != nil {
		t.Fatal(err)
	}
	return s
}

func recordNativeRequest(t *testing.T, r *httpx.Request) fakeReq {
	t.Helper()
	var body []byte
	if r.Body != nil {
		var err error
		body, err = io.ReadAll(r.Body)
		if err != nil {
			t.Fatal(err)
		}
	}
	return fakeReq{method: r.Method, path: r.Path, header: r.Header, body: body}
}

func nativeResponse(body string) (*httpx.Response, error) {
	return &httpx.Response{Status: http.StatusOK, Body: []byte(body)}, nil
}

func TestLoginMFACaptchaRetry(t *testing.T) {
	var requests []fakeReq
	s := requestSession(t, func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
		if !r.NoAuth || r.Method != http.MethodPost || r.Path != "/auth/mfa/totp" {
			t.Fatal("login challenge escaped its unauthenticated MFA endpoint")
		}
		requests = append(requests, recordNativeRequest(t, r))
		return nil, &httpx.APIError{
			Status: 400, CaptchaKey: []string{"captcha-required"}, CaptchaService: "recaptcha_enterprise",
			CaptchaSessionID: "session", ShouldServeInvisible: true, UserFlow: "login_mfa",
			Body: []byte(`{"token":"private"}`),
		}
	})
	challenge := MFAChallenge{Ticket: "pending", LoginInstanceID: "private"}
	result, err := s.SubmitMFA(t.Context(), challenge, "totp", "123456", nil)
	if err != nil {
		t.Fatal(err)
	}
	var fields map[string]any
	if err := json.Unmarshal(result.Captcha, &fields); err != nil || fields["user_flow"] != "login_mfa" ||
		fields["should_serve_invisible"] != true || fields["captcha_service"] != "recaptcha_enterprise" ||
		fields["captcha_session_id"] != "session" || bytes.Contains(result.Captcha, []byte("private")) {
		t.Fatal("login dropped challenge metadata or exposed private login fields")
	}
	for _, retry := range []*rest.Captcha{{SessionID: "session"}, nil} {
		if _, err := s.SubmitMFA(t.Context(), challenge, "totp", "123456", retry); err != nil {
			t.Fatal(err)
		}
	}
	if len(requests) != 3 || !bytes.Equal(requests[0].body, requests[1].body) || !bytes.Contains(requests[1].body, []byte(`"login_instance_id":"private"`)) ||
		requests[0].header.Get("X-Captcha-Session-Id") != "" || requests[1].header.Get("X-Captcha-Session-Id") != "session" ||
		requests[2].header.Get("X-Captcha-Session-Id") != "" {
		t.Fatal("the challenge changed the MFA attempt or leaked into the next request")
	}
}

func TestLoginSMSDelivery(t *testing.T) {
	var requests []fakeReq
	s := requestSession(t, func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
		if !r.NoAuth || r.Method != http.MethodPost || r.Path != "/auth/mfa/sms/send" {
			t.Fatal("text request escaped the unauthenticated delivery endpoint")
		}
		req := recordNativeRequest(t, r)
		if string(req.body) != `{"ticket":"pending"}` {
			t.Fatal("text delivery changed the ticket or included a sign-in proof")
		}
		requests = append(requests, req)
		switch len(requests) {
		case 1:
			return nil, &httpx.APIError{Status: 400, CaptchaKey: []string{"captcha-required"}, CaptchaService: "turnstile",
				CaptchaSessionID: "delivery", Body: []byte(`{"ticket":"private","token":"private","phone":"private"}`)}
		case 2:
			return nativeResponse(`{"phone":"+12025550141","token":"private"}`)
		case 3:
			return nativeResponse(`{"phone":"*** *** 1234"}`)
		case 4:
			return nativeResponse(`{"phone":"123"}`)
		case 5:
			return nativeResponse(`{}`)
		default:
			return nil, &httpx.APIError{Status: 429, Message: "Please wait"}
		}
	})
	challenge, err := s.SendMFASMS(t.Context(), "pending", nil)
	if err != nil || challenge.Phone != "" || !bytes.Contains(challenge.Captcha, []byte(`"captcha_session_id":"delivery"`)) ||
		bytes.Contains(challenge.Captcha, []byte("private")) {
		t.Fatal("SMS challenge was dropped or exposed other account data")
	}
	for i, want := range []string{"**** 0141", "**** 1234", "", ""} {
		var retry *rest.Captcha
		if i == 0 {
			retry = &rest.Captcha{SessionID: "delivery"}
		}
		result, err := s.SendMFASMS(t.Context(), "pending", retry)
		if err != nil || result.Phone != want || result.Captcha != nil {
			t.Fatalf("unexpected delivery hint at step %d", i)
		}
	}
	if _, err := s.SendMFASMS(t.Context(), "pending", nil); err == nil {
		t.Fatal("throttled request reported as delivered")
	}
	for i, req := range requests {
		if (req.header.Get("X-Captcha-Session-Id") == "delivery") != (i == 1) {
			t.Fatal("delivery challenge leaked outside its retry")
		}
	}
}

func TestChannelRequestPreservesSuccessStatus(t *testing.T) {
	s := requestSession(t, func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		if req.Method != http.MethodPost || req.Path != "/guilds/42/channels" {
			t.Fatalf("unexpected request: %s %s", req.Method, req.Path)
		}
		return &httpx.Response{Status: http.StatusCreated, Body: []byte(`{"id":"61"}`)}, nil
	})
	defer s.Stop()
	raw, status, err := s.Request(t.Context(), http.MethodPost, "/guilds/42/channels", nil, json.RawMessage(`{"type":0,"name":"news"}`), RequestOptions{})
	if err != nil || status != http.StatusCreated || string(raw) != `{"id":"61"}` {
		t.Fatalf("channel creation: %d %s, %v", status, raw, err)
	}
}

func TestRequestMFARetriesOriginalWithoutCachingAuthorization(t *testing.T) {
	var requests []fakeReq
	s := requestSession(t, func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
		requests = append(requests, recordNativeRequest(t, r))
		if r.Path == "/mfa/finish" {
			return nativeResponse(`{"token":"step-up-authorization"}`)
		}
		return nativeResponse(`{"accepted":true}`)
	})
	body := json.RawMessage(`{"session_id_hashes":["other-device"]}`)
	proof := &rest.MFAVerification{Ticket: "server-ticket", MFAType: "totp", Data: "123456"}
	_, _, err := s.Request(t.Context(), http.MethodPost, "/auth/sessions/logout", nil, body, RequestOptions{
		MFA: proof, Context: json.RawMessage(`{"location":"User Settings"}`), AuditLogReason: "reason / audit",
		Captcha: &rest.Captcha{Key: "user-captcha", RqToken: "captcha-request", SessionID: "captcha-session"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(requests) != 2 || requests[0].path != "/mfa/finish" || requests[1].path != "/auth/sessions/logout" {
		t.Fatalf("unexpected proof/request sequence: %v", requests)
	}
	finish, original := requests[0], requests[1]
	if string(finish.body) != `{"ticket":"server-ticket","mfa_type":"totp","data":"123456"}` || finish.header.Get("Authorization") != "a-secret" {
		t.Fatal("MFA finish did not use the originating login and supplied proof")
	}
	for _, key := range []string{"X-Discord-MFA-Authorization", "X-Context-Properties", "X-Audit-Log-Reason", "X-Captcha-Key"} {
		if finish.header.Get(key) != "" {
			t.Fatalf("original action header %s leaked into MFA finish", key)
		}
	}
	if !bytes.Equal(original.body, body) || original.header.Get("Authorization") != "a-secret" || original.header.Get("X-Discord-MFA-Authorization") != "step-up-authorization" || original.header.Get("X-Captcha-Key") != "user-captcha" || original.header.Get("X-Context-Properties") == "" {
		t.Fatal("the authorized retry changed its action or lost required headers")
	}
	if _, _, err := s.Request(t.Context(), http.MethodGet, "/users/@me/inventory", nil, nil, RequestOptions{}); err != nil {
		t.Fatal(err)
	}
	if requests[2].header.Get("X-Discord-MFA-Authorization") != "" {
		t.Fatal("step-up authorization was reused by another request")
	}
	book, err := s.readAccounts()
	if err != nil || book.Users[0].Token != "a-secret" {
		t.Fatalf("MFA authorization replaced the saved login: %v", err)
	}
}

func TestLogoutDevicesMFACaptchaIsolation(t *testing.T) {
	var requests []fakeReq
	s := requestSession(t, func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
		requests = append(requests, recordNativeRequest(t, r))
		if len(requests) == 1 {
			return nil, &httpx.APIError{Status: 400, CaptchaKey: []string{"captcha-required"}}
		}
		if r.Path == "/mfa/finish" {
			return nativeResponse(`{"token":"step-up-authorization"}`)
		}
		return nativeResponse(`{}`)
	})
	var proof rest.MFAVerification
	if err := json.Unmarshal([]byte(`{"ticket":"pending","mfa_type":"sms","data":"123456"}`), &proof); err != nil {
		t.Fatal(err)
	}
	action := &rest.Captcha{SessionID: "logout"}
	logout := func() error { return s.LogoutDevices(t.Context(), "current-device", []string{"other"}, &proof, action) }
	if _, ok := errors.AsType[*MFAError](logout()); !ok || len(requests) != 1 || requests[0].path != "/mfa/finish" {
		t.Fatal("the challenge did not stop the original action")
	}
	if err := json.Unmarshal([]byte(`{"captcha":{"sessionId":"finish","rqtoken":"finish-request"}}`), &proof); err != nil {
		t.Fatal(err)
	}
	if err := logout(); err != nil {
		t.Fatal(err)
	}
	if len(requests) != 3 || requests[1].path != "/mfa/finish" || requests[2].path != "/auth/sessions/logout" ||
		!bytes.Equal(requests[0].body, requests[1].body) || requests[0].header.Get("X-Captcha-Session-Id") != "" ||
		requests[1].header.Get("X-Captcha-Session-Id") != "finish" || requests[1].header.Get("X-Captcha-Rqtoken") != "finish-request" ||
		requests[2].header.Get("X-Captcha-Session-Id") != "logout" || requests[2].header.Get("X-Captcha-Rqtoken") != "" ||
		requests[2].header.Get("X-Discord-MFA-Authorization") != "step-up-authorization" {
		t.Fatal("the MFA CAPTCHA changed the proof body or crossed request boundaries")
	}
}

func TestRequestMFAFailureNeverRunsOriginal(t *testing.T) {
	for _, missingToken := range []bool{false, true} {
		t.Run(map[bool]string{false: "wrong-code", true: "missing-authorization"}[missingToken], func(t *testing.T) {
			var requests []fakeReq
			s := requestSession(t, func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
				requests = append(requests, recordNativeRequest(t, r))
				if missingToken {
					return nativeResponse(`{}`)
				}
				return nil, &httpx.APIError{Status: 400, Code: 60008, Body: []byte(`{"code":60008,"message":"Invalid code"}`)}
			})
			_, _, err := s.Request(t.Context(), http.MethodPost, "/users/@me/delete", nil, json.RawMessage(`{"password":"user-password"}`), RequestOptions{MFA: &rest.MFAVerification{Ticket: "ticket", MFAType: "totp", Data: "000000"}})
			if _, ok := errors.AsType[*MFAError](err); !ok || len(requests) != 1 || requests[0].path != "/mfa/finish" {
				t.Fatalf("failed proof reached account mutation: %v", err)
			}
		})
	}
}

func TestRequestMFAStopsWhenLoginChangesDuringFinish(t *testing.T) {
	var s *Session
	var paths []string
	s = requestSession(t, func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
		paths = append(paths, r.Path)
		s.cancel()
		return nativeResponse(`{"token":"old-account-authorization"}`)
	})
	_, _, err := s.Request(t.Context(), http.MethodPost, "/auth/sessions/logout", nil, json.RawMessage(`{"session_id_hashes":["other"]}`), RequestOptions{MFA: &rest.MFAVerification{Ticket: "ticket", MFAType: "totp", Data: "123456"}})
	if !errors.Is(err, context.Canceled) || len(paths) != 1 || paths[0] != "/mfa/finish" {
		t.Fatalf("old proof could authorize a request after login cancellation: %v", err)
	}
}

func TestRequestMFAFactorChangesDuringFinish(t *testing.T) {
	for _, tc := range []struct {
		method, path, event, data string
		allowed                   bool
	}{
		{http.MethodDelete, "/users/@me/mfa/webauthn/credentials/key", "USER_UPDATE", `{"id":"10","authenticator_types":[1]}`, false},
		{http.MethodPost, "/users/@me/mfa/totp/disable", "AUTHENTICATOR_DELETE", `{"id":"other-key","type":1}`, false},
		{http.MethodPost, "/users/@me/mfa/totp/enable", "USER_UPDATE", `{"id":"10","verified":false}`, false},
		{http.MethodPost, "/users/@me/mfa/sms/enable", "USER_UPDATE", `{"id":"10","phone":null}`, false},
		{http.MethodPost, "/users/@me/mfa/sms/disable", "USER_UPDATE", `{"id":"10","phone":"new"}`, false},
		{http.MethodPost, "/auth/verify/view-backup-codes-challenge", "USER_UPDATE", `{"id":"10","email":"new@example.invalid"}`, false},
		{http.MethodPost, "/users/@me/mfa/codes-verification", "USER_UPDATE", `{"id":"10","mfa_enabled":false}`, false},
		{http.MethodPost, "/users/@me/mfa/totp/enable", "USER_UPDATE", `{"id":"11","verified":false}`, true},
		{http.MethodDelete, "/users/@me/mfa/webauthn/credentials/key", "USER_UPDATE", `{"id":"10","avatar":"new"}`, true},
	} {
		var s *Session
		var sent bool
		s = requestSession(t, func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
			if r.Path == "/mfa/finish" {
				s.onDispatch(gateway.Dispatch{Type: tc.event, Data: json.RawMessage(tc.data)})
				return nativeResponse(`{"token":"temporary"}`)
			}
			sent = r.Path == tc.path && r.Method == tc.method
			return nativeResponse(`{}`)
		})
		proof := &rest.MFAVerification{Ticket: "ticket", MFAType: "totp", Data: "123456"}
		_, _, err := s.Request(t.Context(), tc.method, tc.path, nil, nil, RequestOptions{MFA: proof})
		if sent != tc.allowed || (tc.allowed && err != nil) || (!tc.allowed && !errors.Is(err, context.Canceled)) {
			t.Errorf("%s during %s: sent=%t, err=%v", tc.event, tc.path, sent, err)
		}
	}
}

func TestAccountReplyKeepsReviewedContacts(t *testing.T) {
	for _, tc := range []struct {
		name, update, reply string
	}{
		{"old contact", `{"id":"10","email":"new@example.invalid","verified":false,"phone":null}`, `{"email":"old@example.invalid","phone":"old"}`},
		{"matching echo", `{"id":"10","email":"new@example.invalid","verified":false,"phone":null}`, `{"email":"new@example.invalid","phone":null}`},
		{"verification only", `{"id":"10","verified":false}`, `{"email":"old@example.invalid"}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var s *Session
			s = requestSession(t, func(context.Context, *httpx.Request) (*httpx.Response, error) {
				if err := s.st.Apply("USER_UPDATE", json.RawMessage(tc.update)); err != nil {
					t.Fatal(err)
				}
				return nativeResponse(`{"id":"10","username":"accepted","verified":true,` + tc.reply[1:])
			})
			defer s.Stop()
			raw, _, err := s.Request(t.Context(), http.MethodPatch, "/users/@me", nil, json.RawMessage(`{"username":"accepted"}`), RequestOptions{})
			if err != nil {
				t.Fatal(err)
			}
			var reply map[string]json.RawMessage
			if err := json.Unmarshal(raw, &reply); err != nil {
				t.Fatal(err)
			}
			me, ok := s.st.Me()
			if !ok || me.Username != "accepted" || me.Verified || me.Phone != nil || reply["verified"] != nil {
				t.Fatal("late account response restored old contact information or lost the username")
			}
			if tc.name == "matching echo" {
				if string(reply["email"]) != `"new@example.invalid"` || string(reply["phone"]) != "null" {
					t.Fatal("gateway confirmation suppressed the matching contact receipt")
				}
			} else if reply["email"] != nil || reply["phone"] != nil {
				t.Fatal("stale contact reached the renderer")
			}
			if tc.name != "verification only" && (me.Email == nil || *me.Email != "new@example.invalid") {
				t.Fatal("a stale receipt replaced the current address")
			}
		})
	}
}

func TestAccountBirthdayNotReturnedOrCached(t *testing.T) {
	s := requestSession(t, func(_ context.Context, _ *httpx.Request) (*httpx.Response, error) {
		return nativeResponse(`{"id":"10","username":"updated","date_of_birth":"2000-02-29"}`)
	})
	result, _, err := s.Request(t.Context(), http.MethodPatch, "/users/@me", nil, json.RawMessage(`{"date_of_birth":"2000-02-29"}`), RequestOptions{})
	if err != nil || bytes.Contains(result, []byte("date_of_birth")) || !bytes.Contains(result, []byte("updated")) {
		t.Fatalf("unexpected account response after a birthday update: %v", err)
	}
	me, ok := s.st.Me()
	if !ok || me.Username != "updated" || bytes.Contains(me.Raw, []byte("2000-02-29")) {
		t.Fatal("account state did not retain only the public update")
	}
}

func TestAccountDowntimeFromREST(t *testing.T) {
	raw := `{"id":"10","restricted_schedule":` + allDaySchedule + `}`
	s := requestSession(t, func(context.Context, *httpx.Request) (*httpx.Response, error) {
		return nativeResponse(raw)
	})
	defer s.Stop()
	d := s.ExtensionAccess()
	login := d.CurrentLogin()
	read := func() {
		t.Helper()
		if _, _, err := s.Request(t.Context(), http.MethodGet, "/users/@me", nil, nil, RequestOptions{}); err != nil {
			t.Fatal(err)
		}
	}
	read()
	if !d.CurrentLogin().AccountID.IsZero() || !d.Connected() {
		t.Fatal("REST update did not suspend delegation independently of the desktop")
	}
	raw = `{"id":"10","restricted_schedule":null}`
	read()
	if next := d.CurrentLogin(); next.AccountID != 10 || next == login {
		t.Fatal("REST update restored a pre-downtime authorization")
	}
}

func TestAccountCredentialRotationStaysNative(t *testing.T) {
	for _, tc := range []struct{ name, method, path, body string }{
		{"profile", http.MethodPatch, "/users/@me", `{"id":"10","username":"changed","discriminator":"0","token":"rotated-credential"}`},
		{"enable-totp", http.MethodPost, "/users/@me/mfa/totp/enable", `{"token":"rotated-credential","backup_codes":[{"code":"abcd1234"}]}`},
		{"disable-totp", http.MethodPost, "/users/@me/mfa/totp/disable", `{"token":"rotated-credential"}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := requestSession(t, func(_ context.Context, _ *httpx.Request) (*httpx.Response, error) { return nativeResponse(tc.body) })
			login := s.ExtensionAccess().CurrentLogin()
			result, _, err := s.Request(t.Context(), tc.method, tc.path, nil, json.RawMessage(`{}`), RequestOptions{})
			if err != nil || bytes.Contains(result, []byte("rotated-credential")) || bytes.Contains(result, []byte(`"token"`)) {
				t.Fatalf("credential leaked into the renderer response: %s (%v)", result, err)
			}
			book, err := s.readAccounts()
			if err != nil || s.token != "rotated-credential" || s.savedToken != s.token || book.Users[0].Token != s.token || book.Users[1].Token != "b-secret" || book.Selected != "10" {
				t.Fatalf("rotated credential did not remain scoped to its native account: %v", err)
			}
			if current := s.ExtensionAccess().CurrentLogin(); current.AccountID != login.AccountID || current == login {
				t.Fatal("the previous extension authorization survived credential replacement")
			}
			if tc.name == "enable-totp" && !bytes.Contains(result, []byte("backup_codes")) {
				t.Fatal("the authorized backup-code response was discarded with the credential")
			}
		})
	}
}

func TestAccountCredentialRejectsAnotherUsersToken(t *testing.T) {
	s := requestSession(t, func(_ context.Context, _ *httpx.Request) (*httpx.Response, error) {
		return nativeResponse(`{"id":"20","username":"second","token":"foreign-credential"}`)
	})
	result, _, err := s.Request(t.Context(), http.MethodPatch, "/users/@me", nil, json.RawMessage(`{}`), RequestOptions{})
	if !errors.Is(err, errAccountChanged) || len(result) != 0 || s.token != "a-secret" {
		t.Fatal("another account's returned credential was accepted")
	}
}

func TestAccountCredentialStorageFailureKeepsCurrentAuthorization(t *testing.T) {
	token := "first-rotated-credential"
	s := requestSession(t, func(_ context.Context, _ *httpx.Request) (*httpx.Response, error) {
		return nativeResponse(`{"id":"10","username":"first","token":"` + token + `"}`)
	})
	login := s.ExtensionAccess().CurrentLogin()
	restore := storage.MockKeychain(errors.New("test keychain is unavailable"))
	_, _, err := s.Request(t.Context(), http.MethodPatch, "/users/@me", nil, json.RawMessage(`{}`), RequestOptions{})
	if s.ExtensionAccess().CurrentLogin() == login {
		t.Fatal("keychain failure kept the old extension authorization live")
	}
	if err == nil || !strings.Contains(err.Error(), "account changed") || s.token != token || s.savedToken != "a-secret" {
		t.Fatalf("storage failure hid the applied account change or lost current authorization: %v", err)
	}
	restore()
	t.Cleanup(storage.MockKeychain(nil))
	if err := s.writeAccounts(twoLogins()); err != nil {
		t.Fatal(err)
	}
	token = "second-rotated-credential"
	if _, _, err := s.Request(t.Context(), http.MethodPatch, "/users/@me", nil, json.RawMessage(`{}`), RequestOptions{}); err != nil {
		t.Fatal(err)
	}
	book, err := s.readAccounts()
	if err != nil || book.Users[0].Token != token || s.savedToken != token {
		t.Fatalf("a later explicit update could not repair saved authorization: %v", err)
	}
}

func TestAccountRemovalRequiresCanonicalCurrentScope(t *testing.T) {
	for _, action := range []string{"disable", "delete"} {
		t.Run(action, func(t *testing.T) {
			var paths []string
			s := requestSession(t, func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
				paths = append(paths, r.Path)
				return nativeResponse(`null`)
			})
			if err := s.CompleteAccountRemoval("10", action); err == nil {
				t.Fatal("local login was cleared before Discord confirmed removal")
			}
			if _, _, err := s.Request(t.Context(), http.MethodPost, "/users/@me/"+action, nil, json.RawMessage(`{"password":"fixture-password"}`), RequestOptions{}); err != nil {
				t.Fatal(err)
			}
			if err := s.CompleteAccountRemoval("20", action); err == nil {
				t.Fatal("removal confirmation cleared another account")
			}
			if err := s.CompleteAccountRemoval("10", action); err != nil {
				t.Fatal(err)
			}
			book, err := s.readAccounts()
			if err != nil || s.LoggedIn() || book.Selected != "" || len(book.Users) != 1 || book.Users[0].ID != "20" || len(paths) != 1 {
				t.Fatalf("confirmed removal retained its login or sent another server mutation: %v", err)
			}
		})
	}
}

func TestAccountRemovalCannotClearReplacedLogin(t *testing.T) {
	s := requestSession(t, func(_ context.Context, _ *httpx.Request) (*httpx.Response, error) { return nativeResponse(`null`) })
	if _, _, err := s.Request(t.Context(), http.MethodPost, "/users/@me/delete", nil, nil, RequestOptions{}); err != nil {
		t.Fatal(err)
	}
	s.conn = gateway.New(gateway.Options{})
	if err := s.CompleteAccountRemoval("10", "delete"); err == nil || !s.LoggedIn() {
		t.Fatal("an earlier session's confirmation cleared a replaced login")
	}
}
