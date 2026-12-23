package session

import (
	"context"
	"encoding/json"
	"io"
	"strings"
	"testing"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
)

func creatorFixture(t *testing.T, do requestDoerFunc) (*Session, CreatorScope) {
	t.Helper()
	s := requestSession(t, do)
	if err := s.st.Apply("GUILD_CREATE", json.RawMessage(`{"id":"42","name":"Shop","owner_id":"10","features":["CREATOR_MONETIZABLE","ROLE_SUBSCRIPTIONS_ENABLED"],"roles":[{"id":"42","permissions":"8"}],"members":[{"user":{"id":"10"},"roles":[]}]}`)); err != nil {
		t.Fatal(err)
	}
	s.beginEmbeddedActivityReady(json.RawMessage(`{"session_id":"here"}`))
	return s, CreatorScope{Account: 10, Guild: 42, Session: "here"}
}

func TestCreatorApplicationScope(t *testing.T) {
	const apps = `[{"id":"62","type":4,"guild_id":"42","secret":"private","team":{"id":"72","name":"Studio","members":[{"email":"private"}]}}]`
	var paths []string
	s, actor := creatorFixture(t, func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		paths = append(paths, req.Path)
		switch req.Path {
		case "/guilds/42/applications?include_team=true&type=4":
			return nativeResponse(apps)
		case "/teams?include_payout_account_status=true":
			return nativeResponse(`[{"id":"72","name":"Studio","owner_user_id":"10","payout_account_status":4,"members":[{"role":"admin","user":{"id":"10","email":"private"}}]}]`)
		case "/applications":
			body, err := io.ReadAll(req.Body)
			if err != nil || string(body) != `{"team_id":"72","guild_id":"42","type":4,"name":"guildcr42"}` {
				t.Fatalf("unexpected app creation: %s (%v)", body, err)
			}
			return nativeResponse(`{"secret":"private"}`)
		case "/applications/62/transfer":
			return nativeResponse(`{"token":"private"}`)
		default:
			t.Fatalf("unexpected route %s", req.Path)
			return nil, nil
		}
	})
	options := RequestOptions{Creator: &actor}
	for _, path := range []string{"/guilds/42/applications", "/teams"} {
		raw, _, err := s.Request(t.Context(), "GET", path, nil, nil, options)
		if err != nil || strings.Contains(string(raw), "private") || !strings.Contains(string(raw), "Studio") {
			t.Fatalf("invalid projection for %s: %s, %v", path, raw, err)
		}
	}
	if _, _, err := s.Request(t.Context(), "POST", "/applications", nil, json.RawMessage(`{"guild_id":"41","type":4,"name":"guildcr41","team_id":"72"}`), options); err == nil {
		t.Fatal("created application for a different server")
	}
	for _, path := range []string{"/applications", "/applications/62/transfer"} {
		body := json.RawMessage(`{"team_id":"72"}`)
		if path == "/applications" {
			body = json.RawMessage(`{"name":"guildcr42","guild_id":"42","type":4,"team_id":"72","description":"ignored"}`)
		}
		raw, _, err := s.Request(t.Context(), "POST", path, nil, body, options)
		if err != nil || len(raw) != 0 {
			t.Fatalf("%s: %s, %v", path, raw, err)
		}
	}
	if _, _, err := s.Request(t.Context(), "POST", "/applications/63/transfer", nil, json.RawMessage(`{"team_id":"72"}`), options); err == nil {
		t.Fatal("transferred an application owned by a different server")
	}
	if len(paths) != 6 || paths[5] != "/guilds/42/applications?include_team=true&type=4" {
		t.Fatal(paths)
	}
	if err := s.st.Apply("GUILD_UPDATE", json.RawMessage(`{"id":"42","owner_id":"11"}`)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.Request(t.Context(), "GET", "/teams", nil, nil, options); err == nil || len(paths) != 6 {
		t.Fatal("former owner could access teams")
	}
	actor.Session = "old"
	if _, _, err := s.Request(t.Context(), "GET", "/guilds/42/applications", nil, nil, options); err == nil || len(paths) != 6 {
		t.Fatal("stale READY could read seller data")
	}
}

func TestCreatorProductFile(t *testing.T) {
	s, actor := creatorFixture(t, func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
		t.Fatalf("unexpected request to %s", req.Path)
		return nil, nil
	})
	scope, err := s.captureRequestScope()
	if err != nil {
		t.Fatal(err)
	}
	for _, size := range []int64{0, -1, 1<<30 + 1} {
		if _, err := s.StartProductFile(t.Context(), actor, "print.pdf", "application/pdf", size); err == nil {
			t.Fatalf("reserved slot for %d bytes", size)
		}
	}
	start := func() (string, <-chan string) {
		result := make(chan string, 1)
		id, err := s.streamProductFile(s.embeddedActivities.ctx, scope, actor, rest.Upload{UploadFilename: "key/art"}, 4,
			func(_ context.Context, _ string, r io.Reader, _ int64) error {
				body, err := io.ReadAll(r)
				result <- string(body)
				return err
			})
		if err != nil {
			t.Fatal(err)
		}
		return id, result
	}
	id, contents := start()
	if key, err := s.WriteProductFile(t.Context(), id, 0, "YWI="); err != nil || key != "" {
		t.Fatalf("unexpected first chunk result: %q, %v", key, err)
	}
	if key, err := s.WriteProductFile(t.Context(), id, 2, "Y2Q="); err != nil || key != "key/art" || <-contents != "abcd" {
		t.Fatalf("wrong upload receipt: %q, %v", key, err)
	}
	for _, input := range []struct {
		offset int64
		data   string
	}{{2, "YWI="}, {0, "YWI"}, {0, "YWJjZGU="}} {
		id, contents = start()
		if _, err := s.WriteProductFile(t.Context(), id, input.offset, input.data); err == nil || <-contents != "" {
			t.Fatal("invalid chunk made it to the upload")
		}
	}
	id, contents = start()
	s.beginEmbeddedActivityReady(json.RawMessage(`{"session_id":"replacement"}`))
	if _, err := s.WriteProductFile(t.Context(), id, 0, "YWJjZA=="); err == nil || <-contents != "" {
		t.Fatal("replaced READY still accepted a product file")
	}
}
