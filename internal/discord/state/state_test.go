package state

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/settingsproto"
	"github.com/Wailscord/app/sdk/snowflake"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/wrapperspb"
)

func readyFixture(t *testing.T) json.RawMessage {
	t.Helper()
	b, err := os.ReadFile("testdata/ready.json")
	if err != nil {
		t.Fatal(err)
	}
	b64, err := settingsproto.Encode(&settingsproto.PreloadedUserSettings{
		Versions: &settingsproto.Versions{ClientVersion: 14, DataVersion: 3},
		Status:   &settingsproto.StatusSettings{Status: wrapperspb.String("dnd")},
	})
	if err != nil {
		t.Fatal(err)
	}
	return json.RawMessage(strings.Replace(string(b), "__SETTINGS__", b64, 1))
}

func newReady(t *testing.T) *State {
	t.Helper()
	s := New()
	if err := s.Apply("READY", readyFixture(t)); err != nil {
		t.Fatalf("Apply(READY) = %v", err)
	}
	return s
}

func apply(t *testing.T, s *State, event, data string) {
	t.Helper()
	if err := s.Apply(event, json.RawMessage(data)); err != nil {
		t.Fatalf("Apply(%s) = %v", event, err)
	}
}

func checkVoiceInfo(t *testing.T, s *State, id snowflake.ID, status *string, start *types.FlexInt) {
	t.Helper()
	ch, ok := s.Channel(id)
	if !ok || !reflect.DeepEqual(ch.Status, status) || !reflect.DeepEqual(ch.VoiceStartTime, start) {
		t.Fatalf("Channel(%d) voice info mismatch: found=%v, raw=%s", id, ok, ch.Raw)
	}
}

func TestChannelInfoReplacementAndSnapshot(t *testing.T) {
	s := newReady(t)
	apply(t, s, "CHANNEL_UPDATE", `{"id":"2004","status":"old","voice_start_time":1,"extra":"keep"}`)
	apply(t, s, "CHANNEL_CREATE", `{"id":"2010","guild_id":"1000","type":2,"status":"old","voice_start_time":2}`)
	apply(t, s, "CHANNEL_CREATE", `{"id":"2011","guild_id":"1000","type":2,"status":"old","voice_start_time":3}`)
	apply(t, s, "CHANNEL_CREATE", `{"id":"2012","guild_id":"1000","type":2,"status":"old","voice_start_time":4}`)
	apply(t, s, "CHANNEL_CREATE", `{"id":"2013","guild_id":"1000","type":2}`)
	apply(t, s, "CHANNEL_INFO", `{"guild_id":"1000","channels":[
		{"id":"2004","status":"live","voice_start_time":1700000000,"extra":"ignore"},
		{"id":"2010","status":"quiet"},
		{"id":"2011","voice_start_time":0},
		{"id":"2013","status":null,"voice_start_time":null}
	]}`)
	snap, err := s.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	restored := New()
	if err := restored.Apply("READY", snap); err != nil {
		t.Fatal(err)
	}
	for _, state := range []*State{s, restored} {
		checkVoiceInfo(t, state, 2004, new("live"), new(types.FlexInt(1700000000)))
		checkVoiceInfo(t, state, 2010, new("quiet"), nil)
		checkVoiceInfo(t, state, 2011, nil, new(types.FlexInt(0)))
		checkVoiceInfo(t, state, 2012, nil, nil)
		checkVoiceInfo(t, state, 2013, nil, nil)
		ch, _ := state.Channel(2004)
		var raw map[string]json.RawMessage
		if err := json.Unmarshal(ch.Raw, &raw); err != nil {
			t.Fatal(err)
		}
		if string(raw["extra"]) != `"keep"` || string(raw["status"]) != `"live"` || string(raw["voice_start_time"]) != "1700000000" {
			t.Fatalf("channel raw after replacement = %s", ch.Raw)
		}
		ch, _ = state.Channel(2013)
		if strings.Contains(string(ch.Raw), `"status"`) || strings.Contains(string(ch.Raw), `"voice_start_time"`) {
			t.Fatalf("untouched channel gained null fields: %s", ch.Raw)
		}
	}
	apply(t, restored, "CHANNEL_INFO", `{"guild_id":"1000","channels":[]}`)
	for _, id := range []snowflake.ID{2004, 2010, 2011} {
		checkVoiceInfo(t, restored, id, nil, nil)
	}
}

func TestVoiceChannelFieldUpdates(t *testing.T) {
	s := newReady(t)
	apply(t, s, "VOICE_CHANNEL_STATUS_UPDATE", `{"guild_id":"1000","id":"2004","status":"live","voice_start_time":9}`)
	checkVoiceInfo(t, s, 2004, new("live"), nil)
	apply(t, s, "VOICE_CHANNEL_START_TIME_UPDATE", `{"guild_id":"1000","id":"2004","voice_start_time":123,"status":null}`)
	checkVoiceInfo(t, s, 2004, new("live"), new(types.FlexInt(123)))
	apply(t, s, "VOICE_CHANNEL_STATUS_UPDATE", `{"guild_id":"1000","id":"2004","status":null}`)
	checkVoiceInfo(t, s, 2004, nil, new(types.FlexInt(123)))
	apply(t, s, "VOICE_CHANNEL_START_TIME_UPDATE", `{"guild_id":"1000","id":"2004","voice_start_time":null}`)
	checkVoiceInfo(t, s, 2004, nil, nil)
}

func TestVoiceChannelInfoScope(t *testing.T) {
	s := newReady(t)
	apply(t, s, "CHANNEL_CREATE", `{"id":"2010","guild_id":"1000","type":13,"status":"stage","voice_start_time":1}`)
	apply(t, s, "CHANNEL_CREATE", `{"id":"2011","guild_id":"1100","type":2,"status":"other","voice_start_time":2}`)
	for _, id := range []string{"2001", "2010", "2011", "9999"} {
		fields := `"id":"` + id + `","status":"wrong","voice_start_time":42`
		apply(t, s, "CHANNEL_INFO", `{"guild_id":"1000","channels":[{`+fields+`}]}`)
		for _, event := range []string{"VOICE_CHANNEL_STATUS_UPDATE", "VOICE_CHANNEL_START_TIME_UPDATE"} {
			apply(t, s, event, `{"guild_id":"1000",`+fields+`}`)
		}
	}
	checkVoiceInfo(t, s, 2001, nil, nil)
	checkVoiceInfo(t, s, 2010, new("stage"), new(types.FlexInt(1)))
	checkVoiceInfo(t, s, 2011, new("other"), new(types.FlexInt(2)))
	if _, ok := s.Channel(9999); ok {
		t.Fatal("voice info created an unknown channel")
	}
}

func TestGameRelationshipSnapshot(t *testing.T) {
	s := New()
	apply(t, s, "READY", `{"user":{"id":"1"},"relationships":[{"id":"2","type":3}],"game_relationships":[
		{"id":"2","application_id":"10","type":4},{"id":"2","application_id":"11","type":3}]}`)
	apply(t, s, "GAME_RELATIONSHIP_ADD", `{"id":"2","application_id":"11","type":1,"dm_access_type":2,"user":{"id":"2","username":"player"}}`)
	apply(t, s, "GAME_RELATIONSHIP_ADD", `{"id":"2","application_id":"12","type":3}`)
	apply(t, s, "GAME_RELATIONSHIP_REMOVE", `{"id":"2","application_id":"10"}`)
	raw, err := s.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	restored := New()
	apply(t, restored, "READY", string(raw))
	if restored.users[2].Username != "player" || restored.relationships[2].Type != 3 || len(restored.gameRelationships) != 2 {
		t.Fatalf("relationships were lost or merged: %s", raw)
	}
	for app, want := range map[snowflake.ID]int{11: 1, 12: 3} {
		entry, err := parseObj(restored.gameRelationships[gameRelationshipKey{2, app}])
		if err != nil || string(entry["type"]) != fmt.Sprint(want) || (app == 11 && string(entry["dm_access_type"]) != "2") {
			t.Fatalf("game %d: %s (%v)", app, entry.raw(), err)
		}
	}
	apply(t, restored, "READY", `{"user":{"id":"3"}}`)
	if len(restored.gameRelationships) != 0 {
		t.Fatal("new account inherited game relationships")
	}
}

