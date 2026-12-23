package session

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"reflect"
	"strings"
	"testing"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	types "github.com/Wailscord/app/sdk/discord"
)

func activityCommandState(t *testing.T) *state.State {
	t.Helper()
	st := state.New()
	grants := types.PermViewChannel | types.PermUseEmbeddedActivities | types.PermUseApplicationCommands | types.PermSendMessages
	ready := fmt.Sprintf(`{"user":{"id":"10"},"guilds":[{"id":"100","owner_id":"20",
		"roles":[{"id":"100","permissions":"%d"},{"id":"110"},{"id":"111"}],
		"members":[{"user_id":"10","roles":["110","111"]}],"channels":[{"id":"101","type":0},{"id":"102","type":4}]}],
		"private_channels":[{"id":"201","type":1,"recipients":[{"id":"11"}]},
		{"id":"202","type":1,"recipients":[{"id":"12","bot":true}]},
		{"id":"203","type":3,"recipients":[{"id":"11"},{"id":"12","bot":true}]}]}`, grants)
	if err := st.Apply("READY", json.RawMessage(ready)); err != nil {
		t.Fatal(err)
	}
	return st
}

const (
	activityAppIndexPath     = "/applications/42/application-command-index"
	activityUserIndexPath    = "/users/@me/application-command-index"
	activityGuildIndexPath   = "/guilds/100/application-command-index"
	activityBotIndexPath     = "/channels/202/application-command-index"
	emptyActivityIndex       = `{"applications":[],"application_commands":[]}`
	activityIndexApp         = `{"id":"42","bot_id":"12"}`
	activityLaunchCommand    = `{"id":"45","version":"46","name":"Play","type":4,"application_id":"42","handler":2,"contexts":[0,1,2],"integration_types":[1]}`
	activityInstalledCommand = `{"id":"45","version":"46","name":"Play","type":4,"application_id":"42","handler":1,"integration_types":[0]}`
)

func activityIndex(app, commands string) string {
	return `{"applications":[` + app + `],"application_commands":[` + commands + `]}`
}

