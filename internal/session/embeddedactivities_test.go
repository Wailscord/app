package session

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/games"
	"github.com/Wailscord/app/sdk/settingsproto"
	"github.com/Wailscord/app/sdk/snowflake"
)

func TestActivityAuthorizationAuthority(t *testing.T) {
	now := time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC)
	base := `{"application":{"id":"1070087967294631976","name":"Whiteboard","description":""},"user":{"id":"10","username":"artist","discriminator":"0","public_flags":0},"scopes":["identify","rpc.activities.write","guilds.members.read","applications.commands","guilds"],"expires":"2026-12-18T13:00:00Z","access_token":"must-not-be-returned","other":"must-not-be-returned"}`
	cases := []struct {
		name        string
		input       string
		account     snowflake.ID
		application snowflake.ID
		valid       bool
	}{
		{name: "matching authority", input: base, account: 10, application: whiteboardApplicationID, valid: true},
		{name: "wrong application", input: base, account: 10, application: 11},
		{name: "wrong account", input: base, account: 11, application: whiteboardApplicationID},
		{name: "missing guilds scope", input: strings.Replace(base, `,"guilds"`, "", 1), account: 10, application: whiteboardApplicationID},
		{name: "expired delegation", input: strings.Replace(base, "13:00:00", "11:00:00", 1), account: 10, application: whiteboardApplicationID},
		{name: "malformed expiry", input: strings.Replace(base, "2026-12-18T13:00:00Z", "not-a-date", 1), account: 10, application: whiteboardApplicationID},
		{name: "missing public flags", input: strings.Replace(base, `,"public_flags":0`, "", 1), account: 10, application: whiteboardApplicationID},
		{name: "malformed response", input: `{`, account: 10, application: whiteboardApplicationID},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			raw, grant, err := validateActivityAuthorization(json.RawMessage(tc.input), tc.account, tc.application, now)
			if tc.valid && (grant.name != "Whiteboard" || !grant.expires.Equal(now.Add(time.Hour))) || !tc.valid && grant != (activityGrant{}) {
				t.Fatal("incorrect application identity or expiry for a trusted review")
			}
			if tc.valid != (err == nil) {
				t.Fatalf("validateActivityAuthorization() error = %v; valid = %v", err, tc.valid)
			}
			if strings.Contains(string(raw), "must-not-be-returned") || err != nil && strings.Contains(err.Error(), "must-not-be-returned") {
				t.Fatal("authorization exposed fields outside its public result")
			}
			if tc.valid {
				var answer struct {
					User struct {
						ID string `json:"id"`
					} `json:"user"`
				}
				if json.Unmarshal(raw, &answer) != nil || answer.User.ID != "10" {
					t.Fatalf("authorization user = %s; want 10", answer.User.ID)
				}
			}
		})
	}
}

func TestEmbeddedActivityClearSupersedesPendingStatus(t *testing.T) {
	s, lease := activityTestSession(t)
	started, release := make(chan struct{}), make(chan struct{})
	var once sync.Once
	unblock := func() { once.Do(func() { close(release) }) }
	t.Cleanup(unblock)
	s.rest = rest.New(settingsDoer(func(_ context.Context, request *httpx.Request) (*httpx.Response, error) {
		if request.Path != "/applications/1070087967294631976/public" {
			t.Errorf("unexpected activity request %s", request.Path)
		}
		close(started)
		<-release
		return &httpx.Response{Status: 200, Body: []byte(`{"id":"1070087967294631976","name":"Whiteboard"}`)}, nil
	}))
	finished := make(chan error, 1)
	go func() {
		_, err := s.SetEmbeddedActivity(t.Context(), 10, lease, json.RawMessage(`{"type":0,"details":"Drawing"}`))
		finished <- err
	}()
	select {
	case <-started:
	case err := <-finished:
		t.Fatalf("status ended before its application request: %v", err)
	}
	if _, err := s.SetEmbeddedActivity(t.Context(), 10, lease, json.RawMessage("null")); err != nil {
		t.Fatal(err)
	}
	unblock()
	if err := <-finished; !errors.Is(err, context.Canceled) {
		t.Fatalf("superseded activity error = %v; want cancellation", err)
	}
	presence, _ := s.localPresence(games.Playing{})
	if string(presence.Activities) != "[]" {
		t.Fatalf("cleared activity reappeared: %s", presence.Activities)
	}
}

func TestEmbeddedActivityPresenceFollowsLoginAndPrivacy(t *testing.T) {
	s, lease := activityTestSession(t)
	publishTestActivity(t, s, lease, "Drawing")
	presence, _ := s.localPresence(games.Playing{})
	if !strings.Contains(string(presence.Activities), `"name":"Whiteboard"`) {
		t.Fatalf("localPresence() = %s; want Whiteboard", presence.Activities)
	}
	for _, status := range []string{"invisible", "offline", "unknown"} {
		patch, err := json.Marshal(map[string]any{"status": map[string]string{"status": status}})
		if err != nil {
			t.Fatal(err)
		}
		if err := s.UpdateSettings(t.Context(), settingsproto.TypePreloadedUserSettings, patch); err != nil {
			t.Fatal(err)
		}
		presence, _ = s.localPresence(games.Playing{})
		if string(presence.Activities) != "[]" {
			t.Fatalf("%s activities = %s; want []", status, presence.Activities)
		}
	}
	s.conn = &gateway.Conn{}
	if activities := s.localEmbeddedActivities(); len(activities) != 0 {
		t.Fatalf("replacement login activities = %v; want none", activities)
	}
}
