package state

import (
	"bytes"
	"encoding/json"
	"maps"
	"testing"
)

func TestGuildSoundLifecycle(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"user":{"id":"1"},"guilds":[
		{"id":"10","roles":[{"id":"11","permissions":"1073741824"}],"soundboard_sounds":[{"sound_id":7,"name":"first"}]},
		{"id":"20","properties":{"owner_id":"1"}}],"merged_members":[[{"user_id":"1","roles":["11"]}],[]]}`)
	lookup := func(want string) obj {
		t.Helper()
		raw, account := s.SoundJSON(10, 7)
		if want == "" {
			if account != 0 || raw != nil {
				t.Fatalf("unexpected sound: %s", raw)
			}
			return nil
		}
		sound, err := parseObj(raw)
		if err != nil || account != 1 || sound.str("guild_id") != "10" || sound.str("sound_id") != "7" || sound.str("name") != want {
			t.Fatalf("sound for account %d = %s (%v), want %q", account, raw, err, want)
		}
		raw[0] = '!'
		return sound
	}
	lookup("first")
	lookup("first")
	apply(t, s, "SOUNDBOARD_SOUNDS", `{"soundboard_sounds":[{"sound_id":"7","guild_id":"10","name":"global"}]}`)
	apply(t, s, "GUILD_SOUNDBOARD_SOUND_UPDATE", `{"sound_id":"7","name":"unscoped"}`)
	apply(t, s, "GUILD_SOUNDBOARD_SOUND_DELETE", `{"guild_id":"20","sound_id":"7"}`)
	lookup("first")
	apply(t, s, "SOUNDBOARD_SOUNDS", `{"guild_id":"10","soundboard_sounds":[
		{"sound_id":"7","guild_id":"20","name":"foreign"},{"sound_id":"8","name":"other"}]}`)
	lookup("")
	if raw, _ := s.SoundJSON(20, 7); raw != nil {
		t.Fatalf("foreign sound stored in another guild: %s", raw)
	}
	if raw, _ := s.SoundJSON(10, 8); raw == nil {
		t.Fatal("mismatched entry discarded the rest of the list")
	}
	apply(t, s, "GUILD_SOUNDBOARD_SOUNDS_UPDATE", `{"guild_id":10,"soundboard_sounds":[
		{"sound_id":"7","name":"new","user_id":"2","user":{"id":"2"},"extra":42}]}`)
	if raw, _ := s.SoundJSON(10, 8); raw != nil {
		t.Fatalf("old list entry survived replacement: %s", raw)
	}
	apply(t, s, "GUILD_SOUNDBOARD_SOUND_UPDATE", `{"guild_id":"10","sound_id":"7","user_id":"3","volume":0}`)
	if sound := lookup("new"); sound.has("user") || sound.integer("extra") != 42 || string(sound["volume"]) != "0" {
		t.Fatalf("partial update retained an old creator or lost fields: %s", sound.raw())
	}
	apply(t, s, "GUILD_SOUNDBOARD_SOUND_DELETE", `{"guild_id":"10","sound_id":"7"}`)
	lookup("")
	apply(t, s, "GUILD_SOUNDBOARD_SOUND_CREATE", `{"guild_id":"10","sound_id":"7","name":"created"}`)
	lookup("created")
}

func TestGuildSoundSummary(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"user":{"id":"1"},"guilds":[{"id":"10","properties":{"owner_id":"1","soundboard_sounds":[
		{"sound_id":7,"name":"Chime","volume":0.75,"available":false,"user_id":"921","user":{"username":"secret"},
		"emoji_name":"secret","emoji_id":"922","url":"https://private.example/"},
		{"sound_id":"8","guild_id":"20","name":"foreign"},{"sound_id":"9"},{"sound_id":0,"name":"invalid"}]}}]}`)
	rows, account := s.GuildSounds(10)
	data, err := json.Marshal(rows)
	var result []map[string]any
	want := map[string]any{"id": "7", "guild_id": "10", "kind": "sound", "name": "Chime", "available": false, "volume": 0.75}
	if err != nil || account != 1 || json.Unmarshal(data, &result) != nil || len(result) != 1 || !maps.Equal(result[0], want) {
		t.Fatalf("sound summary for %d: %s (%v)", account, data, err)
	}
	apply(t, s, "GUILD_SOUNDBOARD_SOUND_UPDATE", `{"guild_id":10,"sound_id":"7","volume":0,"available":true}`)
	updated, _ := s.GuildSounds(10)
	if len(updated) != 1 || !updated[0].Available || updated[0].Volume == nil || *updated[0].Volume != 0 || *rows[0].Volume != 0.75 {
		t.Fatalf("muted sound lost zero volume or changed the first snapshot: %+v", updated)
	}
	apply(t, s, "GUILD_SOUNDBOARD_SOUND_DELETE", `{"guild_id":"10","sound_id":"7"}`)
	if rows, _ := s.GuildSounds(10); len(rows) != 0 {
		t.Fatalf("deleted sound listed: %+v", rows)
	}
}

