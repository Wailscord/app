package session

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"testing"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/games"
	"github.com/Wailscord/app/sdk/settingsproto"
	"github.com/Wailscord/app/sdk/snowflake"
)

const activityReadyFixture = `{"session_id":"gateway-session","user":{"id":"10","username":"artist","discriminator":"0"},"guilds":[{"id":"100","name":"Artists","owner_id":"10","roles":[{"id":"100","permissions":"0"}],"channels":[{"id":"101","guild_id":"100","type":20,"name":"Whiteboard"}],"activity_instances":[{"application_id":"1070087967294631976","launch_id":"900","composite_instance_id":"gc:101:900","location":{"id":"101","kind":"gc","channel_id":"101","guild_id":"100"},"participants":[{"user_id":"10","session_id":"gateway-session"}]}]}],"private_channels":[{"id":"201","type":1,"recipients":[{"id":"11","username":"friend","discriminator":"0"}]}]}`

func activityTestSession(t *testing.T) (*Session, string) {
	t.Helper()
	s := statusSession(t.Context())
	s.userID = "10"
	s.ready.Store(true)
	raw := json.RawMessage(activityReadyFixture)
	if err := s.st.Apply("READY", raw); err != nil {
		t.Fatal(err)
	}
	s.beginEmbeddedActivityReady(raw)
	s.onEmbeddedActivityDispatch(gateway.Dispatch{Type: "READY", Data: raw})
	s.rest = rest.New(settingsDoer(func(ctx context.Context, req *httpx.Request) (*httpx.Response, error) {
		if req.Path == "/applications/1070087967294631976/public" {
			return &httpx.Response{Status: 200, Body: []byte(`{"id":"1070087967294631976","name":"Whiteboard"}`)}, nil
		}
		return echoSettings(ctx, req)
	}))
	if err := s.UpdateSettings(t.Context(), settingsproto.TypePreloadedUserSettings, json.RawMessage(`{"status":{"showCurrentGame":true}}`)); err != nil {
		t.Fatal(err)
	}
	lease, err := s.OpenEmbeddedActivity(10, "gateway-session", whiteboardApplicationID, "gc:101:900")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.mu.Lock(); s.clearEmbeddedActivitiesLocked(); s.mu.Unlock() })
	return s, lease
}

func publishTestActivity(t *testing.T, s *Session, lease, details string) {
	t.Helper()
	input, err := json.Marshal(map[string]any{"type": 0, "details": details})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.SetEmbeddedActivity(t.Context(), 10, lease, input); err != nil {
		t.Fatal(err)
	}
}

func activityDetails(t *testing.T, s *Session) []string {
	t.Helper()
	presence, _ := s.localPresence(games.Playing{})
	var activities []struct {
		Type    int    `json:"type"`
		Details string `json:"details"`
	}
	if err := json.Unmarshal(presence.Activities, &activities); err != nil {
		t.Fatal(err)
	}
	var details []string
	for _, activity := range activities {
		if activity.Type == 0 {
			details = append(details, activity.Details)
		}
	}
	return details
}

func TestActivityLeaseRequiresCurrentGatewayAuthority(t *testing.T) {
	s, _ := activityTestSession(t)
	for _, tc := range []struct {
		name, session, instance string
		account                 snowflake.ID
	}{
		{name: "another account", account: 11, session: "gateway-session", instance: "gc:101:900"},
		{name: "another session", account: 10, session: "another-session", instance: "gc:101:900"},
		{name: "unobserved instance", account: 10, session: "gateway-session", instance: "gc:101:901"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := s.OpenEmbeddedActivity(tc.account, tc.session, whiteboardApplicationID, tc.instance); err == nil {
				t.Fatal("unjoined authority opened a frame")
			}
		})
	}
	if _, err := s.OpenEmbeddedActivity(10, "gateway-session", 11, "gc:101:900"); err == nil {
		t.Fatal("another application opened Whiteboard")
	}
	raw := json.RawMessage(strings.Replace(activityReadyFixture, `"session_id":"gateway-session"`, `"session_id":"replacement-session"`, 1))
	s.beginEmbeddedActivityReady(raw)
	s.onEmbeddedActivityDispatch(gateway.Dispatch{Type: "READY", Data: raw})
	for _, sessionID := range []string{"gateway-session", "replacement-session"} {
		if _, err := s.OpenEmbeddedActivity(10, sessionID, whiteboardApplicationID, "gc:101:900"); err == nil {
			t.Fatal("old self snapshot opened a replacement-session frame")
		}
	}
}