func TestReadyAccessors(t *testing.T) {
	s := newReady(t)

	me, ok := s.Me()
	if !ok || me.ID != 100 || me.Email == nil || *me.Email != "me@example.com" {
		t.Fatalf("Me() = %+v, %v", me, ok)
	}
	if u, _ := s.User(400); !u.Bot {
		t.Error("User(400).Bot = false; want true")
	}

	guilds := s.Guilds()
	if len(guilds) != 2 {
		t.Fatalf("len(Guilds()) = %d; want 2", len(guilds))
	}
	g := guilds[0]
	if g.Name != "Test Guild" || g.OwnerID != 200 || g.MemberCount != 6 || g.PremiumSubscriptionCount != 2 || g.JoinedAt == nil || !g.Lazy {
		t.Errorf("Guilds()[0] = %+v", g)
	}
	if !guilds[1].Unavailable || guilds[1].ID != 1100 {
		t.Errorf("Guilds()[1] = %+v; want unavailable 1100", guilds[1])
	}

	chans := s.Channels(1000)
	var gotIDs []snowflake.ID
	for _, c := range chans {
		gotIDs = append(gotIDs, c.ID)
		if c.GuildID != 1000 {
			t.Errorf("channel %d GuildID = %d; want 1000", c.ID, c.GuildID)
		}
	}
	if want := []snowflake.ID{2000, 2001, 2002, 2003, 2004}; !reflect.DeepEqual(gotIDs, want) {
		t.Errorf("Channels(1000) IDs = %v; want %v", gotIDs, want)
	}

	dm, ok := s.Channel(5000)
	if !ok || len(dm.Recipients) != 1 || dm.Recipients[0].Username != "helperbot" {
		t.Errorf("Channel(5000) = %+v", dm)
	}
	priv := s.PrivateChannels()
	if len(priv) != 2 || priv[0].ID != 5001 {
		t.Errorf("PrivateChannels() first = %v; want 5001 (newest activity)", priv)
	}
	if th := s.Threads(1000); len(th) != 1 || th[0].ID != 3000 || th[0].Member == nil {
		t.Errorf("Threads(1000) = %+v", th)
	}

	m, ok := s.Member(1000, 300)
	if !ok || m.User == nil || m.User.Username != "bob" || !reflect.DeepEqual(m.Roles, []snowflake.ID{1001}) || m.PremiumSince == nil {
		t.Errorf("Member(1000, 300) = %+v", m)
	}
	roles := s.Roles(1000)
	if len(roles) != 3 || roles[0].ID != 1002 || roles[2].ID != 1000 {
		t.Errorf("Roles(1000) order = %v", roles)
	}
	if e := s.Emojis(1000); len(e) != 1 || *e[0].Name != "pog" {
		t.Errorf("Emojis(1000) = %+v", e)
	}

	if p, ok := s.Presence(200); !ok || p.Status != types.StatusOnline || len(p.Activities) != 1 || p.User == nil {
		t.Errorf("Presence(200) = %+v, %v", p, ok)
	}
	if p, ok := s.Presence(300); !ok || p.Status != types.StatusIdle {
		t.Errorf("Presence(300) = %+v, %v", p, ok)
	}

	if rs, ok := s.ReadState(2001); !ok || rs.LastMessageID != 2001 || rs.LastViewed == nil {
		t.Errorf("ReadState(2001) = %+v, %v", rs, ok)
	}
	if rs, ok := s.ReadStateOf(types.ReadStateGuildEvent, 1000); !ok || rs.ReadStateType != 1 {
		t.Errorf("ReadStateOf(1, 1000) = %+v, %v", rs, ok)
	}
	if rels := s.Relationships(); len(rels) != 1 || rels[0].User == nil || rels[0].User.Username != "alice" {
		t.Errorf("Relationships() = %+v", rels)
	}
	if gs, ok := s.UserGuildSettings(1000); !ok || !gs.SuppressEveryone || len(gs.ChannelOverrides) != 1 {
		t.Errorf("UserGuildSettings(1000) = %+v, %v", gs, ok)
	}
	if _, ok := s.UserGuildSettings(0); !ok {
		t.Error("UserGuildSettings(0) missing; want the DM settings entry")
	}
	if p := s.SettingsProto(); p.GetStatus().GetStatus().GetValue() != "dnd" || p.GetVersions().GetClientVersion() != 14 {
		t.Errorf("SettingsProto() = %v", p)
	}
	if v, ok := s.ReadyField("country_code"); !ok || string(v) != `"SK"` {
		t.Errorf("ReadyField(country_code) = %s, %v", v, ok)
	}
	if vs := s.VoiceStates(1000); len(vs) != 1 || vs[0].UserID != 300 {
		t.Errorf("VoiceStates(1000) = %+v", vs)
	}
	if !s.IsBotDM(5000) || s.IsBotDM(5001) || s.IsBotDM(2001) {
		t.Errorf("IsBotDM(5000, 5001, 2001) = %v, %v, %v; want true, false, false", s.IsBotDM(5000), s.IsBotDM(5001), s.IsBotDM(2001))
	}
}

func TestBotDMNeedsOneKnownBotRecipient(t *testing.T) {
	s := newReady(t)
	for _, tc := range []struct {
		recipients string
		bot        bool
	}{
		{`["100","400"]`, true},
		{`["400","200"]`, false},
		{`["400","999"]`, false},
		{`["999"]`, false},
		{`["100"]`, false},
		{`[]`, false},
	} {
		apply(t, s, "CHANNEL_CREATE", `{"id":"6010","type":1,"recipient_ids":`+tc.recipients+`}`)
		if got := s.IsBotDM(6010); got != tc.bot {
			t.Errorf("IsBotDM with %s = %t, want %t", tc.recipients, got, tc.bot)
		}
	}
	apply(t, s, "CHANNEL_CREATE", `{"id":"6011","type":1,"recipients":[{"id":"701","username":"helper","bot":true}]}`)
	if !s.IsBotDM(6011) {
		t.Error("new DM with an inline bot user was treated as a human DM")
	}
	apply(t, s, "USER_UPDATE", `{"id":"701","system":true}`)
	if scope, ok := s.ChannelScope(6011); !ok || !scope.SystemDM || scope.BotDM || s.IsBotDM(6011) {
		t.Fatalf("official notice inherited bot access: %+v", scope)
	}
	apply(t, s, "CHANNEL_UPDATE", `{"id":"6011","type":3,"recipient_ids":["701","400"]}`)
	if scope, ok := s.ChannelScope(6011); !ok || scope.SystemDM || scope.BotDM {
		t.Fatalf("group classified as a single recipient: %+v", scope)
	}
}

func TestAccessorsReturnCopies(t *testing.T) {
	s := newReady(t)
	m, _ := s.Member(1000, 300)
	m.Roles[0] = 9
	m.Raw[0] = 'X'
	again, _ := s.Member(1000, 300)
	if again.Roles[0] != 1001 || again.Raw[0] != '{' {
		t.Errorf("Member() shares memory with the cache: %v %q", again.Roles, again.Raw[:1])
	}
}

