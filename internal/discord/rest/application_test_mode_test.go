package rest

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"testing"

	"github.com/Wailscord/app/internal/discord/httpx"
)

func TestApplicationTestModeStatusAuthority(t *testing.T) {
	for _, status := range []int{0, 199, 200, 204, 299, 300, 301, 401, 403, 429, 500} {
		t.Run(strconv.Itoa(status), func(t *testing.T) {
			client := New(activityDoer(func(_ context.Context, request *httpx.Request) (*httpx.Response, error) {
				if request.Method != http.MethodGet || request.Path != "/activities/42/test-mode" || request.NoAuth || request.Header.Get("Authorization") != "account-session" || request.Body != nil {
					t.Fatal("developer access check lost its fixed authenticated read-only route")
				}
				return &httpx.Response{Status: status, Body: []byte(`{"access":true}`)}, nil
			})).WithHeader("Authorization", "account-session")
			allowed, err := client.ApplicationTestMode(t.Context(), 42)
			want := status >= 200 && status < 300
			if err != nil || allowed != want {
				t.Fatalf("ApplicationTestMode status %d = %v, %v; want %v, nil", status, allowed, err, want)
			}
		})
	}
}

func TestApplicationTestModeTransportFailureDeniesAccess(t *testing.T) {
	failure := errors.New("transport unavailable")
	client := New(activityDoer(func(_ context.Context, _ *httpx.Request) (*httpx.Response, error) {
		return nil, failure
	}))
	allowed, err := client.ApplicationTestMode(t.Context(), 42)
	if allowed || !errors.Is(err, failure) {
		t.Fatalf("ApplicationTestMode = %v, %v; want false, transport failure", allowed, err)
	}
}
