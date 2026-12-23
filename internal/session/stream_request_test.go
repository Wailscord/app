package session

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/discord/voice"
)

func streamRequestSession(t *testing.T) (*Session, state.StreamRequest) {
	t.Helper()
	s := statusSession(t.Context())
	s.userID, s.token = "10", "original-login"
	s.ready.Store(true)
	apply := func(event, data string) {
		t.Helper()
		if err := s.st.Apply(event, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	apply("READY", `{"session_id":"here","user":{"id":"10"},"users":[{"id":"11"},{"id":"12"}],
		"private_channels":[{"id":"201","type":3,"recipient_ids":["11","12"]}]}`)
	apply("CALL_CREATE", `{"channel_id":"201","message_id":"21","region":"eu","voice_states":[
		{"channel_id":"201","user_id":"10","session_id":"here"},
		{"channel_id":"201","user_id":"11","session_id":"peer"},
		{"channel_id":"201","user_id":"12","session_id":"other"}]}`)
	apply("PRESENCE_UPDATE", gameHost)
	apply("PRESENCE_UPDATE", strings.Replace(gameHost, `"11"`, `"12"`, 1))
	ctx, cancel := context.WithCancel(s.runCtx)
	t.Cleanup(cancel)
	s.call = &voiceCall{account: 10, id: "call", channel: 201, message: 21, session: "here", st: s.st,
		joined: true, ctx: ctx, cancel: cancel, link: new(voiceQueue)}
	return s, state.StreamRequest{ChannelID: 201, UserID: 11, VoiceSessionID: "peer", ApplicationID: 42, ActivitySessionID: "remote", PartyID: "party"}
}

func TestAskToStreamGuards(t *testing.T) {
	s, req := streamRequestSession(t)
	s.rest = rest.New(settingsDoer(func(context.Context, *httpx.Request) (*httpx.Response, error) {
		t.Fatal("posted an unauthorized stream request")
		return nil, nil
	}))
	valid := func() error { return nil }
	deny := func() {
		t.Helper()
		if raw, err := s.AskToStream(t.Context(), 10, "here", "call", req, valid); err == nil || raw != nil {
			t.Fatal("accepted stale request")
		}
	}
	v := s.call
	v.id = "another"
	deny()
	v.id = "call"
	v.joined = false
	deny()
	v.joined = true
	v.stageID = 42
	deny()
	v.stageID = 0
	v.link = &voice.Link{}
	deny()
	v.link = new(voiceQueue)
	v.session = "another"
	deny()
	v.session = "here"
	s.userID = "20"
	deny()
	s.userID = "10"
	v.channel = 202
	deny()
	v.channel = 201
	req.VoiceSessionID = "previous"
	deny()
	req.VoiceSessionID = "peer"
	valid = func() error { return errors.New("document revoked") }
	deny()
}

func TestAskToStreamSingleFlightAndCooldown(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s, req := streamRequestSession(t)
		started, release := make(chan struct{}), make(chan struct{})
		posts := 0
		s.rest = rest.New(settingsDoer(func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
			posts++
			if r.Path != "/channels/201/messages" || r.Header.Get("Authorization") != "original-login" {
				t.Error("post escaped the current voice chat or login")
			}
			if posts == 1 {
				close(started)
				<-release
			}
			return nativeResponse(`{"id":"123","channel_id":"201","activity":{"session_id":"private"}}`)
		}))
		send := func(r state.StreamRequest) error {
			raw, err := s.AskToStream(t.Context(), 10, "here", s.call.id, r, func() error { return nil })
			if err == nil && string(raw) != `{"id":"123"}` {
				t.Errorf("unexpected receipt %s", raw)
			}
			return err
		}
		done := make(chan error, 1)
		go func() { done <- send(req) }()
		select {
		case err := <-done:
			t.Fatalf("did not post: %v", err)
		case <-started:
		}
		if send(req) == nil {
			t.Fatal("duplicate in flight")
		}
		other := req
		other.UserID, other.VoiceSessionID = 12, "other"
		if err := send(other); err != nil {
			t.Fatalf("independent peer denied: %v", err)
		}
		close(release)
		if err := <-done; err != nil {
			t.Fatal(err)
		}
		s.call.id = "rejoined"
		time.Sleep(29 * time.Second)
		if send(req) == nil || posts != 2 {
			t.Fatal("rejoining bypassed the cooldown")
		}
		time.Sleep(time.Second)
		if err := send(req); err != nil || posts != 3 {
			t.Fatalf("cooldown did not expire: posts=%d err=%v", posts, err)
		}
	})
}

func TestAskToStreamFailureAndCancellation(t *testing.T) {
	for _, reason := range []string{"rejection", "leave", "authorization", "caller"} {
		t.Run(reason, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				s, req := streamRequestSession(t)
				ctx, cancel := context.WithCancel(t.Context())
				defer cancel()
				posts := 0
				s.rest = rest.New(settingsDoer(func(request context.Context, _ *httpx.Request) (*httpx.Response, error) {
					posts++
					if posts > 1 {
						return nativeResponse(`{}`)
					}
					switch reason {
					case "rejection":
						return nil, &httpx.APIError{Status: 503, Message: "private activity"}
					case "leave":
						s.call.cancel()
					case "authorization":
						s.mu.Lock()
						s.retireAuthorizationsLocked()
						s.mu.Unlock()
					case "caller":
						cancel()
					}
					synctest.Wait()
					if !errors.Is(request.Err(), context.Canceled) {
						t.Fatal("in-flight post not canceled")
					}
					return nil, request.Err()
				}))
				valid := func() error { return nil }
				if raw, err := s.AskToStream(ctx, 10, "here", "call", req, valid); err == nil || raw != nil || posts != 1 {
					t.Fatalf("failed send: posts=%d err=%v", posts, err)
				}
				if reason != "leave" {
					if _, err := s.AskToStream(t.Context(), 10, "here", "call", req, valid); err != nil || posts != 2 {
						t.Fatalf("failed send blocked a new request: posts=%d err=%v", posts, err)
					}
				}
			})
		})
	}
}