func TestPartialUpdates(t *testing.T) {
	s := newReady(t)

	apply(t, s, "CHANNEL_UPDATE", `{"id":"2001","type":0,"guild_id":"1000","name":"renamed","position":0,"permission_overwrites":[]}`)
	ch, _ := s.Channel(2001)
	if *ch.Name != "renamed" || ch.Topic == nil || *ch.Topic != "hello" || !strings.Contains(string(ch.Raw), "x_unmodelled") {
		t.Errorf("after CHANNEL_UPDATE channel = %s", ch.Raw)
	}

	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"1000","user":{"id":"300","username":"bobby","global_name":"Bob"},"roles":["1001","1002"],"nick":"B"}`)
	m, _ := s.Member(1000, 300)
	if *m.Nick != "B" || len(m.Roles) != 2 || m.JoinedAt == nil || m.User.Username != "bobby" {
		t.Errorf("after GUILD_MEMBER_UPDATE member = %s user = %+v", m.Raw, m.User)
	}
	if strings.Contains(string(m.Raw), `"user"`) || strings.Contains(string(m.Raw), "guild_id") {
		t.Errorf("cached member keeps user or guild_id: %s", m.Raw)
	}

	apply(t, s, "PRESENCE_UPDATE", `{"user":{"id":"300","username":"bob3"},"guild_id":"1000","status":"offline","activities":[],"client_status":{}}`)
	if _, ok := s.Presence(300); ok {
		t.Error("Presence(300) still present after offline update")
	}
	if u, _ := s.User(300); u.Username != "bob3" || u.GlobalName == nil {
		t.Errorf("PRESENCE_UPDATE user patch = %+v; want username bob3 and kept global_name", u)
	}

	apply(t, s, "GUILD_UPDATE", `{"id":"1000","name":"Renamed Guild","owner_id":"200","features":[],"mfa_level":0,"premium_subscription_count":3}`)
	g, _ := s.Guild(1000)
	if g.Name != "Renamed Guild" || g.AFKTimeout != 300 || g.PremiumSubscriptionCount != 3 || len(s.Roles(1000)) != 3 {
		t.Errorf("after GUILD_UPDATE guild = %+v roles = %d", g, len(s.Roles(1000)))
	}

	apply(t, s, "GUILD_ROLE_UPDATE", `{"guild_id":"1000","role":{"id":"1001","name":"Moderator","color":1,"hoist":true,"position":2,"permissions":"8194","managed":false,"mentionable":true}}`)
	if r := s.Roles(1000); r[1].Name != "Moderator" {
		t.Errorf("after GUILD_ROLE_UPDATE roles[1] = %+v", r[1])
	}

	apply(t, s, "RELATIONSHIP_UPDATE", `{"id":"200","type":1,"nickname":"Al"}`)
	if rels := s.Relationships(); rels[0].Nickname == nil || *rels[0].Nickname != "Al" || rels[0].Since != nil {
		t.Errorf("after RELATIONSHIP_UPDATE = %s", rels[0].Raw)
	}

	apply(t, s, "USER_GUILD_SETTINGS_UPDATE", `{"guild_id":"1000","muted":true,"version":4}`)
	if gs, _ := s.UserGuildSettings(1000); !gs.Muted || !gs.SuppressEveryone || len(gs.ChannelOverrides) != 0 {
		t.Errorf("after USER_GUILD_SETTINGS_UPDATE = %s", gs.Raw)
	}

	partial, err := settingsproto.Encode(&settingsproto.PreloadedUserSettings{
		Localization: &settingsproto.LocalizationSettings{Locale: wrapperspb.String("sk")},
	})
	if err != nil {
		t.Fatal(err)
	}
	apply(t, s, "USER_SETTINGS_PROTO_UPDATE", `{"settings":{"type":1,"proto":"`+partial+`"},"partial":true}`)
	if p := s.SettingsProto(); p.GetLocalization().GetLocale().GetValue() != "sk" || p.GetStatus().GetStatus().GetValue() != "dnd" {
		t.Errorf("partial settings update = %v", p)
	}
}

func TestPrivatePinUpdates(t *testing.T) {
	s := newReady(t)
	apply(t, s, "USER_GUILD_SETTINGS_UPDATE", `{"guild_id":null,"version":"10000000000","channel_overrides":[{"channel_id":"4000","flags":2048}]}`)
	apply(t, s, "USER_GUILD_SETTINGS_UPDATE", `{"guild_id":null,"version":"9999999999"}`)
	if gs, ok := s.UserGuildSettings(0); !ok || len(gs.ChannelOverrides) != 1 || gs.ChannelOverrides[0].Flags != 2048 {
		t.Errorf("stale update changed private pins: %s", gs.Raw)
	}
	apply(t, s, "USER_GUILD_SETTINGS_UPDATE", `{"guild_id":null,"version":"10000000001"}`)
	if gs, ok := s.UserGuildSettings(0); !ok || len(gs.ChannelOverrides) != 0 {
		t.Errorf("full update kept private pins: %s", gs.Raw)
	}
	if gs, _ := s.UserGuildSettings(1000); len(gs.ChannelOverrides) != 1 {
		t.Errorf("private update changed server settings: %s", gs.Raw)
	}
}

func TestPrivatePinsAcrossPartialReady(t *testing.T) {
	s := newReady(t)
	apply(t, s, "USER_GUILD_SETTINGS_UPDATE", `{"guild_id":null,"version":"10000000000","muted":true,
		"channel_overrides":[{"channel_id":"4000","flags":2048}]}`)
	apply(t, s, "READY", `{"user":{"id":"100"},"user_guild_settings":{"partial":true,"version":"9999999999",
		"entries":[{"guild_id":null,"version":"9999999999"}]}}`)
	if gs, ok := s.UserGuildSettings(0); !ok || len(gs.ChannelOverrides) != 1 || gs.ChannelOverrides[0].Flags != 2048 {
		t.Fatalf("older reconnect dropped the pin: %s", gs.Raw)
	}
	apply(t, s, "READY", `{"user":{"id":"100"},"user_guild_settings":{"partial":true,
		"entries":[{"guild_id":null,"version":"10000000001"}]}}`)
	if gs, ok := s.UserGuildSettings(0); !ok || !gs.Muted || len(gs.ChannelOverrides) != 0 {
		t.Errorf("newer reconnect should clear pins but keep mute: %s", gs.Raw)
	}
	apply(t, s, "READY", `{"user":{"id":"200"},"user_guild_settings":{"partial":true,"entries":[]}}`)
	if _, ok := s.UserGuildSettings(0); ok {
		t.Error("new account kept the previous account's private settings")
	}
}

func TestSettingsPatchPreservesSectionFields(t *testing.T) {
	s := newReady(t)
	s.settings.Localization = &settingsproto.LocalizationSettings{
		Locale: wrapperspb.String("en-US"), TimezoneOffset: wrapperspb.Int32(60), TimezoneName: wrapperspb.String("Europe/Bratislava"),
	}
	s.settings.Localization.ProtoReflect().SetUnknown([]byte{0xa0, 0x06, 0x01})
	s.settings.Appearance = &settingsproto.AppearanceSettings{
		DeveloperMode: true, DarkSidebar: true, TimestampHourCycle: settingsproto.TimestampHourCycle_H23,
	}
	before := s.SettingsProto()
	edit := `{"localization":{"locale":"sk"},"appearance":{"developerMode":false,"timestamp_hour_cycle":0}}`
	encoded, err := s.SettingsPatch(settingsproto.TypePreloadedUserSettings, json.RawMessage(edit))
	if err != nil {
		t.Fatal(err)
	}
	got, err := settingsproto.DecodePreloaded(encoded)
	if err != nil {
		t.Fatal(err)
	}
	want := &settingsproto.PreloadedUserSettings{
		Localization: proto.CloneOf(before.Localization),
		Appearance:   &settingsproto.AppearanceSettings{DarkSidebar: true},
	}
	want.Localization.Locale = wrapperspb.String("sk")
	if !proto.Equal(got, want) {
		t.Errorf("settings patch = %v; want %v", got, want)
	}
	if !proto.Equal(s.SettingsProto(), before) {
		t.Error("encoding the patch changed cached settings")
	}
}

func TestCameraBackgroundPatchReplacesOneof(t *testing.T) {
	s := newReady(t)
	s.settings.VoiceAndVideo = &settingsproto.VoiceAndVideoSettings{AlwaysPreviewVideo: wrapperspb.Bool(true)}
	for _, tc := range []struct {
		edit string
		want string
	}{
		{`{"customAsset":{"id":"7","assetHash":"a_abc"},"presetOption":null,"blur":null}`, "custom_asset"},
		{`{"blur":{"useBlur":true},"presetOption":null,"customAsset":null}`, "blur"},
		{`{"blur":null,"presetOption":0,"customAsset":null}`, "preset_option"},
		{`{"blur":null,"presetOption":null,"customAsset":null}`, ""},
	} {
		encoded, err := s.SettingsPatch(1, json.RawMessage(`{"voiceAndVideo":`+tc.edit+`}`))
		if err != nil {
			t.Fatal(err)
		}
		got, err := settingsproto.DecodePreloaded(encoded)
		if err != nil {
			t.Fatal(err)
		}
		message := got.VoiceAndVideo.ProtoReflect()
		var selected string
		if field := message.WhichOneof(message.Descriptor().Oneofs().ByName("video_background_filter_desktop")); field != nil {
			selected = string(field.Name())
		}
		if selected != tc.want || !got.VoiceAndVideo.GetAlwaysPreviewVideo().GetValue() {
			t.Fatalf("%s: selected %q, got %v", tc.edit, selected, got.VoiceAndVideo)
		}
		s.settings.VoiceAndVideo = got.VoiceAndVideo
	}
}
func TestSettingsPatchReplacesGIFCollections(t *testing.T) {
	s := New()
	before := &settingsproto.FrecencyUserSettings{FavoriteGifs: &settingsproto.FavoriteGIFs{
		Gifs:        map[string]*settingsproto.FavoriteGIF{"old": {Width: 42}},
		Categories:  []*settingsproto.GIFCategory{{Id: "old"}},
		HideTooltip: true,
	}}
	s.SetFrecencySettings(before)
	for _, tc := range []struct {
		edit string
		want *settingsproto.FavoriteGIFs
	}{
		{`{"favoriteGifs":{"gifs":{"new":{"width":12}},"categories":[]}}`, &settingsproto.FavoriteGIFs{
			Gifs: map[string]*settingsproto.FavoriteGIF{"new": {Width: 12}}, HideTooltip: true,
		}},
		{`{"favorite_gifs":{"gifs":{},"categories":[{"id":"new"}]}}`, &settingsproto.FavoriteGIFs{
			Categories: []*settingsproto.GIFCategory{{Id: "new"}}, HideTooltip: true,
		}},
	} {
		encoded, err := s.SettingsPatch(settingsproto.TypeFrecencyUserSettings, json.RawMessage(tc.edit))
		if err != nil {
			t.Fatal(err)
		}
		got, err := settingsproto.DecodeFrecency(encoded)
		if err != nil {
			t.Fatal(err)
		}
		if !proto.Equal(got.FavoriteGifs, tc.want) {
			t.Errorf("patch %s = %v; want %v", tc.edit, got.FavoriteGifs, tc.want)
		}
	}
	if !proto.Equal(s.FrecencySettings(), before) {
		t.Error("encoding the patch changed cached GIFs")
	}
}

func TestEphemeralMessageIsolation(t *testing.T) {
	s := newReady(t)
	s.SetMessageLimit(1)
	apply(t, s, "MESSAGE_CREATE", `{"id":"7000","channel_id":"2001","author":{"id":"300"},"content":"shared"}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"7001","channel_id":"2001","author":{"id":"400"},"flags":"4294967488","mentions":[{"id":"100"}],"content":"private reply"}`)
	apply(t, s, "MESSAGE_UPDATE", `{"id":"7001","channel_id":"2001","flags":64,"content":"private result"}`)
	if m, ok := s.MessageJSON(2001, 7001); !ok || !strings.Contains(string(m), "private result") {
		t.Fatalf("local inspection got %s", m)
	}
	if ch, _ := s.Channel(2001); ch.LastMessageID == nil || *ch.LastMessageID != 7000 {
		t.Fatal("private reply moved the channel cursor")
	}
	if rs, _ := s.ReadState(2001); rs.MentionCount != 0 {
		t.Errorf("private reply counted as a mention: %v", rs)
	}
	if msgs := s.Messages(2001, 1); len(msgs) != 1 || msgs[0].ID != 7000 {
		t.Errorf("private reply displaced history: %v", msgs)
	}
	snap, err := s.Snapshot()
	if err != nil || strings.Contains(string(snap), "private result") || !strings.Contains(string(snap), `"shared"`) {
		t.Fatalf("snapshot did not isolate history: %v", err)
	}
	if err := s.Apply("READY", readyFixture(t)); err != nil {
		t.Fatal(err)
	}
	if _, ok := s.MessageJSON(2001, 7001); ok {
		t.Fatal("private result survived READY")
	}
	if _, ok := s.MessageJSON(2001, 7000); !ok {
		t.Fatal("shared history lost on READY")
	}
}

func TestEphemeralMessageEviction(t *testing.T) {
	s := newReady(t)
	for id := snowflake.ID(7000); id <= 7050; id++ {
		apply(t, s, "MESSAGE_CREATE", `{"id":"`+id.String()+`","channel_id":"2001","author":{"id":"400"},"flags":64}`)
	}
	apply(t, s, "MESSAGE_DELETE", `{"id":"7020","channel_id":"2001"}`)
	apply(t, s, "MESSAGE_DELETE_BULK", `{"ids":["7021","7022"],"channel_id":"2001"}`)
	for _, id := range []snowflake.ID{7000, 7020, 7021, 7022} {
		if _, ok := s.MessageJSON(2001, id); ok {
			t.Errorf("retained private message %s", id)
		}
	}
	for _, id := range []snowflake.ID{7001, 7050} {
		if _, ok := s.MessageJSON(2001, id); !ok {
			t.Errorf("lost private message %s", id)
		}
	}
}

func TestMessages(t *testing.T) {
	s := newReady(t)
	apply(t, s, "MESSAGE_CREATE", `{"id":"7000","channel_id":"2001","guild_id":"1000","author":{"id":"300","username":"bob"},"member":{"roles":["1001"],"nick":"Bobster","joined_at":"2023-06-01T00:00:00+00:00"},"content":"hi <@100>","timestamp":"2024-12-15T10:00:00+00:00","edited_timestamp":null,"mentions":[{"id":"100","username":"me"}],"mention_roles":[],"attachments":[],"embeds":[],"type":0,"flags":0,"tts":false,"mention_everyone":false,"pinned":false,"nonce":"123"}`)
	apply(t, s, "MESSAGE_UPDATE", `{"id":"7000","channel_id":"2001","guild_id":"1000","content":"edited","edited_timestamp":"2024-12-15T10:01:00+00:00"}`)
	msgs := s.Messages(2001, 10)
	if len(msgs) != 1 || msgs[0].Content != "edited" || msgs[0].Author == nil || msgs[0].Author.ID != 300 || msgs[0].EditedTimestamp == nil {
		t.Fatalf("Messages(2001) = %+v", msgs)
	}
	if m, _ := s.Member(1000, 300); *m.Nick != "Bobster" {
		t.Errorf("message member not cached, nick = %v", m.Nick)
	}
	if ch, _ := s.Channel(2001); *ch.LastMessageID != 7000 {
		t.Errorf("last_message_id = %v; want 7000", *ch.LastMessageID)
	}
	if rs, _ := s.ReadState(2001); rs.MentionCount != 1 {
		t.Errorf("mention_count = %d; want 1", rs.MentionCount)
	}

	react := `{"user_id":"%s","channel_id":"2001","message_id":"7000","emoji":{"id":null,"name":"👍"},"type":0,"burst":false}`
	apply(t, s, "MESSAGE_REACTION_ADD", strings.Replace(react, "%s", "100", 1))
	apply(t, s, "MESSAGE_REACTION_ADD", strings.Replace(react, "%s", "300", 1))
	r := s.Messages(2001, 1)[0].Reactions
	if len(r) != 1 || r[0].Count != 2 || !r[0].Me || r[0].CountDetails.Normal != 2 {
		t.Fatalf("reactions after two adds = %+v", r)
	}
	apply(t, s, "MESSAGE_REACTION_REMOVE", strings.Replace(react, "%s", "100", 1))
	apply(t, s, "MESSAGE_REACTION_REMOVE", strings.Replace(react, "%s", "300", 1))
	if r := s.Messages(2001, 1)[0].Reactions; len(r) != 0 {
		t.Errorf("reactions after removing both = %+v; want none", r)
	}

	apply(t, s, "MESSAGE_CREATE", `{"id":"7001","channel_id":"2001","guild_id":"1000","author":{"id":"100","username":"me"},"content":"mine","timestamp":"2024-12-15T10:02:00+00:00","mentions":[],"type":0}`)
	if rs, _ := s.ReadState(2001); rs.LastMessageID != 7001 || rs.MentionCount != 0 {
		t.Errorf("own message did not ack: %+v", rs)
	}

	apply(t, s, "MESSAGE_DELETE", `{"id":"7000","channel_id":"2001","guild_id":"1000"}`)
	if got := s.Messages(2001, 0); len(got) != 1 || got[0].ID != 7001 {
		t.Errorf("Messages after delete = %v", got)
	}
}

func TestMessageCacheBound(t *testing.T) {
	s := newReady(t)
	s.SetMessageLimit(3)
	var page []string
	for i := range 5 {
		page = append(page, `{"id":"`+snowflake.ID(8000+i).String()+`","author":{"id":"200","username":"alice"},"content":"x","timestamp":"2024-12-15T10:00:00+00:00","type":0}`)
	}
	if err := s.PutMessages(5000, json.RawMessage("["+strings.Join(page, ",")+"]")); err != nil {
		t.Fatal(err)
	}
	got := s.Messages(5000, 0)
	if len(got) != 3 || got[0].ID != 8004 || got[2].ID != 8002 || got[0].ChannelID != 5000 {
		t.Errorf("Messages(5000) = %v; want 8004, 8003, 8002", got)
	}
}

func TestPermissions(t *testing.T) {
	s := newReady(t)
	const (
		view = types.PermViewChannel
		send = types.PermSendMessages
	)
	tests := []struct {
		name          string
		channel, user snowflake.ID
		has, lacks    types.Permissions
		exact         types.Permissions
	}{
		{name: "owner gets everything", channel: 2002, user: 200, exact: types.PermAll},
		{name: "administrator role", channel: 2002, user: 600, exact: types.PermAll},
		{name: "everyone overwrite hides channel", channel: 2002, user: 100, lacks: view},
		{name: "role overwrite shows channel", channel: 2002, user: 300, has: view | types.PermManageMessages | types.PermKickMembers},
		{name: "everyone overwrite denies send", channel: 2003, user: 100, has: view, lacks: send},
		{name: "member overwrite allows send", channel: 2003, user: 300, has: view | send},
		{name: "timeout keeps view and history only", channel: 2001, user: 500, exact: types.PermTimeoutMask},
		{name: "thread without send in threads", channel: 3000, user: 100, has: view, lacks: send},
		{name: "unknown member gets everyone", channel: 2001, user: 999, exact: 68608},
		{name: "dm has no guild permissions", channel: 5000, user: 100, exact: 0},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := s.Permissions(1000, tc.channel, tc.user)
			if tc.exact != 0 || (tc.has == 0 && tc.lacks == 0) {
				if got != tc.exact {
					t.Fatalf("Permissions(%d, %d) = %d; want %d", tc.channel, tc.user, got, tc.exact)
				}
				return
			}
			if !got.Has(tc.has) || got&tc.lacks != 0 {
				t.Fatalf("Permissions(%d, %d) = %d; want has %d, lacks %d", tc.channel, tc.user, got, tc.has, tc.lacks)
			}
		})
	}

	if got := s.Permissions(1000, 0, 300); got != 68608|8194 {
		t.Errorf("guild-level Permissions(300) = %d; want %d", got, 68608|8194)
	}

	apply(t, s, "GUILD_UPDATE", `{"id":"1000","name":"Test Guild","owner_id":"200","features":[],"mfa_level":1}`)
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"1000","user":{"id":"100","username":"me"},"roles":["1001"]}`)
	if got := s.Permissions(1000, 0, 100); got.Has(types.PermKickMembers) || !got.Has(view) {
		t.Errorf("2FA guild, me without MFA: Permissions = %d; want KICK removed", got)
	}
	if got := s.Permissions(1000, 0, 300); !got.Has(types.PermKickMembers) {
		t.Errorf("2FA guild, other user: Permissions = %d; want KICK kept", got)
	}

	apply(t, s, "THREAD_UPDATE", `{"id":"3000","type":11,"guild_id":"1000","parent_id":"2001","thread_metadata":{"archived":false,"auto_archive_duration":1440,"locked":true}}`)
	apply(t, s, "GUILD_ROLE_UPDATE", `{"guild_id":"1000","role":{"id":"1000","name":"@everyone","position":0,"permissions":"274877975552","color":0,"hoist":false,"managed":false,"mentionable":false}}`)
	if got := s.Permissions(1000, 3000, 999); got.Has(send) {
		t.Errorf("locked thread: Permissions = %d; want no SEND_MESSAGES", got)
	}
}

