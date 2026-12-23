package app

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	types "github.com/Wailscord/app/sdk/discord"
)

const linkSource = `{"application_id":"42","launch_id":"3","composite_instance_id":"gc:20:3",
	"location":{"id":"20","kind":"gc","guild_id":"10","channel_id":"20"},"participants":[{"user_id":"1","session_id":"here"}]}`
const linkDestination = `{"application_id":"42","launch_id":"4","composite_instance_id":"gc:30:4",
	"location":{"id":"30","kind":"gc","guild_id":"10","channel_id":"30"},"participants":[{"user_id":"2","session_id":"other"}]}`

func TestMainActivityRoomLinkNotGuestApproval(t *testing.T) {
	r := identityRPC(t)
	r.scopes = append(r.scopes, activityInviteScope)
	for _, command := range []string{"CREATE_ACTIVITY_ROOM_LINK", "SHARE_ACTIVITY_ROOM_LINK"} {
		result := r.execute(mainActivityCommand{Command: command})
		if failure, ok := result.(mainActivityError); !ok || failure.Code != 4002 || r.host.pending != nil {
			t.Fatalf("guest gained room menu access through %s", command)
		}
	}
	if code, err := r.host.createInvite(t.Context(), r.host.location.instanceID, rest.ActivityInviteOptions{}); err == nil || code != "" {
		t.Fatal("a room identity replaced the required desktop prompt approval")
	}
}

func TestMainActivityRoomLink(t *testing.T) {
	for _, tc := range []struct {
		name   string
		create bool
		calls  int
		ok     bool
	}{
		{"create only", true, 1, true},
		{"share only", false, 2, true},
		{"test origin", false, 0, false},
		{"assigned frame", true, 0, false},
		{"wrong launch", false, 0, false},
		{"canceled", false, 0, false},
		{"replaced document", false, 0, false},
		{"navigation during create", true, 1, false},
		{"navigation before send", false, 1, false},
		{"membership ended", false, 1, false},
		{"new READY", false, 1, false},
		{"permission revoked", false, 1, false},
		{"target replaced", false, 1, false},
		{"source lost during create", true, 1, false},
		{"target lost during send", false, 2, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := channelActivityRPC(t)
			h := r.host
			h.sessionID = "here"
			const ready = `{"user":{"id":"1"},"session_id":"here","guilds":[{"id":"10","owner_id":"1",
				"channels":[{"id":"20","type":0},{"id":"30","type":0}],"activity_instances":[` + linkSource + `,` + linkDestination + `]}]}`
			applyIdentity(t, r, "READY", ready)
			var joined types.ActivityInstance
			if err := json.Unmarshal([]byte(linkSource), &joined); err != nil {
				t.Fatal(err)
			}
			var hosts paymentSDKHosts
			doc := testPaymentDocument(t, &hosts, 1)
			defer doc.revoke()
			active := true
			h.ctx, h.cancel = context.WithCancel(t.Context())
			defer h.cancel()
			h.lease = testPaymentLease(&hosts, "room", func() bool { return active })
			h.lease.main, h.lease.document, h.lease.cancelStartup = h, doc, h.cancel
			if !hosts.track(h.lease) || !hosts.add(h.lease) {
				t.Fatal("could not register the activity with the document")
			}
			target := state.ActivityMenuTarget{ApplicationID: 42, SourceChannelID: 20, SourceInstanceID: "gc:20:3",
				ChannelID: 30, InstanceID: "gc:30:4", Audience: state.GameInviteAudience{GuildID: 10, Type: types.ChannelGuildText}}
			var opts *rest.ActivityInviteOptions
			if tc.create {
				opts = &rest.ActivityInviteOptions{MaxAge: 86400}
				target.Audience.Type = types.ChannelGuildVoice
				applyIdentity(t, r, "CHANNEL_UPDATE", `{"id":"30","type":2}`)
			}
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			switch tc.name {
			case "test origin":
				h.testOrigin = "https://localhost:3000"
			case "assigned frame":
				h.location.surface = voiceChannelSurface
			case "wrong launch":
				h.location.launchID = "stale"
			case "canceled":
				cancel()
			case "replaced document":
				defer testPaymentDocument(t, &hosts, 2).revoke()
			}
			calls := 0
			h.rest = rest.New(mainActivityDoer(func(req *httpx.Request) (*httpx.Response, error) {
				calls++
				var reply string
				switch req.Path {
				case "/channels/20/invites":
					switch tc.name {
					case "navigation during create", "navigation before send":
						doc.revoke()
					case "membership ended":
						active = false
					case "new READY":
						applyIdentity(t, r, "READY", ready)
					case "permission revoked":
						applyIdentity(t, r, "GUILD_UPDATE", `{"id":"10","owner_id":"2"}`)
					case "target replaced":
						applyIdentity(t, r, "EMBEDDED_ACTIVITY_UPDATE_V2", strings.Replace(linkDestination, "gc:30:4", "gc:30:5", 1))
					case "source lost during create":
						applyIdentity(t, r, "CHANNEL_DELETE", `{"id":"20","guild_id":"10"}`)
					}
					reply = `{"code":"test-code","guild_id":"10","channel":{"id":"20"},"target_type":2,"target_application":{"id":"42"}}`
				case "/channels/30/messages":
					var msg struct{ Nonce, Content string }
					if tc.create || calls != 2 || json.NewDecoder(req.Body).Decode(&msg) != nil || msg.Content != "https://discord.gg/test-code" {
						t.Fatal("unexpected message or recipient")
					}
					if tc.name == "target lost during send" {
						applyIdentity(t, r, "CHANNEL_DELETE", `{"id":"30","guild_id":"10"}`)
					}
					reply = `{"id":"99","channel_id":"30","author":{"id":"1"},"nonce":"` + msg.Nonce + `"}`
				default:
					t.Fatalf("unexpected route %s", req.Path)
				}
				return &httpx.Response{Status: 200, Body: []byte(reply)}, nil
			}))
			code, err := h.activityRoomLink(ctx, &joined, target, opts)
			wantCode := ""
			if tc.ok && tc.create {
				wantCode = "test-code"
			}
			if calls != tc.calls || (err == nil) != tc.ok || code != wantCode || err != nil && strings.Contains(err.Error(), "test-code") {
				t.Fatalf("requests = %d, want %d; accepted = %t, want %t; correct code disclosure = %t", calls, tc.calls, err == nil, tc.ok, code == wantCode)
			}
		})
	}
}
