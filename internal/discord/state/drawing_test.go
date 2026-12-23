package state

import (
	"testing"

	"github.com/Wailscord/app/sdk/snowflake"
)

func TestDrawingRollout(t *testing.T) {
	for _, tc := range []struct {
		user, guild string
		granted     bool
	}{
		{`[1082349751,0,8]`, `[1082349751,1]`, true},
		{"", `[1082349751,1]`, false},
		{`[1082349751,0,1]`, `[1082349751,1]`, false},
		{`[1780205065,1]`, "", true},
	} {
		s := echoState(t, tc.user, tc.guild)
		before, _ := s.VoiceAccess(1, 4)
		apply(t, s, "GUILD_UPDATE", `{"id":"3","features":["AV_INFRA_REARCH"]}`)
		a, ok := s.VoiceAccess(1, 4)
		stage, _ := s.VoiceAccess(1, 7)
		if !ok || before.DrawingInfra || a.DrawingAssigned != tc.granted || a.DrawingInfra != tc.granted || stage.DrawingAssigned {
			t.Fatalf("user %s guild %s assigned %v infra %v stage %v", tc.user, tc.guild, a.DrawingAssigned, a.DrawingInfra, stage.DrawingAssigned)
		}
	}
}

func TestDrawingPeer(t *testing.T) {
	s := echoState(t, `[1780205065,1]`, "")
	peers := s.DrawingPeers(3, 4, []snowflake.ID{2, 5})
	if len(peers) != 1 || !s.DrawingPeer(3, 4, 2, peers[2]) || s.DrawingPeer(3, 4, 5, peers[5]) {
		t.Fatal("wrong audience")
	}
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"3","user_id":"2","channel_id":"4","session_id":"again"}`)
	if s.DrawingPeer(3, 4, 2, peers[2]) {
		t.Fatal("previous session survived")
	}
	apply(t, s, "RELATIONSHIP_ADD", `{"id":"2","type":2}`)
	if s.DrawingPeer(3, 4, 2, "again") {
		t.Fatal("blocked viewer could draw")
	}
}
