package session

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
)

func TestLogoutDevicesMFARejectsAuthSessionRotation(t *testing.T) {
	var s *Session
	var paths []string
	s = requestSession(t, func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
		paths = append(paths, r.Path)
		if err := s.st.Apply("AUTH_SESSION_CHANGE", json.RawMessage(`{"auth_session_id_hash":"previously-other-device"}`)); err != nil {
			t.Fatal(err)
		}
		return nativeResponse(`{"token":"valid-old-session-authorization"}`)
	})
	err := s.LogoutDevices(t.Context(), "current-device", []string{"previously-other-device"}, &rest.MFAVerification{
		Ticket: "server-ticket", MFAType: "totp", Data: "123456",
	}, nil)
	if !errors.Is(err, context.Canceled) || len(paths) != 1 || paths[0] != "/mfa/finish" {
		t.Fatalf("MFA's network round trip allowed the new current device to be signed out: %v", err)
	}
}