func TestGuildSoundIsolation(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"user":{"id":"1"},"guilds":[{"id":"10","properties":{"name":"Server",
		"soundboard_sounds":[{"sound_id":"7","name":"private"}]},"roles":[{"id":"11","permissions":"1073741824"}]}],
		"merged_members":[[{"user_id":"1","roles":["11"]}]]}`)
	if raw, _ := s.SoundJSON(10, 7); raw == nil {
		t.Fatal("missing initial sound")
	}
	if raw, err := s.Snapshot(); err != nil || bytes.Contains(raw, []byte("soundboard_sounds")) {
		t.Fatalf("snapshot included sound metadata or failed: %s (%v)", raw, err)
	}
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"10","user":{"id":"1"},"roles":[]}`)
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"10","user":{"id":"1"},"roles":["11"]}`)
	if raw, _ := s.SoundJSON(10, 7); raw != nil {
		t.Fatalf("restoring a member role revived stale sound: %s", raw)
	}
}

func TestGuildSoundRevocation(t *testing.T) {
	const guild = `{"id":"10","name":"Example","roles":[{"id":"10","permissions":"8796093022208"}]}`
	const sound = `{"sound_id":"7","name":"private"}`
	const list = `{"guild_id":"10","soundboard_sounds":[` + sound + `]}`
	for _, tc := range []struct{ name, revoke, denied, restore, allowed string }{
		{"role", "GUILD_ROLE_DELETE", `{"guild_id":"10","role_id":"10"}`, "GUILD_ROLE_CREATE", `{"guild_id":"10","role":{"id":"10","permissions":"1073741824"}}`},
		{"age gate", "GUILD_UPDATE", `{"id":"10","nsfw_level":1}`, "USER_UPDATE", `{"id":"1","nsfw_allowed":true}`},
		{"region", "GUILD_UPDATE", `{"id":"10","geo_restricted":true}`, "GUILD_UPDATE", `{"id":"10","geo_restricted":false}`},
		{"outage", "GUILD_DELETE", `{"id":"10","unavailable":true}`, "GUILD_CREATE", guild},
		{"leave", "GUILD_DELETE", `{"id":"10"}`, "GUILD_CREATE", guild},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := New()
			apply(t, s, "READY", `{"user":{"id":"1"},"guilds":[`+guild+`]}`)
			apply(t, s, "GUILD_UPDATE", `{"id":"10","soundboard_sounds":[`+sound+`]}`)
			if raw, _ := s.SoundJSON(10, 7); raw == nil {
				t.Fatal("missing sound before revocation")
			}
			if raw, _ := s.GuildJSON(10); bytes.Contains(raw, []byte("soundboard_sounds")) {
				t.Fatalf("guild report exposed sounds: %s", raw)
			}
			apply(t, s, tc.revoke, tc.denied)
			apply(t, s, "SOUNDBOARD_SOUNDS", list)
			if raw, _ := s.SoundJSON(10, 7); raw != nil {
				t.Fatalf("sound visible after revocation: %s", raw)
			}
			if rows, _ := s.GuildSounds(10); len(rows) != 0 {
				t.Fatalf("sound listing after revocation: %+v", rows)
			}
			apply(t, s, tc.restore, tc.allowed)
			if raw, _ := s.SoundJSON(10, 7); raw != nil {
				t.Fatalf("access restored stale sound: %s", raw)
			}
			apply(t, s, "SOUNDBOARD_SOUNDS", list)
			if raw, _ := s.SoundJSON(10, 7); !json.Valid(raw) {
				t.Fatalf("fresh list not visible: %s", raw)
			}
		})
	}
}
