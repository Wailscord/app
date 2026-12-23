package app

import (
	"encoding/json"
	"errors"
	"testing"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/session"
)

func TestResponseMFACaptcha(t *testing.T) {
	result, err := response(nil, &session.MFAError{Err: &httpx.APIError{
		Status: 400, CaptchaKey: []string{"captcha-required"}, CaptchaService: "turnstile", CaptchaSitekey: "site",
		CaptchaSessionID: "challenge-session", Body: []byte(`{"token":"private","ticket":"private"}`),
	}})
	var fields map[string]any
	if err != nil || result.Status != 400 || !result.MFAError || json.Unmarshal(result.Body, &fields) != nil ||
		fields["captcha_session_id"] != "challenge-session" || fields["captcha_sitekey"] != "site" ||
		fields["captcha_service"] != "turnstile" || fields["token"] != nil || fields["ticket"] != nil {
		t.Fatal("step-up challenge lost its provider or exposed a credential")
	}
}

func TestResponseMFAStage(t *testing.T) {
	apiError := &httpx.APIError{Status: 400, Code: 60008, Body: []byte(`{"code":60008,"message":"Invalid code"}`)}
	for _, tc := range []struct {
		name   string
		err    error
		status int
		mfa    bool
	}{
		{"finish-rejected", &session.MFAError{Err: apiError}, 400, true},
		{"finish-network-error", &session.MFAError{Err: errors.New("offline")}, 0, true},
		{"original-rejected", apiError, 400, false},
		{"original-network-error", errors.New("offline"), 0, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			result, err := response(nil, tc.err)
			if err != nil || result.Status != tc.status || result.MFAError != tc.mfa || !json.Valid(result.Body) {
				t.Fatalf("frontend could not distinguish a proof failure from an original-action error: %+v (%v)", result, err)
			}
		})
	}
}
