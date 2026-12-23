package session

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/games"
	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/sdk/settingsproto"
)

const privateBoard = `{"application":{"id":"1070087967294631976","name":"Whiteboard"},"branch_id":"1070087967294631976","flags":2,"sku":{"id":"21"},"entitlements":[{"type":1,"application_id":"1070087967294631976","sku_id":"21"}]}`

func TestLibraryPresenceSends(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s, lease := activityTestSession(t)
		publishTestActivity(t, s, lease, "Drawing")
		if err := s.UpdateSettings(t.Context(), settingsproto.TypePreloadedUserSettings, json.RawMessage(`{"status":{"customStatus":{"text":"busy"}}}`)); err != nil {
			t.Fatal(err)
		}
		ctx, cancel := context.WithCancel(s.runCtx)
		defer cancel()
		sent := make(chan gateway.Presence, 5)
		s.watchPresence(ctx, nil, func() time.Duration { return 0 }, func(_ context.Context, p gateway.Presence) error {
			sent <- p
			return nil
		})
		check := func(visible bool) {
			t.Helper()
			synctest.Wait()
			select {
			case p := <-sent:
				acts := string(p.Activities)
				if !strings.Contains(acts, `"state":"busy"`) || strings.Contains(acts, `"details":"Drawing"`) != visible {
					t.Fatalf("sent activities %s, want custom status and drawing visible = %t", acts, visible)
				}
			default:
				t.Fatalf("no presence sent for drawing visible = %t", visible)
			}
		}
		s.bus.Publish(TopicDispatchPrefix+"READY", nil)
		check(true)
		s.rest = rest.New(requestDoerFunc(func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
			if r.Method == http.MethodGet {
				return nativeResponse("[" + privateBoard + "]")
			}
			return nativeResponse(strings.Replace(privateBoard, `"flags":2`, `"flags":0`, 1))
		}))
		if _, _, err := s.Request(ctx, http.MethodGet, rest.Endpoints.Library(), nil, nil, RequestOptions{}); err != nil {
			t.Fatal(err)
		}
		check(false)
		id := whiteboardApplicationID.String()
		if _, _, err := s.Request(ctx, http.MethodPatch, rest.Endpoints.LibraryApplicationBranch(id, id), nil, json.RawMessage(`{"flags":0}`), RequestOptions{}); err != nil {
			t.Fatal(err)
		}
		check(true)
		end := time.Now().Add(time.Minute).Format(time.RFC3339)
		row := strings.Replace(privateBoard, `"type":1`, `"type":1,"ends_at":"`+end+`"`, 1)
		s.onDispatch(gateway.Dispatch{Type: "LIBRARY_APPLICATION_UPDATE", Data: json.RawMessage(row)})
		check(false)
		time.Sleep(time.Minute)
		check(true)
		cancel()
		s.onDispatch(gateway.Dispatch{Type: "LIBRARY_APPLICATION_UPDATE", Data: json.RawMessage(privateBoard)})
		synctest.Wait()
		if len(sent) != 0 {
			t.Fatal("presence sent after shutdown")
		}
	})
}

func TestLibraryLaunchRecomputesAndRestoresPrivateBranch(t *testing.T) {
	file := storage.NewFile(t.TempDir() + "/session.json")
	synctest.Test(t, func(t *testing.T) {
		s, lease := activityTestSession(t)
		s.file = file
		publishTestActivity(t, s, lease, "Drawing")
		const beta = `{"application":{"id":"1070087967294631976","name":"Whiteboard"},"branch_id":"22","flags":0,"sku":{"id":"21"},"entitlements":[{"type":1,"application_id":"1070087967294631976","sku_id":"21","branches":["22"]}]}`
		catalog := json.RawMessage("[" + beta + "," + privateBoard + "]")
		s.st.BeginLibraryFetch()(catalog, nil)
		ctx, cancel := context.WithCancel(s.runCtx)
		defer cancel()
		sent := make(chan gateway.Presence, 3)
		s.watchPresence(ctx, nil, func() time.Duration { return 0 }, func(_ context.Context, p gateway.Presence) error {
			sent <- p
			return nil
		})
		s.bus.Publish(TopicDispatchPrefix+"READY", nil)
		synctest.Wait()
		if len(sent) != 1 || !strings.Contains(string((<-sent).Activities), "Drawing") {
			t.Fatal("expected the public beta before launch")
		}
		rejected := errors.New("OS rejected")
		launch := s.LibraryLaunch(10, whiteboardApplicationID, 21, func() error { return rejected })
		if !errors.Is(launch(), rejected) {
			t.Fatal("lost OS error")
		}
		synctest.Wait()
		if private, _ := s.st.PlayingStatusPrivate(whiteboardApplicationID, ""); private || len(sent) != 0 || len(s.syncSessionFile()) != 0 {
			t.Fatal("failed launch changed the active branch")
		}
		launch = s.LibraryLaunch(10, whiteboardApplicationID, 21, func() error { return nil })
		if err := launch(); err != nil {
			t.Fatal(err)
		}
		synctest.Wait()
		if len(sent) != 1 || string((<-sent).Activities) != "[]" {
			t.Fatal("launch did not withdraw public activity")
		}
		cancel()
		for _, user := range []string{"11", "10"} {
			fresh := statusSession(t.Context())
			fresh.file, fresh.userID = file, user
			if err := fresh.st.Apply("READY", json.RawMessage(`{"user":{"id":"`+user+`"}}`)); err != nil {
				t.Fatal(err)
			}
			me, _ := fresh.st.Me()
			fresh.st.RestoreLibraryBranches(me.ID, fresh.syncSessionFile())
			fresh.st.BeginLibraryFetch()(catalog, nil)
			if private, _ := fresh.st.PlayingStatusPrivate(whiteboardApplicationID, ""); private != (user == "10") {
				t.Fatalf("restored wrong branch for account %s: private = %t", user, private)
			}
		}
	})
}