func TestActivityFlatDispatchReplacesAndRevokesWhiteboard(t *testing.T) {
	s, lease := activityTestSession(t)
	apply := func(payload string) {
		t.Helper()
		if !s.onDispatch(gateway.Dispatch{Type: "EMBEDDED_ACTIVITY_UPDATE_V2", Data: json.RawMessage(payload)}) {
			t.Fatal("gateway dropped activity update")
		}
	}
	const instance = `{"application_id":"1070087967294631976","launch_id":"901","composite_instance_id":"gc:101:901","location":{"id":"101","kind":"gc","channel_id":"101","guild_id":"100"},"participants":[{"user_id":"10","session_id":"gateway-session"}]}`
	apply(`{"instance":` + instance + `}`)
	if _, err := s.OpenEmbeddedActivity(10, "gateway-session", whiteboardApplicationID, "gc:101:901"); err == nil {
		t.Fatal("internal renderer wrapper granted an instance")
	}
	apply(instance)
	if _, err := s.activityRequest(t.Context(), 10, lease); err == nil {
		t.Fatal("old lease survived replacement")
	}
	if _, err := s.OpenEmbeddedActivity(10, "gateway-session", whiteboardApplicationID, "gc:101:901"); err != nil {
		t.Fatal(err)
	}
	for _, end := range []string{
		`{"application_id":"1070087967294631976","location":{"id":"101","kind":"gc","channel_id":"101","guild_id":"100"}}`,
		strings.Replace(instance, "gateway-session", "second-device", 1),
	} {
		apply(end)
		if _, err := s.OpenEmbeddedActivity(10, "gateway-session", whiteboardApplicationID, "gc:101:901"); err == nil {
			t.Fatal("removed participant opened a frame")
		}
		apply(instance)
	}
}

func TestActivityLeaseClearDoesNotEraseAnotherFramesPresence(t *testing.T) {
	s, first := activityTestSession(t)
	second, err := s.OpenEmbeddedActivity(10, "gateway-session", whiteboardApplicationID, "gc:101:900")
	if err != nil {
		t.Fatal(err)
	}
	publishTestActivity(t, s, first, "First frame")
	publishTestActivity(t, s, second, "Second frame")
	if _, err := s.SetEmbeddedActivity(t.Context(), 10, first, json.RawMessage("null")); err != nil {
		t.Fatal(err)
	}
	if err := s.CloseEmbeddedActivity(10, first); err != nil {
		t.Fatal(err)
	}
	if details := activityDetails(t, s); len(details) != 1 || details[0] != "Second frame" {
		t.Fatalf("replacement frame presence = %v", details)
	}
}

