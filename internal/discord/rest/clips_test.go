package rest

import (
	"context"
	"net/http"
	"testing"

	"github.com/Wailscord/app/internal/discord/httpx"
)

func TestBoardClipPrivateSlot(t *testing.T) {
	client := New(activityDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		if req.Path != "/users/@me/widgets" {
			t.Fatal("generic access reached the private slot")
		}
		return &httpx.Response{Status: 200, Body: []byte(`{}`)}, nil
	}))
	for _, route := range []string{
		"/users/@me/widgets/clips/upload", "/users/%40me/widgets//clips/upload/?id=1", "/users/@me/widgets%2fclips/%75pload",
		"/users/@me/widgets/clips/../clips/upload#slot", "/users/@me/widgets/%63lips/upload",
	} {
		if _, err := client.Do(t.Context(), http.MethodPost, route, nil, nil); err == nil {
			t.Errorf("generic request accepted private slot %q", route)
		}
	}
	if _, err := client.Do(t.Context(), http.MethodPut, "/users/@me/widgets", nil, nil); err != nil {
		t.Fatal("the separate Board save was blocked")
	}
}