func TestLibraryManualNameDoesNotOverrideVerifiedID(t *testing.T) {
	s, lease := activityTestSession(t)
	publishTestActivity(t, s, lease, "Drawing")
	game := games.Playing{Name: " WHITEboard ", Started: 123}
	check := func(manual, embedded bool) {
		t.Helper()
		p, _ := s.localPresence(game)
		acts := string(p.Activities)
		if strings.Contains(acts, `"start":123`) != manual || strings.Contains(acts, `"details":"Drawing"`) != embedded {
			t.Fatalf("activities = %s, want manual = %t, embedded = %t", acts, manual, embedded)
		}
	}
	s.onDispatch(gateway.Dispatch{Type: "LIBRARY_APPLICATION_UPDATE", Data: json.RawMessage(strings.ReplaceAll(privateBoard, whiteboardApplicationID.String(), "42"))})
	check(false, true)
	s.onDispatch(gateway.Dispatch{Type: "LIBRARY_APPLICATION_UPDATE", Data: json.RawMessage(privateBoard)})
	check(true, false)
}

func TestLibraryStartupAndFailedRequests(t *testing.T) {
	s := statusSession(t.Context())
	s.st, s.userID = state.NewForAccount("10"), "10"
	if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"10"}}`)); err != nil {
		t.Fatal(err)
	}
	if err := s.UpdateSettings(t.Context(), settingsproto.TypePreloadedUserSettings, json.RawMessage(`{"status":{"showCurrentGame":true}}`)); err != nil {
		t.Fatal(err)
	}
	check := func(visible bool) {
		t.Helper()
		p, _ := s.localPresence(games.Playing{Name: "Whiteboard"})
		if strings.Contains(string(p.Activities), "Whiteboard") != visible {
			t.Fatalf("startup activities %s, want visible = %t", p.Activities, visible)
		}
	}
	check(false)
	s.rest = rest.New(requestDoerFunc(func(_ context.Context, r *httpx.Request) (*httpx.Response, error) {
		return nil, &httpx.APIError{Status: http.StatusForbidden, Body: []byte(`{"message":"Denied"}`)}
	}))
	if _, _, err := s.Request(t.Context(), http.MethodGet, rest.Endpoints.Library(), nil, nil, RequestOptions{}); err == nil {
		t.Fatal("expected failed startup fetch")
	}
	check(true)
	s.onDispatch(gateway.Dispatch{Type: "LIBRARY_APPLICATION_UPDATE", Data: json.RawMessage(privateBoard)})
	id := whiteboardApplicationID.String()
	if _, _, err := s.Request(t.Context(), http.MethodPatch, rest.Endpoints.LibraryApplicationBranch(id, id), nil, json.RawMessage(`{"flags":0}`), RequestOptions{}); err == nil {
		t.Fatal("expected failed unhide")
	}
	check(false)
}

func TestRegionalLibraryPresenceAndLaunchers(t *testing.T) {
	s := statusSession(t.Context())
	s.st, s.userID = state.NewForAccount("10"), "10"
	if err := s.st.Apply("READY", json.RawMessage(`{"user":{"id":"10"},"country_code":"NL"}`)); err != nil {
		t.Fatal(err)
	}
	s.rest = rest.New(requestDoerFunc(func(_ context.Context, _ *httpx.Request) (*httpx.Response, error) {
		return nativeResponse("[" + privateBoard + "]")
	}))
	fetch := func(query url.Values) {
		t.Helper()
		if _, _, err := s.Request(t.Context(), http.MethodGet, rest.Endpoints.Library(), query, nil, RequestOptions{}); err != nil {
			t.Fatal(err)
		}
	}
	for _, query := range []url.Values{
		{"limit": {"1"}}, {"country_code": {"NL"}, "after": {"1"}}, {"country_code": {"NL", "NL"}},
		{"country_code": {""}}, {"country_code": {"DE"}},
	} {
		fetch(query)
		if held, _ := s.st.PlayingStatusPrivate(42, ""); !held || len(s.st.LibraryGames()) != 0 {
			t.Fatalf("non-catalog query released startup privacy: %v", query)
		}
	}
	fetch(url.Values{"country_code": {"NL"}})
	if held, _ := s.st.PlayingStatusPrivate(42, ""); held {
		t.Fatal("the renderer's regional fetch left unrelated game presence on hold")
	}
	if private, _ := s.st.PlayingStatusPrivate(whiteboardApplicationID, ""); !private {
		t.Fatal("private game activity was exposed")
	}
	if games := s.st.LibraryGames(); len(games) != 1 || !games[whiteboardApplicationID] {
		t.Fatalf("owned games = %v", games)
	}
}

func TestGameCommandRejectsRotatedAuthorization(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s := channelTestSession(t)
		connectVoiceGateway(t, s)
		begin := func() *GameCommand {
			t.Helper()
			command, err := s.BeginGameCommand(10, "here")
			if err != nil {
				t.Fatal(err)
			}
			return command
		}
		if _, err := s.BeginGameCommand(11, "here"); !errors.Is(err, ErrNotLoggedIn) {
			t.Fatalf("another account could start a command: %v", err)
		}
		command := begin()
		s.onDispatch(gateway.Dispatch{Type: "AUTH_SESSION_CHANGE", Data: json.RawMessage(`{}`)})
		calls := 0
		action := func() error { calls++; return nil }
		if command.Current() || !errors.Is(command.Commit(t.Context(), action), ErrNotLoggedIn) || calls != 0 {
			t.Fatal("an open picker or launch survived reauthorization")
		}
		if err := begin().Commit(t.Context(), action); err != nil || calls != 1 {
			t.Fatalf("new command dispatched %d times: %v", calls, err)
		}
	})
}

func TestLibraryPresenceRejectsLateResponses(t *testing.T) {
	for _, tc := range []struct{ name, method string }{
		{"gateway during fetch", http.MethodGet},
		{"gateway during save", http.MethodPatch},
		{"new login", http.MethodGet},
		{"rotated authorization", http.MethodGet},
		{"rotated authorization", http.MethodPatch},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, lease := activityTestSession(t)
			publishTestActivity(t, s, lease, "Drawing")
			started, release := make(chan struct{}), make(chan struct{})
			s.rest = rest.New(requestDoerFunc(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
				close(started)
				<-release
				if req.Method == http.MethodGet {
					return nativeResponse(`[]`)
				}
				return nativeResponse(strings.Replace(privateBoard, `"flags":2`, `"flags":0`, 1))
			}))
			path := rest.Endpoints.Library()
			var body json.RawMessage
			if tc.method == http.MethodPatch {
				id := whiteboardApplicationID.String()
				path, body = rest.Endpoints.LibraryApplicationBranch(id, id), json.RawMessage(`{"flags":0}`)
			}
			finished := make(chan error, 1)
			go func() {
				_, _, err := s.Request(t.Context(), tc.method, path, nil, body, RequestOptions{})
				finished <- err
			}()
			select {
			case <-started:
			case err := <-finished:
				t.Fatalf("request stopped before transport: %v", err)
			}
			if tc.name == "new login" {
				s.mu.Lock()
				s.st, s.userID, s.conn = state.New(), "11", &gateway.Conn{}
				s.mu.Unlock()
			} else if tc.name == "rotated authorization" {
				s.onDispatch(gateway.Dispatch{Type: "AUTH_SESSION_CHANGE", Data: json.RawMessage(`{}`)})
			}
			s.onDispatch(gateway.Dispatch{Type: "LIBRARY_APPLICATION_UPDATE", Data: json.RawMessage(privateBoard)})
			close(release)
			err := <-finished
			if tc.name == "new login" || tc.name == "rotated authorization" {
				if private, _ := s.st.PlayingStatusPrivate(whiteboardApplicationID, ""); !private || !errors.Is(err, context.Canceled) {
					t.Fatalf("stale fetch changed the new login: private = %t, err = %v", private, err)
				}
			} else if err != nil || len(activityDetails(t, s)) != 0 {
				t.Fatalf("late %s unhid gateway-private drawing: %v", tc.method, err)
			}
		})
	}
}
