package app

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/session"
	types "github.com/Wailscord/app/sdk/discord"
)

func channelActivityRPC(t *testing.T) *mainActivityRPC {
	t.Helper()
	sess, err := session.New(session.Options{Bus: &bus.Bus{}, DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	if err := sess.State().Apply("READY", json.RawMessage(`{
		"user":{"id":"1","username":"Me","public_flags":64,"flags":999,"email":"hidden","premium_type":2,"mfa_enabled":true,
			"avatar_decoration_data":{"asset":"arc","sku_id":"44","internal":"hidden"}},
		"users":[{"id":"2","username":"Player","public_flags":128,"flags":999,"email":"hidden","premium_type":2,
			"avatar_decoration_data":{"asset":"spark","sku_id":"43","internal":"hidden"}}],
		"guilds":[{"id":"10","owner_id":"1","channels":[{"id":"20","name":"game-room","type":0,"guild_id":"10"}],
			"roles":[{"id":"31","position":3,"color":1},{"id":"30","position":3,"color":2,"colors":{"primary_color":43981}},
				{"id":"32","position":4,"color":0}],
			"members":[{"user_id":"1","roles":["31","30","32"],"nick":"Host","bio":"hidden","flags":2,
				"joined_at":"2026-03-15T00:00:00Z","avatar_decoration_data":{"asset":"guild","sku_id":"45","internal":"hidden"}},
				{"user_id":"2","roles":[],"nick":"Ace"}]}]
	}`)); err != nil {
		t.Fatal(err)
	}
	var hosts paymentSDKHosts
	h := &mainActivityHost{account: 1, session: sess, sessionID: "hidden", app: mainActivityApplication{ID: 42},
		ctx: t.Context(), lease: testPaymentLease(&hosts, "test", func() bool { return true }),
		location: mainActivityLocation{channelID: 20, guildID: 10, instanceID: "gc:20:3", launchID: "3", locationID: "20"}}
	return &mainActivityRPC{host: h, ready: true, user: gameRPCUser{ID: 1}}
}

func TestMainActivityChannelRPC(t *testing.T) {
	r := channelActivityRPC(t)
	channel := mainActivityCommand{Command: "GET_CHANNEL", Args: json.RawMessage(`{"channel_id":"20"}`)}
	permissions := mainActivityCommand{Command: "GET_CHANNEL_PERMISSIONS"}
	deny := func(cmd mainActivityCommand) {
		t.Helper()
		if _, failed := r.execute(cmd).(mainActivityError); !failed {
			t.Fatalf("unexpected access to %s", cmd.Command)
		}
	}
	context, _ := json.Marshal(r.execute(mainActivityCommand{Command: "GET_CONTEXT"}))
	if string(context) != `{"launch":{},"platform":"desktop","surface":{"channel_id":"20","guild_id":"10","type":0}}` {
		t.Fatalf("unscoped launch: %s", context)
	}
	deny(channel)
	deny(permissions)
	deny(mainActivityCommand{Command: "GET_ACTIVITY_INSTANCE_CONNECTED_PARTICIPANTS"})
	r.expires = time.Now().Add(time.Hour)
	r.scopes = []string{"identify"}
	deny(channel)
	deny(permissions)
	r.scopes = append(r.scopes, "guilds")
	got, _ := json.Marshal(r.execute(channel))
	if !strings.Contains(string(got), `"name":"game-room"`) || strings.Contains(string(got), "hidden") {
		t.Fatalf("unexpected guild projection: %s", got)
	}
	deny(permissions)
	r.scopes = append(r.scopes, "guilds.members.read")
	if perms, ok := r.execute(permissions).(map[string]string); !ok || perms["permissions"] == "" {
		t.Fatal("associated channel permissions not available")
	}
	for _, cmd := range []mainActivityCommand{channel, permissions} {
		cmd.Args = json.RawMessage(`{"channel_id":"21"}`)
		deny(cmd)
	}
	r.host.location.guildID = 0
	deny(channel)
	deny(permissions)
	context, _ = json.Marshal(r.execute(mainActivityCommand{Command: "GET_CONTEXT"}))
	if strings.Contains(string(context), "guild_id") || !strings.Contains(string(context), `"channel_id":"20"`) {
		t.Fatalf("unsafe private context: %s", context)
	}
}

func TestMainActivityAppChannelReads(t *testing.T) {
	r := channelActivityRPC(t)
	r.host.location = mainActivityLocation{surface: appChannelSurface, guildID: 10, channelID: 21}
	apply := func(event, data string) {
		t.Helper()
		if err := r.host.session.State().Apply(event, json.RawMessage(data)); err != nil {
			t.Fatal(err)
		}
	}
	apply("CHANNEL_CREATE", `{"id":"21","guild_id":"10","type":21,"name":"tournament","topic":"Open","application_id":"42","private_key":"hidden"}`)
	channel := mainActivityCommand{Command: "GET_CHANNEL", Args: json.RawMessage(`{"channel_id":"21"}`)}
	perms := mainActivityCommand{Command: "GET_CHANNEL_PERMISSIONS"}
	member := mainActivityCommand{Command: "GET_CURRENT_USER_GUILD_MEMBER", Args: json.RawMessage(`{"guild_id":"10"}`)}
	check := func(cmd mainActivityCommand, field string) {
		t.Helper()
		data := r.execute(cmd)
		_, denied := data.(mainActivityError)
		raw, err := json.Marshal(data)
		if err != nil || denied != (field == "") || !strings.Contains(string(raw), field) || strings.Contains(string(raw), "hidden") {
			t.Fatalf("unexpected %s response: %s (%v)", cmd.Command, raw, err)
		}
	}
	r.expires = time.Now().Add(time.Hour)
	r.scopes = []string{"identify"}
	check(channel, "")
	check(perms, "")
	check(member, "")
	r.scopes = []string{"identify", "guilds.channels.read"}
	check(channel, `"name":"tournament"`)
	check(perms, `"permissions":"`)
	check(member, "")
	check(mainActivityCommand{Command: "GET_CHANNEL", Args: json.RawMessage(`{"channel_id":"20"}`)}, "")
	check(mainActivityCommand{Command: "GET_CHANNEL_PERMISSIONS", Args: channel.Args}, "")
	r.scopes = []string{"identify", "guilds.members.read"}
	check(member, `"nick":"Host"`)
	check(perms, `"permissions":"`)
	check(channel, "")
	r.scopes = append(r.scopes, "guilds")
	check(channel, `"topic":"Open"`)
	check(member, `"user_id":"1"`)
	check(mainActivityCommand{Command: member.Command, Args: json.RawMessage(`{"guild_id":"10","user_id":"2"}`)}, "")
	r.host.location.surface = 0
	check(channel, "")
	check(member, "")
	r.host.location.surface = appChannelSurface
	apply("CHANNEL_UPDATE", `{"id":"21","guild_id":"10","application_id":"43","name":"hidden"}`)
	check(channel, "")
	check(perms, "")
	check(member, "")
	apply("CHANNEL_UPDATE", `{"id":"21","guild_id":"10","application_id":"42","name":"tournament"}`)
	check(channel, `"type":21`)
	apply("RELATIONSHIP_ADD", `{"id":"42","type":2}`)
	check(channel, "")
	check(perms, "")
	check(member, "")
}

func TestMainActivityIdentityReads(t *testing.T) {
	r := channelActivityRPC(t)
	const locale = "USER_SETTINGS_GET_LOCALE"
	const member = "GET_CURRENT_USER_GUILD_MEMBER"
	const guild = `{"guild_id":"10"}`
	call := func(command, args string, allowed bool) string {
		t.Helper()
		out, closed := r.handle(`[1,{"cmd":"` + command + `","args":` + args + `,"nonce":"read"}]`)
		if closed || len(out) != 1 {
			t.Fatalf("missing reply for %s", command)
		}
		reply := out[0][1].(map[string]any)
		wire, err := json.Marshal(reply["data"])
		if err != nil || (reply["evt"] == nil) != allowed || reply["nonce"] != "read" || strings.Contains(string(wire), "hidden") {
			t.Fatalf("unexpected %s reply: %s (%v)", command, wire, err)
		}
		return string(wire)
	}
	call(locale, `{}`, false)
	call("GET_USER", `{"id":"1"}`, false)
	r.expires = time.Now().Add(time.Hour)
	r.scopes = []string{"identify"}
	r.host.session.Identity().SetLocale("pt-BR")
	if got := call(locale, `null`, true); got != `{"locale":"pt-BR"}` {
		t.Fatalf("wrong locale: %s", got)
	}
	r.host.session.Identity().SetLocale("fr-CA")
	if got := call(locale, `{}`, true); got != `{"locale":"fr"}` {
		t.Fatalf("stale locale: %s", got)
	}
	call(locale, `{"user_id":"2"}`, false)
	call("GET_USER", `{"id":"01"}`, false)
	call("GET_USER", `{"id":1}`, false)
	call("GET_CURRENT_USER", `{"id":"2"}`, false)
	self := call("GET_CURRENT_USER", `{}`, true)
	if call("GET_USER", `{"id":"1"}`, true) != self || !strings.Contains(self, `"asset":"arc"`) ||
		!strings.Contains(self, `"flags":64`) || !strings.Contains(self, `"premium_type":0`) || strings.Contains(self, "mfa_enabled") {
		t.Fatalf("unsafe current user: %s", self)
	}
	if got := call("GET_USER", `{"id":"2"}`, true); got != "null" {
		t.Fatalf("unrelated cached user disclosed: %s", got)
	}
	call(member, guild, false)
	r.scopes = append(r.scopes, "guilds.members.read", "guilds")
	for _, args := range []string{`{}`, `{"guild_id":"11"}`, `{"guild_id":"10","user_id":"2"}`} {
		call(member, args, false)
	}
	got := call(member, guild, true)
	for _, field := range []string{`"user_id":"1"`, `"guild_id":"10"`, `"nick":"Host"`, `"color_string":"#00abcd"`,
		`"roles":["31","30","32"]`, `"asset":"guild"`, `"joined_at":"2026-03-15T00:00:00Z"`, `"pending":false`, `"premium_since":null`} {
		if !strings.Contains(got, field) {
			t.Fatalf("missing %s from %s", field, got)
		}
	}
	if err := r.host.session.State().Apply("CHANNEL_UPDATE", json.RawMessage(`{"id":"20","nsfw":true}`)); err != nil {
		t.Fatal(err)
	}
	call(member, guild, false)
	call("GET_CHANNEL", `{"channel_id":"20"}`, false)
	call("GET_CHANNEL_PERMISSIONS", `{}`, false)
	r.user.ID = 2
	call(locale, `{}`, false)
	r.user.ID = 1
	r.host.lease.markRevoked()
	call("GET_CURRENT_USER", `{}`, false)
	call(locale, `{}`, false)
}

func TestMainActivityParticipantPrivacy(t *testing.T) {
	r := channelActivityRPC(t)
	var instance types.ActivityInstance
	if err := json.Unmarshal([]byte(`{"location":{"guild_id":"10"},"participants":[
		{"user_id":"2","session_id":"hidden","nonce":"hidden","member":{"raw":"hidden"}},
		{"user_id":"2","session_id":"second"},{"user_id":"99","session_id":"missing"},{"user_id":"1"}]}`), &instance); err != nil {
		t.Fatal(err)
	}
	peer, _ := json.Marshal(participantUser(r.host.session.State(), instance, 2))
	if !strings.Contains(string(peer), `"username":"Player"`) || strings.Contains(string(peer), "hidden") ||
		strings.Contains(string(peer), "nickname") || strings.Contains(string(peer), "999") {
		t.Fatalf("unsafe direct participant lookup: %s", peer)
	}
	if participantUser(r.host.session.State(), types.ActivityInstance{}, 2) != nil {
		t.Fatal("participant remained available after leaving")
	}
	data := connectedParticipants(r.host.session.State(), instance)
	wire, err := json.Marshal(data)
	if err != nil || len(data.Participants) != 2 || data.Participants[0].ID != 2 || data.Participants[1].ID != 1 ||
		strings.Contains(string(wire), "hidden") || strings.Contains(string(wire), "999") ||
		!strings.Contains(string(wire), `"flags":128`) || !strings.Contains(string(wire), `"nickname":"Ace"`) ||
		!strings.Contains(string(wire), `"asset":"spark"`) || strings.Contains(string(wire), `"premium_type":2`) {
		t.Fatalf("incorrect participant projection: %s (%v)", wire, err)
	}
}

func TestMainActivityParticipantSubscription(t *testing.T) {
	r := channelActivityRPC(t)
	r.host.location = mainActivityLocation{}
	r.scopes = []string{"identify"}
	const subscribe = `[1,{"cmd":"SUBSCRIBE","evt":"ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE","nonce":"sub"}]`
	if out, _ := r.handle(subscribe); len(out) != 1 || out[0][1].(map[string]any)["evt"] != "ERROR" {
		t.Fatal("participants available without authentication")
	}
	r.expires = time.Now().Add(time.Hour)
	out, _ := r.handle(subscribe)
	if len(out) != 2 || out[1][1].(map[string]any)["evt"] != participantEvent || string(r.lastParticipants) != `{"participants":[]}` {
		t.Fatal("missing initial contextless participant event")
	}
	if _, changed := r.participantUpdate(); changed {
		t.Fatal("duplicate participant event")
	}
	r.handle(strings.Replace(subscribe, "SUBSCRIBE", "UNSUBSCRIBE", 1))
	if r.lastParticipants != nil || r.updates != nil {
		t.Fatal("participant subscription survived unsubscribe")
	}
	r.handle(subscribe)
	r.logout()
	if _, changed := r.participantUpdate(); changed || r.lastParticipants != nil || r.updates != nil {
		t.Fatal("participant subscription survived logout")
	}
}