func TestAccountVerificationFollowsAddress(t *testing.T) {
	s := newReady(t)
	apply(t, s, "USER_UPDATE", `{"id":"100","email":"a@example.invalid","verified":true}`)
	apply(t, s, "USER_UPDATE", `{"id":"100","email":"a@example.invalid"}`)
	if me, _ := s.Me(); !me.Verified {
		t.Fatal("an unchanged address lost verification")
	}
	apply(t, s, "USER_UPDATE", `{"id":"100","email":"b@example.invalid"}`)
	apply(t, s, "USER_UPDATE", `{"id":"100","username":"updated"}`)
	if me, _ := s.Me(); me.Verified || me.Email == nil || *me.Email != "b@example.invalid" {
		t.Fatal("an address inherited verification through the cached user")
	}
	apply(t, s, "USER_UPDATE", `{"id":"100","email":"c@example.invalid","verified":true}`)
	if me, _ := s.Me(); !me.Verified {
		t.Fatal("the explicit verification of a new address was lost")
	}
}

func TestPublicSelfRecordsCannotChangeAccountAccess(t *testing.T) {
	s := newReady(t)
	const old = `{"id":"100","username":"old","mfa_enabled":true,"nsfw_allowed":true,"premium_type":2}`
	apply(t, s, "USER_UPDATE", `{"id":"100","nsfw_allowed":false}`)
	apply(t, s, "GUILD_UPDATE", `{"id":"1000","mfa_level":1}`)
	apply(t, s, "CHANNEL_CREATE", `{"id":"2099","type":0,"guild_id":"1000","nsfw":true}`)
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"1000","user":`+old+`,"roles":["1001"]}`)

	check := func(s *State, name string, allowed bool) {
		t.Helper()
		me, ok := s.Me()
		user, cached := s.User(100)
		if !ok || !cached || me.Username != name || me.MFAEnabled != allowed || me.PremiumType != 0 || !reflect.DeepEqual(me, user) {
			t.Fatalf("unexpected account: name=%q MFA=%t premium=%d cached name=%q", me.Username, me.MFAEnabled, me.PremiumType, user.Username)
		}
		if s.Permissions(1000, 0, 100).Has(types.PermKickMembers) != allowed {
			t.Fatalf("moderation permission should follow MFA=%t", allowed)
		}
		if scope, ok := s.ChannelScope(2099); !ok || scope.ViewDenied == allowed {
			t.Fatalf("age-restricted channel: found=%t denied=%t, want access=%t", ok, scope.ViewDenied, allowed)
		}
	}
	check(s, "me", false)
	if err := s.PutMessages(2001, json.RawMessage(`[{"id":"9010","channel_id":"2001","author":`+old+`}]`)); err != nil {
		t.Fatal(err)
	}
	apply(t, s, "MESSAGE_CREATE", `{"id":"9011","channel_id":"2001","author":{"id":"200","username":"new"},"mentions":[`+old+`]}`)
	check(s, "me", false)
	if other, ok := s.User(200); !ok || other.Username != "new" {
		t.Fatal("message author did not refresh the other user")
	}
	apply(t, s, "PRESENCE_UPDATE", `{"status":"online","user":`+old+`}`)
	check(s, "old", false)
	apply(t, s, "USER_UPDATE", `{"id":"100","username":"current","mfa_enabled":true,"nsfw_allowed":true}`)
	check(s, "current", true)
	apply(t, s, "USER_UPDATE", `{"id":"100","mfa_enabled":false,"nsfw_allowed":false}`)
	snapshot, err := s.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	restored := New()
	if err := restored.Apply("READY", snapshot); err != nil {
		t.Fatal(err)
	}
	check(restored, "current", false)
}

func TestGuestAndLurkerPermissionMasks(t *testing.T) {
	s := newReady(t)
	apply(t, s, "GUILD_UPDATE", `{"id":"1000","joined_at":null}`)
	apply(t, s, "GUILD_ROLE_UPDATE", `{"guild_id":"1000","role":{"id":"1000","name":"@everyone","permissions":"1117216","position":0}}`)
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"1000","user":{"id":"100"},"roles":[],"flags":16,"pending":false}`)
	got := s.Permissions(1000, 2001, 100)
	if !got.Has(types.PermViewChannel | types.PermSendMessages | types.PermConnect) {
		t.Fatalf("guest Permissions = %d; want view, send and connect", got)
	}
	if got&(types.PermManageGuild|types.PermReadMessageHistory) != 0 {
		t.Fatalf("guest Permissions = %d; want guest-only permissions", got)
	}
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"1000","user":{"id":"100"},"roles":[],"flags":0,"pending":false}`)
	if got := s.Permissions(1000, 2001, 100); got != types.PermLurkerMask {
		t.Fatalf("lurker Permissions = %d; want %d", got, types.PermLurkerMask)
	}
	apply(t, s, "GUILD_MEMBER_UPDATE", `{"guild_id":"1000","user":{"id":"100"},"roles":[],"flags":16,"pending":true}`)
	if got := s.Permissions(1000, 2001, 100); got.Has(types.PermSendMessages) {
		t.Fatalf("pending guest Permissions = %d; want no send permission", got)
	}
}

func TestVisibility(t *testing.T) {
	s := newReady(t)
	cases := []struct {
		channel, user snowflake.ID
		want          bool
	}{
		{2002, 100, false},
		{2002, 300, true},
		{2001, 100, true},
		{5000, 400, true},
		{5000, 300, false},
		{5001, 300, true},
	}
	for _, c := range cases {
		if got := s.CanView(c.channel, c.user); got != c.want {
			t.Errorf("CanView(%d, %d) = %v; want %v", c.channel, c.user, got, c.want)
		}
	}
	for ch, want := range map[snowflake.ID]bool{2001: true, 2002: false, 3000: true, 5000: false} {
		if got := s.IsPublic(ch); got != want {
			t.Errorf("IsPublic(%d) = %v; want %v", ch, got, want)
		}
	}
	if got := s.MemberListID(2001); got != "everyone" {
		t.Errorf("MemberListID(2001) = %q; want everyone", got)
	}
	if got := s.MemberListID(2002); got != "1914735194" {
		t.Errorf("MemberListID(2002) = %q; want 1914735194", got)
	}
}

func TestMurmur3(t *testing.T) {
	for in, want := range map[string]uint32{"": 0, "a": 1009084850, "ab": 2613040991, "abc": 3017643002, "abcd": 1139631978, "hello": 613153351} {
		if got := murmur3([]byte(in)); got != want {
			t.Errorf("murmur3(%q) = %d; want %d", in, got, want)
		}
	}
}

func TestMemberListOps(t *testing.T) {
	s := newReady(t)
	member := func(uid, status string) string {
		return `{"member":{"user":{"id":"` + uid + `","username":"u` + uid + `"},"roles":[],"joined_at":"2023-01-01T00:00:00+00:00","presence":{"user":{"id":"` + uid + `"},"status":"` + status + `","activities":[],"client_status":{"desktop":"` + status + `"}}}}`
	}
	sync := `{"guild_id":"1000","id":"everyone","member_count":6,"online_count":3,
		"groups":[{"id":"online","count":2},{"id":"offline","count":1}],
		"ops":[{"op":"SYNC","range":[0,99],"items":[{"group":{"id":"online","count":2}},` + member("200", "online") + `,` + member("700", "dnd") + `,{"group":{"id":"offline","count":1}},` + member("500", "offline") + `]}]}`
	apply(t, s, "GUILD_MEMBER_LIST_UPDATE", sync)
	l, ok := s.MemberList(1000, "everyone")
	if !ok || len(l.Rows) != 5 || l.OnlineCount != 3 || len(l.Groups) != 2 {
		t.Fatalf("after SYNC list = %+v", l)
	}
	if _, ok := s.Member(1000, 700); !ok {
		t.Error("SYNC did not cache member 700")
	}
	if p, ok := s.Presence(700); !ok || p.Status != types.StatusDND {
		t.Errorf("SYNC did not cache presence 700: %+v", p)
	}

	apply(t, s, "GUILD_MEMBER_LIST_UPDATE", `{"guild_id":"1000","id":"everyone","member_count":7,"online_count":4,
		"groups":[{"id":"online","count":3},{"id":"offline","count":1}],
		"ops":[{"op":"INSERT","index":2,"item":`+member("600", "online")+`}]}`)
	l, _ = s.MemberList(1000, "everyone")
	if len(l.Rows) != 6 || !strings.Contains(string(l.Rows[2]), `"600"`) || !strings.Contains(string(l.Rows[3]), `"700"`) {
		t.Fatalf("after INSERT rows = %s", l.Rows)
	}

	apply(t, s, "GUILD_MEMBER_LIST_UPDATE", `{"guild_id":"1000","id":"everyone","member_count":7,"online_count":4,
		"groups":[{"id":"online","count":3},{"id":"offline","count":1}],
		"ops":[{"op":"UPDATE","index":1,"item":`+member("200", "idle")+`}]}`)
	if p, _ := s.Presence(200); p.Status != types.StatusIdle {
		t.Errorf("UPDATE presence = %q; want idle", p.Status)
	}

	apply(t, s, "GUILD_MEMBER_LIST_UPDATE", `{"guild_id":"1000","id":"everyone","member_count":6,"online_count":3,
		"groups":[{"id":"online","count":2},{"id":"offline","count":1}],
		"ops":[{"op":"DELETE","index":2}]}`)
	l, _ = s.MemberList(1000, "everyone")
	if len(l.Rows) != 5 || !strings.Contains(string(l.Rows[2]), `"700"`) {
		t.Fatalf("after DELETE rows = %s", l.Rows)
	}

	apply(t, s, "GUILD_MEMBER_LIST_UPDATE", `{"guild_id":"1000","id":"everyone","member_count":6,"online_count":3,
		"groups":[{"id":"online","count":2},{"id":"offline","count":1}],
		"ops":[{"op":"INVALIDATE","range":[0,99]}]}`)
	l, _ = s.MemberList(1000, "everyone")
	for i, r := range l.Rows {
		if r != nil {
			t.Errorf("after INVALIDATE row %d = %s; want empty", i, r)
		}
	}
}

func TestScheduledEventExceptions(t *testing.T) {
	s := newReady(t)
	const sibling = `{"id":"21","guild_id":"1000","name":"Other"}`
	const first = `{"guild_id":"1000","event_id":"20","event_exception_id":"30","is_canceled":true}`
	const second = `{"guild_id":"1000","event_id":"20","event_exception_id":"31","is_canceled":true}`
	const moved = `{"guild_id":"1000","event_id":"20","event_exception_id":"30","is_canceled":false,"scheduled_start_time":"2027-01-03T10:00:00Z","extra":42}`
	apply(t, s, "GUILD_SCHEDULED_EVENT_CREATE", sibling)
	apply(t, s, "GUILD_SCHEDULED_EVENT_CREATE", `{"id":"20","guild_id":"1000","recurrence_rule":{"frequency":2},"extra":"keep"}`)

	check := func(state *State, want string) {
		t.Helper()
		raw, ok := state.ScheduledEventJSON(1000, 20)
		if !ok {
			t.Fatal("missing scheduled event")
		}
		event, err := parseObj(raw)
		if err != nil {
			t.Fatal(err)
		}
		if got := string(event["guild_scheduled_event_exceptions"]); got != want {
			t.Fatalf("exceptions = %s, want %s", got, want)
		}
		if event.str("extra") != "keep" || string(event["recurrence_rule"]) != `{"frequency":2}` {
			t.Fatalf("lost event fields: %s", raw)
		}
		if other, ok := state.ScheduledEventJSON(1000, 21); !ok || string(other) != sibling {
			t.Fatalf("unrelated event changed: %s", other)
		}
	}

	const create = "GUILD_SCHEDULED_EVENT_EXCEPTION_CREATE"
	const update = "GUILD_SCHEDULED_EVENT_EXCEPTION_UPDATE"
	const remove = "GUILD_SCHEDULED_EVENT_EXCEPTION_DELETE"
	apply(t, s, create, first)
	apply(t, s, create, first)
	check(s, `[`+first+`]`)
	apply(t, s, create, second)
	apply(t, s, update, moved)
	apply(t, s, update, moved)
	apply(t, s, remove, `{"guild_id":"1100","event_id":"20","event_exception_id":"30"}`)
	apply(t, s, remove, `{"guild_id":"1000","event_id":"22","event_exception_id":"30"}`)
	check(s, `[`+moved+`,`+second+`]`)

	snap, err := s.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	restored := New()
	if err := restored.Apply("READY", snap); err != nil {
		t.Fatal(err)
	}
	check(restored, `[`+moved+`,`+second+`]`)
	for range 2 {
		apply(t, restored, remove, `{"guild_id":"1000","event_id":"20","event_exception_id":"30"}`)
	}
	check(restored, `[`+second+`]`)
	apply(t, restored, remove, second)
	check(restored, `[]`)
}

func TestGuildLifecycle(t *testing.T) {
	s := newReady(t)
	apply(t, s, "GUILD_CREATE", `{"id":"1100","data_mode":"full","joined_at":"2024-01-01T00:00:00+00:00","member_count":2,
		"properties":{"id":"1100","name":"Back","owner_id":"100","features":[]},
		"roles":[{"id":"1100","name":"@everyone","position":0,"permissions":"1024","color":0,"hoist":false,"managed":false,"mentionable":false}],
		"channels":[{"id":"2100","type":0,"name":"c","position":0,"permission_overwrites":[]}],
		"threads":[],"emojis":[],"stickers":[],"members":[{"user":{"id":"500","username":"carol"},"roles":[]}],
		"presences":[],"voice_states":[],"guild_scheduled_events":[],"stage_instances":[]}`)
	g, ok := s.Guild(1100)
	if !ok || g.Unavailable || g.Name != "Back" {
		t.Fatalf("Guild(1100) after GUILD_CREATE = %+v", g)
	}
	if ch, ok := s.Channel(2100); !ok || ch.GuildID != 1100 {
		t.Errorf("Channel(2100) = %+v, %v", ch, ok)
	}
	if s.Permissions(1100, 2100, 100) != types.PermAll {
		t.Error("owner of new guild lacks permissions")
	}

	apply(t, s, "GUILD_DELETE", `{"id":"1000","unavailable":true}`)
	if g, _ := s.Guild(1000); !g.Unavailable || g.Name != "Test Guild" {
		t.Errorf("outage GUILD_DELETE dropped data: %+v", g)
	}
	apply(t, s, "GUILD_DELETE", `{"id":"1000"}`)
	if _, ok := s.Guild(1000); ok {
		t.Error("Guild(1000) still cached after leaving")
	}
	if _, ok := s.Channel(2001); ok {
		t.Error("Channel(2001) still cached after leaving its guild")
	}
	if len(s.Guilds()) != 1 {
		t.Errorf("len(Guilds()) = %d; want 1", len(s.Guilds()))
	}
}

func TestReadySupplemental(t *testing.T) {
	s := newReady(t)
	apply(t, s, "READY_SUPPLEMENTAL", `{"guilds":[{"id":"1000","voice_states":[],"activity_instances":[]},{"id":"1100"}],
		"merged_members":[[{"user_id":"400","roles":[]}],[]],
		"merged_presences":{"friends":[{"user_id":"200","status":"dnd","activities":[]}],"guilds":[[{"user_id":"400","status":"online","activities":[]}],[]]},
		"lazy_private_channels":[{"id":"5002","type":1,"recipient_ids":["500"],"last_message_id":"5002"}],
		"disclose":["pomelo"],"game_invites":[]}`)
	if _, ok := s.Member(1000, 400); !ok {
		t.Error("supplemental member 400 missing")
	}
	if p, _ := s.Presence(200); p.Status != types.StatusDND {
		t.Errorf("friend presence = %q; want dnd", p.Status)
	}
	if _, ok := s.Presence(300); ok {
		t.Error("Presence(300) survived READY_SUPPLEMENTAL; PresenceStore rebuilds presences there")
	}
	if vs := s.VoiceStates(1000); len(vs) != 0 {
		t.Errorf("voice states not replaced: %+v", vs)
	}
	if ch, ok := s.Channel(5002); !ok || len(ch.Recipients) != 1 {
		t.Errorf("lazy private channel = %+v, %v", ch, ok)
	}
}

func TestTyping(t *testing.T) {
	s := newReady(t)
	clock := s.now()
	s.now = func() time.Time { return clock }
	apply(t, s, "TYPING_START", `{"channel_id":"2001","guild_id":"1000","user_id":"300","timestamp":1734000000}`)
	if got := s.Typing(2001); len(got) != 1 || got[0] != 300 {
		t.Fatalf("Typing(2001) = %v", got)
	}
	clock = clock.Add(typingTimeout + 1)
	if got := s.Typing(2001); len(got) != 0 {
		t.Errorf("Typing(2001) after timeout = %v", got)
	}
}

func TestSnapshotRoundTrip(t *testing.T) {
	s := newReady(t)
	apply(t, s, "READY_SUPPLEMENTAL", `{"guilds":[{"id":"1000","voice_states":[{"user_id":"300","channel_id":"2004","session_id":"x","deaf":false,"mute":false,"self_deaf":false,"self_mute":false,"self_video":false,"suppress":false}]}],
		"merged_members":[[]],"merged_presences":{"friends":[{"user_id":"200","status":"online","activities":[]}],"guilds":[[{"user_id":"300","status":"idle","activities":[]}]]}}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"7000","channel_id":"2001","guild_id":"1000","author":{"id":"300","username":"bob"},"content":"hi","timestamp":"2024-12-15T10:00:00+00:00","mentions":[],"type":0}`)

	snap, err := s.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	var doc map[string]json.RawMessage
	if err := json.Unmarshal(snap, &doc); err != nil {
		t.Fatal(err)
	}
	for _, k := range []string{"user", "users", "guilds", "merged_members", "merged_presences", "private_channels", "relationships", "read_state", "user_guild_settings", "user_settings_proto", "session_id", "country_code", "auth", "sessions", "api_code_version", "notification_settings", CachedMessagesKey} {
		if _, ok := doc[k]; !ok {
			t.Errorf("Snapshot() lacks key %q", k)
		}
	}
	for _, key := range []string{"analytics_token", "resume_gateway_url"} {
		if _, ok := doc[key]; ok {
			t.Errorf("Snapshot exposed %s", key)
		}
	}
	if strings.Contains(string(doc["private_channels"]), `"recipients"`) {
		t.Error("private_channels carry recipients instead of recipient_ids")
	}

	s2 := New()
	if err := s2.Apply("READY", snap); err != nil {
		t.Fatalf("Apply(READY, snapshot) = %v", err)
	}
	snap2, err := s2.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	var a, b any
	if err := json.Unmarshal(snap, &a); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(snap2, &b); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(a, b) {
		t.Errorf("snapshot round trip differs:\n first: %s\nsecond: %s", snap, snap2)
	}
	if got := s2.Messages(2001, 0); len(got) != 1 || got[0].ID != 7000 {
		t.Errorf("round trip lost cached messages: %v", got)
	}
	if got := s2.Permissions(1000, 2002, 300); !got.Has(types.PermViewChannel) {
		t.Error("round trip lost permission data")
	}
}

func TestHistoryRevocation(t *testing.T) {
	s := New()
	const ready = `{"user":{"id":"1"},"guilds":[{"id":"100","properties":{"owner_id":"2"},
		"roles":[{"id":"100","permissions":"66560"}],"channels":[{"id":"110","type":16}],
		"threads":[{"id":"111","parent_id":"110","type":19}]}]}`
	apply(t, s, "READY", ready)
	store, err := s.BeginHistory(111)
	if err != nil {
		t.Fatal(err)
	}
	page := json.RawMessage(`[{"id":"9","channel_id":"111","content":"old"}]`)
	if err := store(page); err != nil {
		t.Fatal(err)
	}
	if _, ok := s.MessageJSON(111, 9); !ok {
		t.Fatal("authorized post was not cached")
	}
	late, err := s.BeginHistory(111)
	if err != nil {
		t.Fatal(err)
	}
	apply(t, s, "CHANNEL_UPDATE", `{"id":"110","permission_overwrites":[{"id":"1","type":1,"allow":"0","deny":"65536"}]}`)
	if _, err := s.BeginHistory(111); !errors.Is(err, context.Canceled) {
		t.Fatalf("read without parent history: %v", err)
	}
	apply(t, s, "MESSAGE_CREATE", `{"id":"10","channel_id":"111","author":{"id":"2"},"content":"live"}`)
	if ch, _ := s.Channel(111); ch.LastMessageID == nil || *ch.LastMessageID != 10 {
		t.Fatal("live message did not advance the post")
	}
	apply(t, s, "CHANNEL_UPDATE", `{"id":"110","permission_overwrites":[]}`)
	if err := late(page); !errors.Is(err, context.Canceled) || len(s.Messages(111, 0)) != 0 {
		t.Fatalf("restoring permission revived old history: %v", err)
	}
	reconnect, err := s.BeginHistory(111)
	if err != nil {
		t.Fatal(err)
	}
	apply(t, s, "READY", ready)
	if err := reconnect(page); !errors.Is(err, context.Canceled) {
		t.Fatalf("old history accepted after READY: %v", err)
	}
}

func TestReadyBoundToSelectedAccount(t *testing.T) {
	s := NewForAccount("100")
	if err := s.ApplyGateway("READY", readyFixture(t), 1); err != nil {
		t.Fatal(err)
	}
	wrong := json.RawMessage(`{"user":{"id":"200"},"private_channels":[{"id":"55","type":1}]}`)
	if err := s.ApplyGateway("READY", wrong, 2); err == nil {
		t.Fatal("accepted another user's READY")
	}
	if _, ok := s.Me(); ok {
		t.Fatal("a rejected login became visible")
	}
	if _, ok := s.Channel(55); ok {
		t.Fatal("a rejected login exposed its DMs")
	}
}

func TestReadyAccountChangeClearsCachedAccess(t *testing.T) {
	s := newReady(t)
	if err := s.PutMessages(2001, json.RawMessage(`[{"id":"9999","channel_id":"2001","content":"before"}]`)); err != nil {
		t.Fatal(err)
	}
	if got := s.Messages(2001, 0); len(got) != 1 || got[0].ID != 9999 {
		t.Fatalf("messages before account change = %v", got)
	}
	apply(t, s, "READY", `{"user":{"id":"200"},"guilds":[{
		"id":"1000","data_mode":"partial","properties":{"name":"Shared"},
		"channels":[{"id":"2001","type":0}]}],"read_state":{"partial":true,"entries":[]},
		"user_guild_settings":{"partial":true,"entries":[]}}`)
	if _, ok := s.Channel(2001); !ok {
		t.Fatal("shared channel missing")
	}
	if got := s.Messages(2001, 0); len(got) != 0 {
		t.Errorf("messages after account change = %v", got)
	}
	if _, ok := s.Channel(2002); ok {
		t.Error("channel inherited from previous account")
	}
	if _, ok := s.ReadState(2001); ok {
		t.Error("read state inherited from previous account")
	}
}

func TestPartialReadyGuild(t *testing.T) {
	s := newReady(t)
	second := `{"session_id":"new","user":{"id":"100","username":"me"},"users":[],
		"guilds":[{"id":"1000","data_mode":"partial","properties":null,"joined_at":"2024-03-01T10:00:00+00:00","member_count":7,
			"partial_updates":{"channels":[{"id":"2005","type":0,"name":"new","position":5,"permission_overwrites":[]}],"deleted_channel_ids":["2003"],
				"roles":[{"id":"1003","name":"New","position":1,"permissions":"0","color":0,"hoist":false,"managed":false,"mentionable":false}],"deleted_role_ids":["1001"]}}],
		"merged_members":[[{"user_id":"100","roles":[]}]],"private_channels":[],"relationships":[],
		"read_state":{"entries":[{"id":"2005","last_message_id":"0","mention_count":2}],"partial":true,"version":8}}`
	apply(t, s, "READY", second)
	g, ok := s.Guild(1000)
	if !ok || g.Name != "Test Guild" || g.MemberCount != 7 {
		t.Fatalf("partial guild = %+v, %v; want cached properties with new member_count", g, ok)
	}
	var ids []snowflake.ID
	for _, c := range s.Channels(1000) {
		ids = append(ids, c.ID)
	}
	if want := []snowflake.ID{2000, 2001, 2002, 2004, 2005}; !reflect.DeepEqual(ids, want) {
		t.Errorf("partial channels = %v; want %v", ids, want)
	}
	var roleIDs []snowflake.ID
	for _, r := range s.Roles(1000) {
		roleIDs = append(roleIDs, r.ID)
	}
	if want := []snowflake.ID{1002, 1003, 1000}; !reflect.DeepEqual(roleIDs, want) {
		t.Errorf("partial roles = %v; want %v", roleIDs, want)
	}
	if _, ok := s.ReadState(2001); !ok {
		t.Error("partial read_state dropped the previous entries")
	}
	if rs, _ := s.ReadState(2005); rs.MentionCount != 2 {
		t.Errorf("partial read_state entry = %+v", rs)
	}
}

func TestStringEncodedWideIntegers(t *testing.T) {
	fixture := string(readyFixture(t))
	for old, repl := range map[string]string{
		`"created_at": 1734000000000`: `"created_at": "1734000000000"`,
		`"public_flags": 65536`:       `"public_flags": "17592186044416"`,
		`"last_viewed": 3000`:         `"last_viewed": "4294967296"`,
		`"version": 7`:                `"version": "1734000000007"`,
		`"version": 3,`:               `"version": "1734000000003",`,
	} {
		if !strings.Contains(fixture, old) {
			t.Fatalf("fixture lacks %s", old)
		}
		fixture = strings.ReplaceAll(fixture, old, repl)
	}
	s := New()
	if err := s.Apply("READY", json.RawMessage(fixture)); err != nil {
		t.Fatalf("Apply(READY) = %v", err)
	}
	if p, _ := s.Presence(200); p.Activities[0].CreatedAt != 1734000000000 {
		t.Errorf("activity created_at = %d", p.Activities[0].CreatedAt)
	}
	if u, _ := s.User(400); u.PublicFlags != 1<<44 {
		t.Errorf("public_flags = %d", u.PublicFlags)
	}
	if rs, _ := s.ReadState(2001); rs.LastViewed == nil || *rs.LastViewed != 1<<32 {
		t.Errorf("last_viewed = %v", rs.LastViewed)
	}
	if gs, _ := s.UserGuildSettings(1000); gs.Version != 1734000000003 {
		t.Errorf("user guild settings version = %d", gs.Version)
	}
	apply(t, s, "MESSAGE_ACK", `{"channel_id":"2001","message_id":"2002","version":"1734000000099"}`)
	apply(t, s, "MESSAGE_CREATE", `{"id":"7000","channel_id":"2001","author":{"id":"300","username":"bob"},"content":"x","timestamp":"2024-12-15T10:00:00+00:00","type":0,"flags":"4294967296"}`)
	if m := s.Messages(2001, 1); len(m) != 1 || m[0].Flags != 1<<32 {
		t.Errorf("message flags = %+v", m)
	}
	snap, err := s.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		ReadState struct {
			Version int64 `json:"version"`
		} `json:"read_state"`
	}
	if err := json.Unmarshal(snap, &doc); err != nil || doc.ReadState.Version != 1734000000099 {
		t.Errorf("snapshot read_state version = %d, %v", doc.ReadState.Version, err)
	}
}
