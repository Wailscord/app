package session

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
)

type answers struct {
	fakeDoer
	replies map[string]httpx.Response
}

func (a *answers) Do(ctx context.Context, r *httpx.Request) (*httpx.Response, error) {
	response, err := a.fakeDoer.Do(ctx, r)
	if reply, ok := a.replies[r.Path]; ok {
		if reply.Status < 400 {
			return &reply, nil
		}
		failure := &httpx.APIError{Status: reply.Status, Body: reply.Body}
		return nil, errors.Join(failure, json.Unmarshal(reply.Body, failure))
	}
	return response, err
}

func registrationSession(t *testing.T, replies map[string]httpx.Response) (*Session, *answers) {
	t.Helper()
	a := &answers{replies: replies}
	s := testSession(t, &a.fakeDoer)
	s.rest = rest.New(a)
	if err := s.id.SetFingerprint("print"); err != nil {
		t.Fatal(err)
	}
	return s, a
}

func (a *answers) last(t *testing.T) map[string]any {
	t.Helper()
	var body map[string]any
	if err := json.Unmarshal(a.reqs[len(a.reqs)-1].body, &body); err != nil {
		t.Fatal(err)
	}
	return body
}

func TestRegisterSendsTheDesktopForm(t *testing.T) {
	s, a := registrationSession(t, map[string]httpx.Response{"/auth/register": {Status: 201, Body: []byte(`{"token":"new"}`)}})
	result, err := s.Register(t.Context(), Registration{
		Email: "a@example.invalid", GlobalName: "Ada", Username: "ada", Password: "secret", Birthday: "2000-02-03", Consent: true,
	}, nil)
	if err != nil || result.Token != "new" {
		t.Fatalf("got %+v, %v", result, err)
	}
	body := a.last(t)
	if body["fingerprint"] != "print" || body["global_name"] != "Ada" || body["date_of_birth"] != "2000-02-03" || body["consent"] != true {
		t.Fatalf("body %v", body)
	}
	if _, sent := body["promotional_email_opt_in"]; sent {
		t.Fatal("sent an email choice the form did not show")
	}
}

func TestLoginLinkExchangesItsTicket(t *testing.T) {
	s, a := registrationSession(t, map[string]httpx.Response{"/auth/one-time-login": {Status: 200, Body: []byte(`{"token":"new"}`)}})
	result, err := s.LoginWithTicket(t.Context(), "once", nil)
	if err != nil || result.Token != "new" {
		t.Fatalf("got %+v, %v", result, err)
	}
	if body := a.last(t); len(body) != 1 || body["ticket"] != "once" {
		t.Fatalf("body %v", body)
	}
	s, _ = registrationSession(t, map[string]httpx.Response{"/auth/one-time-login": {Status: 400, Body: []byte(`{"code":0,"message":"expired"}`)}})
	if result, err := s.LoginWithTicket(t.Context(), "once", nil); err != nil || result.Token != "" || result.Message == "" {
		t.Fatalf("an expired link gave %+v, %v", result, err)
	}
}

func TestLoginNamesTheScreenDiscordAsksFor(t *testing.T) {
	for _, test := range []struct{ body, want string }{
		{`{"code":20011,"message":"x"}`, LoginDeletion},
		{`{"code":20013,"message":"x"}`, LoginDisabled},
		{`{"code":70007,"message":"x"}`, LoginPhone},
		{`{"code":0,"suspended_user_token":"t"}`, LoginSuspended},
		{`{"code":50035,"message":"x"}`, ""},
	} {
		s, _ := registrationSession(t, map[string]httpx.Response{"/auth/login": {Status: 400, Body: []byte(test.body)}})
		result, err := s.Login(t.Context(), "a", "b", false, nil)
		if err != nil || result.Status != test.want {
			t.Errorf("%s: got %q, %v", test.body, result.Status, err)
		}
	}
}

func TestSuspendedRequestCarriesTheRefusedLoginToken(t *testing.T) {
	s, a := registrationSession(t, map[string]httpx.Response{
		"/auth/login":                            {Status: 403, Body: []byte(`{"suspended_user_token":"refused"}`)},
		"/safety-hub/suspended/request-review/7": {Status: 400, Body: []byte(`{"code":522001}`)},
	})
	login, err := s.Login(t.Context(), "a", "b", false, nil)
	if err != nil || login.Suspended != "refused" {
		t.Fatalf("got %+v, %v", login, err)
	}
	reply, err := s.Suspended(t.Context(), login.Suspended, SuspendedRequest{Action: "review", ViolationID: 7, Signal: 3, Input: "why"})
	if err != nil || reply.Status != 400 || string(reply.Body) != `{"code":522001}` {
		t.Fatalf("got %d %s, %v", reply.Status, reply.Body, err)
	}
	if body := a.last(t); body["token"] != "refused" || body["signal"] != 3.0 || body["user_input"] != "why" {
		t.Fatalf("body %v", body)
	}
	if _, err := s.Suspended(t.Context(), "refused", SuspendedRequest{Action: "other"}); err == nil {
		t.Fatal("sent an unknown request")
	}
}

func TestResetPasswordWithoutATokenAsksForALogin(t *testing.T) {
	s, a := registrationSession(t, map[string]httpx.Response{"/auth/reset": {Status: 200, Body: []byte(`{}`)}})
	result, err := s.ResetPassword(t.Context(), PasswordReset{Token: "proof", Password: "secret", Ticket: "ticket", Method: "totp", Code: "123456"}, "", nil)
	if err != nil || result.Status != LoginRequired || result.Token != "" {
		t.Fatalf("got %+v, %v", result, err)
	}
	if body := a.last(t); body["ticket"] != "ticket" || body["method"] != "totp" || body["code"] != "123456" || body["token"] != "proof" {
		t.Fatalf("body %v", body)
	}
}
