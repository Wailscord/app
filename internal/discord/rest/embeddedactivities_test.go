package rest

import (
	"context"
	"errors"
	"io"
	"mime"
	"mime/multipart"
	"strconv"
	"strings"
	"testing"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/httpx"
)

type activityDoer func(context.Context, *httpx.Request) (*httpx.Response, error)

func (f activityDoer) Do(ctx context.Context, request *httpx.Request) (*httpx.Response, error) {
	return f(ctx, request)
}

func TestDelegatedActivityCredentialIsolation(t *testing.T) {
	traces := 0
	b := &bus.Bus{}
	unsubscribe := b.Subscribe(TraceTopic, func(bus.Event) { traces++ })
	defer unsubscribe()
	client := New(activityDoer(func(_ context.Context, request *httpx.Request) (*httpx.Response, error) {
		if request.Path == "/oauth2/@me" {
			if request.Header.Get("Authorization") != "Bearer "+"delegated-test-value" {
				t.Fatal("delegated credential was not isolated to its authorization request")
			}
			return nil, errors.New("upstream failure containing delegated-test-value")
		}
		if request.Header.Get("Authorization") != "account-test-value" {
			t.Fatal("delegated credential replaced the account credential")
		}
		return &httpx.Response{Status: 200, Body: []byte(`{}`)}, nil
	})).WithHeader("Authorization", "account-test-value")
	client.SetBus(b)
	if _, err := client.EmbeddedActivityAuthorization(t.Context(), "delegated-test-value"); err == nil {
		t.Fatal("delegated request returned success after an upstream failure")
	}
	if traces != 0 {
		t.Fatal("delegated credential error was published to request tracing")
	}
	if _, err := client.Do(t.Context(), "GET", "/users/@me", nil, nil); err != nil {
		t.Fatal(err)
	}
	if traces != 1 {
		t.Fatalf("ordinary request traces = %d; want 1", traces)
	}
}

func TestMainActivityTicketIsStatelessAndUnobserved(t *testing.T) {
	b := &bus.Bus{}
	unsubscribe := b.Subscribe(TraceTopic, func(bus.Event) { t.Error("a ticket request entered the trace bus") })
	expected := `{"use_stateless_ticket":true,"surface":0}`
	defer unsubscribe()
	fail := false
	client := New(activityDoer(func(_ context.Context, request *httpx.Request) (*httpx.Response, error) {
		raw, err := io.ReadAll(request.Body)
		if err != nil || request.Path != "/applications/42/proxy-tickets" || request.Method != "POST" ||
			string(raw) != expected {
			t.Fatalf("unexpected MAIN request: %s %s %s (%v)", request.Method, request.Path, raw, err)
		}
		if fail {
			return &httpx.Response{Status: 403, Body: []byte(`{"message":"secret"}`)}, nil
		}
		return &httpx.Response{Status: 200, Body: []byte(`{"ticket":"secret"}`)}, nil
	}))
	client.SetBus(b)
	if ticket, err := client.MainActivityTicket(t.Context(), 42, 0); err != nil || ticket != "secret" {
		t.Fatalf("no activity ticket: %v", err)
	}
	expected = `{"use_stateless_ticket":true,"channel_id":"123"}`
	if ticket, err := client.MainActivityTicket(t.Context(), 42, 123); err != nil || ticket != "secret" {
		t.Fatalf("no channel ticket: %v", err)
	}
	for _, surface := range []int{-1, 3, 5} {
		if _, err := client.ChannelFrameTicket(t.Context(), 42, 123, surface); err == nil {
			t.Fatalf("accepted unrelated surface %d", surface)
		}
	}
	for _, surface := range []int{0, 1, 2} {
		expected = `{"use_stateless_ticket":true,"channel_id":"123","surface":` + strconv.Itoa(surface) + `}`
		fail = false
		if ticket, err := client.ChannelFrameTicket(t.Context(), 42, 123, surface); err != nil || ticket != "secret" {
			t.Fatalf("no channel frame ticket: %v", err)
		}
		if _, err := client.ChannelFrameTicket(t.Context(), 42, 0, surface); err == nil {
			t.Fatal("an app channel ticket fell back to MAIN")
		}
		fail = true
		if _, err := client.ChannelFrameTicket(t.Context(), 42, 123, surface); err == nil || strings.Contains(err.Error(), "secret") {
			t.Fatalf("app ticket failure leaked response: %v", err)
		}
	}
	expected = `{"use_stateless_ticket":true,"channel_id":"123"}`
	if _, err := client.MainActivityTicket(t.Context(), 42, 123); err == nil || strings.Contains(err.Error(), "secret") {
		t.Fatalf("ticket failure leaked response: %v", err)
	}
}

func TestEmbeddedActivityImageMultipart(t *testing.T) {
	file := MultipartFile{Filename: "canvas.png", ContentType: "image/png", Data: []byte("selected-image")}
	client := New(activityDoer(func(_ context.Context, request *httpx.Request) (*httpx.Response, error) {
		if request.Method != "POST" || !strings.HasPrefix(request.Path, "/applications/1070087967294631976/attachment") || !strings.Contains(request.Path, "channel_id=101") {
			t.Fatalf("activity image request = %s %s", request.Method, request.Path)
		}
		mediaType, params, err := mime.ParseMediaType(request.ContentType)
		if err != nil || mediaType != "multipart/form-data" {
			t.Fatalf("activity image content type = %s; error = %v", request.ContentType, err)
		}
		reader := multipart.NewReader(request.Body, params["boundary"])
		part, err := reader.NextPart()
		if err != nil {
			t.Fatal(err)
		}
		data, err := io.ReadAll(part)
		if err != nil || part.FormName() != "file" || part.FileName() != "canvas.png" || string(data) != "selected-image" {
			t.Fatalf("activity image part = %s %s %q; error = %v", part.FormName(), part.FileName(), data, err)
		}
		if _, err := reader.NextPart(); !errors.Is(err, io.EOF) {
			t.Fatalf("extra activity image part error = %v; want EOF", err)
		}
		return &httpx.Response{Status: 200, Body: []byte(`{"attachment":{"url":"https://cdn.discordapp.com/attachments/101/image.png"}}`)}, nil
	}))
	if _, err := client.UploadEmbeddedActivityImage(t.Context(), 1070087967294631976, 101, file); err != nil {
		t.Fatal(err)
	}
}
