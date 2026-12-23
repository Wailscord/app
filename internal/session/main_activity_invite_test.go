package session

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/settingsproto"
)

func TestMainActivityInviteParty(t *testing.T) {
	s, _ := activityTestSession(t)
	open := func() *MainActivityPresence {
		p, err := s.NewMainActivityPresence(t.Context(), 10, "gateway-session", 42, "Game", time.Now().Add(time.Hour))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(p.Close)
		return p
	}
	p := open()
	publish := func(p *MainActivityPresence, status, want string) {
		t.Helper()
		if _, err := p.Publish(json.RawMessage(status)); err != nil || p.InviteParty() != want {
			t.Fatalf("party %q, wanted %q: %v", p.InviteParty(), want, err)
		}
	}
	publish(p, `{"party":{"id":"players","size":[2,2]}}`, "")
	publish(p, `{"party":{"id":"players","size":[1,2]}}`, "players")
	for _, tc := range []struct{ settings, want string }{
		{`{"status":{"showCurrentGame":false}}`, ""},
		{`{"status":{"showCurrentGame":true,"status":"invisible"}}`, ""},
		{`{"status":{"showCurrentGame":true,"status":"dnd"}}`, "players"},
	} {
		if err := s.UpdateSettings(t.Context(), settingsproto.TypePreloadedUserSettings, json.RawMessage(tc.settings)); err != nil || p.InviteParty() != tc.want {
			t.Fatalf("privacy %s: %q, %v", tc.settings, p.InviteParty(), err)
		}
	}
	other := open()
	publish(other, `{"party":{"id":"second"}}`, "second")
	if p.InviteParty() != "" {
		t.Fatal("an old grant advertised the new frame's party")
	}
	publish(other, `null`, "")
	publish(other, `{"party":{"id":"second"}}`, "second")
	s.beginEmbeddedActivityReady(json.RawMessage(activityReadyFixture))
	if other.InviteParty() != "" {
		t.Fatal("a replacement session retained the party")
	}
}

func TestMainActivityInviteGatewayEcho(t *testing.T) {
	s := channelTestSession(t)
	const echo = `[{"active":true,"session_id":"here","activities":[{"application_id":"42","platform":"embedded","party":{"id":"game","size":[1,2]}}]}]`
	allowed := func(data string) bool {
		t.Helper()
		if err := s.st.Apply("SESSIONS_REPLACE", json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
		return s.st.CanInviteFromFrame(10, "here", 42, "game", 101, state.GameInviteAudience{GuildID: 100})
	}
	if !allowed(echo) || s.st.CanInviteFromFrame(10, "here", 42, "game", 101, state.GameInviteAudience{GuildID: 200}) {
		t.Fatal("did not bind the invitation to the reviewed channel")
	}
	for from, to := range map[string]string{
		`"here"`: `"another"`, `true`: `false`, `"42"`: `"43"`, `"game"`: `"other"`, `"embedded"`: `"desktop"`,
		`[1,2]`: `[2,2]`, `"platform"`: `"session_id":"another","platform"`,
	} {
		if allowed(strings.Replace(echo, from, to, 1)) {
			t.Errorf("unexpectedly accepted %s", to)
		}
	}
}