func TestActivityLeaseClearDoesNotCancelAnotherFramesPendingPresence(t *testing.T) {
	s, first := activityTestSession(t)
	publishTestActivity(t, s, first, "First frame")
	second, err := s.OpenEmbeddedActivity(10, "gateway-session", whiteboardApplicationID, "gc:101:900")
	if err != nil {
		t.Fatal(err)
	}
	started, release := make(chan struct{}), make(chan struct{})
	var once sync.Once
	unblock := func() { once.Do(func() { close(release) }) }
	t.Cleanup(unblock)
	s.rest = rest.New(settingsDoer(func(ctx context.Context, _ *httpx.Request) (*httpx.Response, error) {
		close(started)
		select {
		case <-release:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
		return &httpx.Response{Status: 200, Body: []byte(`{"id":"1070087967294631976","name":"Whiteboard"}`)}, nil
	}))
	finished := make(chan error, 1)
	go func() {
		_, err := s.SetEmbeddedActivity(t.Context(), 10, second, json.RawMessage(`{"type":0,"details":"Second frame"}`))
		finished <- err
	}()
	select {
	case <-started:
	case err := <-finished:
		t.Fatalf("replacement ended before request: %v", err)
	}
	if _, err := s.SetEmbeddedActivity(t.Context(), 10, first, json.RawMessage("null")); err != nil {
		t.Fatal(err)
	}
	if err := s.CloseEmbeddedActivity(10, first); err != nil {
		t.Fatal(err)
	}
	unblock()
	if err := <-finished; err != nil {
		t.Fatalf("old frame canceled replacement: %v", err)
	}
	if details := activityDetails(t, s); len(details) != 1 || details[0] != "Second frame" {
		t.Fatalf("replacement frame presence = %v", details)
	}
}

func TestActivityFreshReadyInvalidatesRetainedAndPendingPresence(t *testing.T) {
	s, first := activityTestSession(t)
	publishTestActivity(t, s, first, "Retained before READY")
	started, release := make(chan struct{}), make(chan struct{})
	var once sync.Once
	unblock := func() { once.Do(func() { close(release) }) }
	t.Cleanup(unblock)
	oldREST := s.rest
	s.rest = rest.New(settingsDoer(func(_ context.Context, _ *httpx.Request) (*httpx.Response, error) {
		close(started)
		<-release
		return &httpx.Response{Status: 200, Body: []byte(`{"id":"1070087967294631976","name":"Whiteboard"}`)}, nil
	}))
	finished := make(chan error, 1)
	go func() {
		_, err := s.SetEmbeddedActivity(t.Context(), 10, first, json.RawMessage(`{"type":0,"details":"Pending before READY"}`))
		finished <- err
	}()
	select {
	case <-started:
	case err := <-finished:
		t.Fatalf("publication ended before request: %v", err)
	}
	conn := s.conn
	raw := json.RawMessage(activityReadyFixture)
	s.beginEmbeddedActivityReady(raw)
	s.onEmbeddedActivityDispatch(gateway.Dispatch{Type: "READY", Data: raw})
	if s.conn != conn {
		t.Fatal("fixture changed the gateway connection instead of exercising fresh READY")
	}
	if details := activityDetails(t, s); len(details) != 0 {
		t.Fatalf("retained activity survived READY: %v", details)
	}
	s.rest = oldREST
	current, err := s.OpenEmbeddedActivity(10, "gateway-session", whiteboardApplicationID, "gc:101:900")
	if err != nil {
		t.Fatal(err)
	}
	publishTestActivity(t, s, current, "Current READY")
	unblock()
	if err := <-finished; !errors.Is(err, context.Canceled) {
		t.Fatalf("old READY publication error = %v", err)
	}
	if details := activityDetails(t, s); len(details) != 1 || details[0] != "Current READY" {
		t.Fatalf("old READY replaced current presence: %v", details)
	}
	if _, err := s.SetEmbeddedActivity(t.Context(), 10, first, json.RawMessage("null")); err == nil {
		t.Fatal("old READY lease cleared a new publication")
	}
}

func TestActivitySharingOptOutPreservesCustomStatus(t *testing.T) {
	s, lease := activityTestSession(t)
	publishTestActivity(t, s, lease, "Private drawing")
	if err := s.UpdateSettings(t.Context(), settingsproto.TypePreloadedUserSettings, json.RawMessage(`{"status":{"status":"dnd","showCurrentGame":false,"customStatus":{"text":"Custom status"}}}`)); err != nil {
		t.Fatal(err)
	}
	presence, _ := s.localPresence(games.Playing{})
	var activities []struct {
		Type  int    `json:"type"`
		State string `json:"state"`
	}
	if err := json.Unmarshal(presence.Activities, &activities); err != nil {
		t.Fatal(err)
	}
	if presence.Status != "dnd" || len(activities) != 1 || activities[0].Type != 4 || activities[0].State != "Custom status" {
		t.Fatalf("private presence = %s/%s", presence.Status, presence.Activities)
	}
}