func TestSendChannelActivityWire(t *testing.T) {
	st := activityCommandState(t)
	discord := activityIndex(activityIndexApp, activityLaunchCommand)
	bot := activityIndex(`{"id":"42","bot":{"id":"12"}}`, activityInstalledCommand)
	installed := activityIndex(activityIndexApp, strings.Replace(activityLaunchCommand, `"handler":2`, `"handler":1`, 1))
	guild := activityIndex(activityIndexApp, strings.Replace(activityInstalledCommand, `"handler":1`, `"handler":1,"guild_id":"100"`, 1))
	for _, tc := range []struct {
		name   string
		target ChannelActivityTarget
		reads  map[string]string
		path   string
		body   string
	}{
		{"join guild", ChannelActivityTarget{GuildID: 100, ChannelID: 101, InstanceID: "gc:101:1"}, nil,
			"/activities/101/42", `{"session_id":"gateway","guild_id":"100"}`},
		{"join DM", ChannelActivityTarget{ChannelID: 201, InstanceID: "pc:201:1"}, nil,
			"/activities/201/42", `{"session_id":"gateway"}`},
		{"on demand in guild", ChannelActivityTarget{GuildID: 100, ChannelID: 101},
			map[string]string{activityAppIndexPath: discord, activityGuildIndexPath: emptyActivityIndex, activityUserIndexPath: emptyActivityIndex},
			"/interactions", `{"type":2,"application_id":"42","guild_id":"100","channel_id":"101","nonce":"99","session_id":"gateway","data":{"version":"46","id":"45","name":"Play","type":4,"options":[]}}`},
		{"guild installation", ChannelActivityTarget{GuildID: 100, ChannelID: 101},
			map[string]string{activityAppIndexPath: guild, activityGuildIndexPath: guild},
			"/interactions", `{"type":2,"application_id":"42","guild_id":"100","channel_id":"101","nonce":"99","session_id":"gateway","data":{"version":"46","id":"45","name":"Play","type":4,"guild_id":"100","options":[]}}`},
		{"installed for user in DM", ChannelActivityTarget{ChannelID: 201},
			map[string]string{activityAppIndexPath: installed, activityUserIndexPath: installed},
			"/interactions", `{"type":2,"application_id":"42","channel_id":"201","nonce":"99","session_id":"gateway","data":{"version":"46","id":"45","name":"Play","type":4,"options":[]}}`},
		{"legacy bot DM", ChannelActivityTarget{ChannelID: 202},
			map[string]string{activityAppIndexPath: bot, activityBotIndexPath: bot},
			"/interactions", `{"type":2,"application_id":"42","channel_id":"202","nonce":"99","session_id":"gateway","data":{"version":"46","id":"45","name":"Play","type":4,"options":[]}}`},
		{"group including bot", ChannelActivityTarget{ChannelID: 203},
			map[string]string{activityAppIndexPath: discord, activityUserIndexPath: emptyActivityIndex},
			"/interactions", `{"type":2,"application_id":"42","channel_id":"203","nonce":"99","session_id":"gateway","data":{"version":"46","id":"45","name":"Play","type":4,"options":[]}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			posts := 0
			rc := rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
				if req.Method == http.MethodGet {
					body, ok := tc.reads[req.Path]
					if !ok {
						t.Fatalf("unexpected GET %s", req.Path)
					}
					delete(tc.reads, req.Path)
					return &httpx.Response{Status: 200, Body: []byte(body)}, nil
				}
				if req.Method != http.MethodPost || req.Path != tc.path || len(tc.reads) != 0 {
					t.Fatalf("unexpected %s %s, remaining indexes: %v", req.Method, req.Path, tc.reads)
				}
				var got, want any
				if json.NewDecoder(req.Body).Decode(&got) != nil || json.Unmarshal([]byte(tc.body), &want) != nil || !reflect.DeepEqual(got, want) {
					t.Fatalf("%s body = %v, want %s", req.Path, got, tc.body)
				}
				posts++
				return &httpx.Response{Status: 204}, nil
			}))
			err := sendChannelActivity(t.Context(), rc, st, 10, "gateway", 42, tc.target, "99", func() bool { return true })
			if err != nil || posts != 1 {
				t.Fatalf("posts = %d, err = %v", posts, err)
			}
		})
	}
}

func TestSendChannelActivityAuthority(t *testing.T) {
	st := activityCommandState(t)
	guild := ChannelActivityTarget{GuildID: 100, ChannelID: 101}
	dm := ChannelActivityTarget{ChannelID: 201}
	bot := ChannelActivityTarget{ChannelID: 202}
	public := activityIndex(activityIndexApp, activityLaunchCommand)
	installed := activityIndex(activityIndexApp, activityInstalledCommand)
	userApp := strings.Replace(public, `"handler":2`, `"handler":1`, 1)
	change := func(from, to string) string { return strings.Replace(public, from, to, 1) }
	local := func(fields string) string { return strings.Replace(installed, `"handler":1`, `"handler":1,`+fields, 1) }
	for _, tc := range []struct {
		name               string
		target             ChannelActivityTarget
		app, context, user string
		allow              bool
	}{
		{"wrong application", dm, change(`"application_id":"42"`, `"application_id":"43"`), "", "", false},
		{"wrong index owner", dm, change(activityIndexApp, `{"id":"43"}`), "", "", false},
		{"slash command", dm, change(`"type":4`, `"type":1`), "", "", false},
		{"ambiguous entry", dm, activityIndex(activityIndexApp, activityLaunchCommand+","+activityLaunchCommand), "", "", false},
		{"missing version", dm, change(`"version":"46",`, ""), "", "", false},
		{"unknown handler", dm, change(`"handler":2`, `"handler":7`), "", "", false},
		{"restricted command", dm, change(`"type":4`, `"type":4,"nsfw":true`), "", "", false},
		{"legacy private DM", dm, change(`"contexts":[0,1,2],`, ""), "", "", false},
		{"bot DM only", dm, change(`[0,1,2]`, `[1]`), "", "", false},
		{"group not bot DM", ChannelActivityTarget{ChannelID: 203}, change(`[0,1,2]`, `[1]`), "", "", false},
		{"bot not private", bot, change(`[0,1,2]`, `[2]`), "", "", false},
		{"legacy bot opt out", bot, local(`"dm_permission":false`), installed, "", false},
		{"wrong bot", ChannelActivityTarget{ChannelID: 202, BotID: 13}, public, "", "", false},
		{"play in DM requires user install", ChannelActivityTarget{ChannelID: 202, BotID: 12}, installed, installed, "", false},
		{"play in DM requires explicit context", ChannelActivityTarget{ChannelID: 202, BotID: 12}, change(`"contexts":[0,1,2],`, ""), "", "", false},
		{"play in DM", ChannelActivityTarget{ChannelID: 202, BotID: 12}, public, "", "", true},
		{"guild only", dm, change(`"integration_types":[1]`, `"integration_types":[0]`), "", "", false},
		{"no user installation support", dm, change(activityIndexApp, `{"id":"42","integration_types_config":{"0":{}}}`), "", "", false},
		{"category", ChannelActivityTarget{GuildID: 100, ChannelID: 102}, public, "", "", false},
		{"different guild", guild, local(`"guild_id":"900"`), installed, "", false},
		{"no installation", dm, userApp, "", "", false},
		{"installed other app", dm, userApp, "", strings.ReplaceAll(userApp, `"42"`, `"43"`), false},
		{"stale installation", dm, userApp, "", strings.Replace(userApp, `"46"`, `"47"`, 1), false},
		{"unavailable guild command", guild, installed, activityIndex(activityIndexApp, ""), "", false},
		{"user-only command with guild installation", guild, public, installed, "", false},
		{"on demand cannot bypass default", guild, change(`"type":4`, `"type":4,"default_member_permissions":"0"`), "", "", false},
		{"missing grant", guild, installed, local(`"default_member_permissions":"16"`), "", false},
		{"app all channels deny", guild, installed, strings.Replace(installed, activityIndexApp, `{"id":"42","permissions":{"channels":{"99":false}}}`, 1), "", false},
		{"channel beats user", guild, installed, local(`"permissions":{"channels":{"101":false},"user":true}`), "", false},
		{"user beats role", guild, installed, local(`"permissions":{"roles":{"110":true},"user":false}`), "", false},
		{"role beats everyone", guild, installed, local(`"permissions":{"roles":{"110":false,"100":true}}`), "", false},
		{"role allow wins", guild, installed, local(`"permissions":{"roles":{"110":false,"111":true}},"default_member_permissions":"0"`), "", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			posts := 0
			rc := rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
				if req.Method != http.MethodGet {
					posts++
					return &httpx.Response{Status: 204}, nil
				}
				var body string
				switch req.Path {
				case activityAppIndexPath:
					body = tc.app
				case activityGuildIndexPath, activityBotIndexPath:
					body = tc.context
				case activityUserIndexPath:
					body = tc.user
				default:
					t.Fatalf("unexpected GET %s", req.Path)
				}
				if body == "" {
					body = emptyActivityIndex
				}
				return &httpx.Response{Status: 200, Body: []byte(body)}, nil
			}))
			err := sendChannelActivity(t.Context(), rc, st, 10, "gateway", 42, tc.target, "99", func() bool { return true })
			if (err == nil) != tc.allow || (posts != 0) != tc.allow {
				t.Fatalf("posts = %d, err = %v, allowed = %v", posts, err, tc.allow)
			}
		})
	}
}

func TestChannelActivityVerification(t *testing.T) {
	st := activityCommandState(t)
	target := ChannelActivityTarget{GuildID: 100, ChannelID: 101}
	if err := st.Apply("GUILD_UPDATE", json.RawMessage(`{"id":"100","verification_role_id":"112"}`)); err != nil {
		t.Fatal(err)
	}
	if activityCommandContext(st, 10, target, 12) != -1 {
		t.Fatal("unverified account could launch a guild command")
	}
	if err := st.Apply("GUILD_MEMBER_UPDATE", json.RawMessage(`{"guild_id":"100","user_id":"10","roles":["112"]}`)); err != nil {
		t.Fatal(err)
	}
	if activityCommandContext(st, 10, target, 12) == -1 {
		t.Fatal("verified account could not launch a guild command")
	}
}

func TestSendChannelActivityRevocation(t *testing.T) {
	st := activityCommandState(t)
	for _, reason := range []string{"revoked join", "revoked start", "canceled start", "upstream error"} {
		t.Run(reason, func(t *testing.T) {
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			target := ChannelActivityTarget{ChannelID: 201}
			valid := reason != "revoked join"
			if !valid {
				target.InstanceID = "pc:201:1"
			}
			readUser := false
			rc := rest.New(settingsDoer(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
				if req.Method == http.MethodGet && req.Path == activityAppIndexPath {
					return &httpx.Response{Status: 200, Body: []byte(activityIndex(activityIndexApp, activityLaunchCommand))}, nil
				}
				if req.Method == http.MethodGet && req.Path == activityUserIndexPath {
					readUser = true
					switch reason {
					case "revoked start":
						valid = false
					case "canceled start":
						cancel()
					}
					return &httpx.Response{Status: 200, Body: []byte(emptyActivityIndex)}, nil
				}
				if reason == "upstream error" && req.Method == http.MethodPost && req.Path == "/interactions" {
					return nil, errors.New("echoed private credential")
				}
				t.Fatalf("unexpected %s %s", req.Method, req.Path)
				return nil, nil
			}))
			err := sendChannelActivity(ctx, rc, st, 10, "gateway", 42, target, "99", func() bool { return valid })
			if err == nil || strings.Contains(err.Error(), "credential") || readUser != (target.InstanceID == "") {
				t.Fatalf("read user = %v, err = %v", readUser, err)
			}
		})
	}
}
