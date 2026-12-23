package state

import (
	"encoding/json"
	"testing"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/settingsproto"
	"github.com/Wailscord/app/sdk/snowflake"
	"google.golang.org/protobuf/proto"
)

func TestEntranceSoundSettings(t *testing.T) {
	s := gameThreadVoiceState(t)
	apply(t, s, "USER_UPDATE", `{"id":"1","premium_type":2}`)
	apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"2","user_id":"1","channel_id":"4","session_id":"here"}`)
	allowed := func(id snowflake.ID, want bool) {
		t.Helper()
		if _, ok := s.EntranceSoundAccess(1, 4, 0, id); ok != want {
			t.Fatalf("thread sound %d allowed = %t, want %t", id, ok, want)
		}
	}
	allowed(9, false)
	s.settings = &settingsproto.PreloadedUserSettings{Guilds: &settingsproto.AllGuildSettings{Guilds: map[uint64]*settingsproto.GuildSettings{
		0: {JoinSound: &settingsproto.CustomCallSound{SoundId: 9}}, 2: {HubProgress: 7}, 5: {GuildOnboardingProgress: 1},
	}}}
	s.settings.Guilds.Guilds[2].ProtoReflect().SetUnknown([]byte{0xa0, 0x06, 0x01})
	allowed(9, true)
	for _, tc := range []struct {
		edit  string
		sound *settingsproto.CustomCallSound
	}{
		{`{"soundId":"18446744073709551615","guildId":"0"}`, &settingsproto.CustomCallSound{SoundId: ^uint64(0)}},
		{`{"soundId":"0","guildId":"0"}`, &settingsproto.CustomCallSound{}},
		{`null`, nil},
	} {
		before := s.SettingsProto()
		encoded, err := s.SettingsPatch(settingsproto.TypePreloadedUserSettings, json.RawMessage(`{"guilds":{"guilds":{"2":{"joinSound":`+tc.edit+`}}}}`))
		if err != nil {
			t.Fatal(err)
		}
		if !proto.Equal(before, s.SettingsProto()) {
			t.Fatal("patch mutated live settings")
		}
		before.Guilds.Guilds[2].JoinSound = tc.sound
		apply(t, s, "USER_SETTINGS_PROTO_UPDATE", `{"settings":{"type":1,"proto":"`+encoded+`"},"partial":true}`)
		if !proto.Equal(s.SettingsProto(), before) {
			t.Fatalf("join edit %s changed other settings: %v", tc.edit, s.SettingsProto())
		}
		allowed(9, tc.sound == nil)
		allowed(^snowflake.ID(0), tc.sound.GetSoundId() != 0)
		allowed(0, false)
	}
}

func TestEntranceSoundAccess(t *testing.T) {
	s := newReady(t)
	const play = types.PermViewChannel | types.PermConnect | types.PermSpeak | types.PermUseSoundboard
	grant := func(p types.Permissions) {
		apply(t, s, "GUILD_ROLE_UPDATE", `{"guild_id":"1000","role":{"id":"1000","permissions":"`+p.String()+`"}}`)
	}
	voice := func(flag string) {
		apply(t, s, "VOICE_STATE_UPDATE", `{"guild_id":"1000","user_id":"100","channel_id":"2004","session_id":"here","`+flag+`":true}`)
	}
	check := func(source snowflake.ID, want bool) {
		t.Helper()
		if _, ok := s.EntranceSoundAccess(100, 2004, source, 7); ok != want {
			t.Fatalf("source %d allowed = %t, want %t", source, ok, want)
		}
	}
	grant(play)
	saved := &settingsproto.CustomCallSound{SoundId: 7}
	s.settings.Guilds = &settingsproto.AllGuildSettings{Guilds: map[uint64]*settingsproto.GuildSettings{0: {JoinSound: saved}}}
	apply(t, s, "USER_UPDATE", `{"id":"100","premium_type":2}`)
	check(0, false)
	for _, flag := range []string{"mute", "deaf", "suppress", "self_deaf", "self_stream"} {
		voice(flag)
		check(0, false)
	}
	voice("self_mute")
	check(0, true)
	for _, deny := range []types.Permissions{types.PermSpeak, types.PermUseSoundboard} {
		grant(play &^ deny)
		check(0, false)
	}
	grant(play)
	apply(t, s, "USER_UPDATE", `{"id":"100","perks":{"active_perks_bitmask":[16]}}`)
	check(0, false)
	apply(t, s, "USER_UPDATE", `{"id":"100","premium_type":0,"perks":{"active_perks_bitmask":[524288]}}`)
	check(0, true)
	saved.GuildId = 1000
	check(0, false)
	check(1000, false)
	apply(t, s, "SOUNDBOARD_SOUNDS", `{"guild_id":"1000","soundboard_sounds":[{"sound_id":"7","name":"Local"}]}`)
	check(1000, true)
	if raw, _ := s.SoundJSON(1000, 7); raw != nil {
		t.Fatal("playback exposed expression metadata")
	}
	apply(t, s, "GUILD_SOUNDBOARD_SOUND_UPDATE", `{"guild_id":"1000","sound_id":"7","available":false}`)
	apply(t, s, "GUILD_SOUNDBOARD_SOUND_UPDATE", `{"guild_id":"1000","sound_id":"7","name":"Changed"}`)
	check(1000, false)
	saved.GuildId = 1200
	apply(t, s, "GUILD_CREATE", `{"id":"1200","properties":{"id":"1200"},"members":[{"user_id":"100"}],"soundboard_sounds":[{"sound_id":"7","name":"External"}]}`)
	grant(play | types.PermUseExternalSounds)
	check(1200, false)
	apply(t, s, "USER_UPDATE", `{"id":"100","perks":{"active_perks_bitmask":[524304]}}`)
	check(1200, true)
	grant(play)
	check(1200, false)
	grant(play | types.PermUseExternalSounds)
	apply(t, s, "GUILD_SOUNDBOARD_SOUND_DELETE", `{"guild_id":"1200","sound_id":"7"}`)
	check(1200, false)
	apply(t, s, "GUILD_SOUNDBOARD_SOUND_CREATE", `{"guild_id":"1200","sound_id":"7","available":true}`)
	check(1200, true)
	apply(t, s, "GUILD_MEMBER_REMOVE", `{"guild_id":"1200","user":{"id":"100"}}`)
	check(1200, false)
}
