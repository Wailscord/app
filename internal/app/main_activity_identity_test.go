package app

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

const (
	watchUser   = `[1,{"cmd":"SUBSCRIBE","evt":"CURRENT_USER_UPDATE","nonce":"sub"}]`
	watchMember = `[1,{"cmd":"SUBSCRIBE","evt":"CURRENT_GUILD_MEMBER_UPDATE","args":{"guild_id":"10"},"nonce":"sub"}]`
)

func identityRPC(t *testing.T) *mainActivityRPC {
	t.Helper()
	r := channelActivityRPC(t)
	r.expires = time.Now().Add(time.Hour)
	r.scopes = []string{"identify", "guilds.members.read"}
	t.Cleanup(r.logout)
	return r
}

func applyIdentity(t *testing.T, r *mainActivityRPC, event, data string) {
	t.Helper()
	if err := r.host.session.State().Apply(event, json.RawMessage(data)); err != nil {
		t.Fatal(err)
	}
}

func identityPacket(t *testing.T, packet activityPacket, event string, want any) {
	t.Helper()
	frame := packet[1].(map[string]any)
	got, err := json.Marshal(frame["data"])
	data, wantErr := json.Marshal(want)
	if packet[0] != 1 || frame["cmd"] != "DISPATCH" || frame["nonce"] != nil || frame["evt"] != event ||
		err != nil || wantErr != nil || string(got) != string(data) || strings.Contains(string(got), "hidden") {
		t.Fatalf("unexpected %s dispatch: %s, expected %s", event, got, data)
	}
}

func nextIdentity(t *testing.T, r *mainActivityRPC, event string, want any) {
	t.Helper()
	changes := r.currentUser.changes
	if event == currentMemberEvent {
		changes = r.currentMember.changes
	}
	select {
	case <-changes:
	default:
		t.Fatalf("missing change for %s", event)
	}
	packet, ok := r.identityUpdate(event)
	if ok != (want != nil) {
		t.Fatalf("%s dispatched: %t, want %t", event, ok, want != nil)
	}
	if ok {
		identityPacket(t, packet, event, want)
	}
}

func TestMainActivityIdentitySubscriptions(t *testing.T) {
	r := identityRPC(t)
	for _, tc := range []struct {
		cmd, event string
		read       mainActivityCommand
	}{
		{watchUser, currentUserEvent, mainActivityCommand{Command: "GET_CURRENT_USER"}},
		{watchMember, currentMemberEvent, mainActivityCommand{Command: "GET_CURRENT_USER_GUILD_MEMBER", Args: json.RawMessage(`{"guild_id":"10"}`)}},
	} {
		out, closed := r.handle(tc.cmd)
		if closed || len(out) != 2 || out[0][1].(map[string]any)["data"].(map[string]string)["evt"] != tc.event {
			t.Fatalf("missing %s acknowledgment before snapshot", tc.event)
		}
		identityPacket(t, out[1], tc.event, r.execute(tc.read))
		if out, _ := r.handle(tc.cmd); len(out) != 1 || out[0][1].(map[string]any)["evt"] != nil {
			t.Fatal("duplicate subscription changed the delivery stream")
		}
	}
	applyIdentity(t, r, "USER_UPDATE", `{"id":"1","email":"hidden2","flags":888,"premium_type":1}`)
	applyIdentity(t, r, "GUILD_MEMBER_UPDATE", `{"guild_id":"10","user":{"id":"1"},"bio":"hidden2"}`)
	nextIdentity(t, r, currentUserEvent, nil)
	nextIdentity(t, r, currentMemberEvent, nil)
	applyIdentity(t, r, "GUILD_MEMBER_UPDATE", `{"guild_id":"10","user":{"id":"2"},"nick":"Other"}`)
	applyIdentity(t, r, "PRESENCE_UPDATE", `{"user":{"id":"2","username":"Other"}}`)
	if len(r.currentUser.changes)+len(r.currentMember.changes) != 0 {
		t.Fatal("unrelated identity refresh reached the document")
	}
	applyIdentity(t, r, "USER_UPDATE", `{"id":"1","username":"draft"}`)
	applyIdentity(t, r, "PRESENCE_UPDATE", `{"user":{"id":"1","username":"Renamed"}}`)
	nextIdentity(t, r, currentUserEvent, r.host.readUser(1))
	if !strings.Contains(string(r.currentUser.last), `"username":"Renamed"`) || len(r.currentUser.changes) != 0 {
		t.Fatal("did not coalesce user and presence updates")
	}
	applyIdentity(t, r, "GUILD_MEMBER_UPDATE", `{"guild_id":"10","user":{"id":"1"},"nick":"New host"}`)
	nextIdentity(t, r, currentMemberEvent, r.selfMember(10))
	applyIdentity(t, r, "GUILD_ROLE_UPDATE", `{"guild_id":"10","role":{"id":"32","position":5,"color":1}}`)
	nextIdentity(t, r, currentMemberEvent, r.selfMember(10))
	if !strings.Contains(string(r.currentMember.last), `"color_string":"#000001"`) {
		t.Fatal("role color was not refreshed")
	}
}

func TestMainActivityIdentitySubscriptionFilters(t *testing.T) {
	r := identityRPC(t)
	deny := func(cmd string) {
		t.Helper()
		out, _ := r.handle(cmd)
		if len(out) != 1 || out[0][1].(map[string]any)["evt"] != "ERROR" {
			t.Fatalf("accepted unauthorized %s", cmd)
		}
	}
	r.scopes = nil
	deny(watchUser)
	deny(watchMember)
	r.scopes = []string{"identify"}
	deny(watchMember)
	if out, _ := r.handle(watchUser); len(out) != 2 {
		t.Fatal("identify alone must allow current user updates")
	}
	r.scopes = append(r.scopes, "guilds.members.read")
	for _, cmd := range []string{"SUBSCRIBE", "UNSUBSCRIBE"} {
		deny(strings.Replace(watchUser, `"cmd":"SUBSCRIBE"`, `"cmd":"`+cmd+`","args":{"user_id":"2"}`, 1))
		for _, args := range []string{`null`, `{}`, `{"guild_id":"11"}`, `{"guild_id":10}`, `{"guild_id":"010"}`, `{"guild_id":"10","user_id":"2"}`} {
			deny(strings.NewReplacer("SUBSCRIBE", cmd, `{"guild_id":"10"}`, args).Replace(watchMember))
		}
	}
	r.host.location.guildID = 0
	deny(watchMember)
	r.host.location.guildID = 10
	applyIdentity(t, r, "CHANNEL_UPDATE", `{"id":"20","nsfw":true}`)
	deny(watchMember)
	if r.currentMember.changes != nil {
		t.Fatal("denied subscription installed a listener")
	}
}

func TestMainActivityIdentityHydrationAndRevocation(t *testing.T) {
	r := identityRPC(t)
	const remove = `{"guild_id":"10","user":{"id":"1"}}`
	const chunk = `{"guild_id":"10","members":[{"user":{"id":"1"},"nick":"Host","roles":[]}]}`
	applyIdentity(t, r, "GUILD_MEMBER_REMOVE", remove)
	if out, _ := r.handle(watchMember); len(out) != 1 || out[0][1].(map[string]any)["evt"] != nil {
		t.Fatal("missing owner member must wait for hydration")
	}
	applyIdentity(t, r, "GUILD_MEMBERS_CHUNK", chunk)
	nextIdentity(t, r, currentMemberEvent, r.selfMember(10))
	applyIdentity(t, r, "GUILD_MEMBER_REMOVE", remove)
	nextIdentity(t, r, currentMemberEvent, nil)
	applyIdentity(t, r, "GUILD_MEMBERS_CHUNK", chunk)
	nextIdentity(t, r, currentMemberEvent, r.selfMember(10))
	applyIdentity(t, r, "GUILD_MEMBER_UPDATE", `{"guild_id":"10","user":{"id":"1"},"nick":"New"}`)
	r.scopes = []string{"identify"}
	nextIdentity(t, r, currentMemberEvent, nil)
	r.scopes = append(r.scopes, "guilds.members.read")
	applyIdentity(t, r, "GUILD_MEMBER_UPDATE", `{"guild_id":"10","user":{"id":"1"},"nick":"Hidden"}`)
	applyIdentity(t, r, "CHANNEL_UPDATE", `{"id":"20","nsfw":true}`)
	nextIdentity(t, r, currentMemberEvent, nil)
	r.handle(watchUser)
	applyIdentity(t, r, "USER_UPDATE", `{"id":"1","username":"Later"}`)
	r.expires = time.Now().Add(-time.Hour)
	nextIdentity(t, r, currentUserEvent, nil)
	r.expires = time.Now().Add(time.Hour)
	applyIdentity(t, r, "USER_UPDATE", `{"id":"1","username":"New"}`)
	r.host.lease.markRevoked()
	nextIdentity(t, r, currentUserEvent, nil)
}

func TestMainActivityIdentityUnsubscribe(t *testing.T) {
	r := identityRPC(t)
	r.handle(watchUser)
	r.handle(watchMember)
	applyIdentity(t, r, "USER_UPDATE", `{"id":"1","username":"Queued"}`)
	r.handle(strings.Replace(watchUser, "SUBSCRIBE", "UNSUBSCRIBE", 1))
	if _, ok := r.identityUpdate(currentUserEvent); ok || r.currentUser.changes != nil {
		t.Fatal("queued event survived unsubscribe")
	}
	applyIdentity(t, r, "GUILD_ROLE_DELETE", `{"guild_id":"10","role_id":"30"}`)
	nextIdentity(t, r, currentMemberEvent, r.selfMember(10))
	if out, _ := r.handle(watchUser); len(out) != 2 || len(r.currentUser.changes) != 0 {
		t.Fatal("resubscribe did not start with one fresh snapshot")
	}
	user, member := r.currentUser.changes, r.currentMember.changes
	r.logout()
	applyIdentity(t, r, "USER_UPDATE", `{"id":"1","username":"New"}`)
	applyIdentity(t, r, "GUILD_MEMBER_UPDATE", `{"guild_id":"10","user":{"id":"1"},"nick":"New"}`)
	r.user.ID, r.expires, r.scopes = 1, time.Now().Add(time.Hour), []string{"identify", "guilds.members.read"}
	if len(user)+len(member) != 0 || r.currentUser.changes != nil || r.currentMember.changes != nil {
		t.Fatal("listeners survived account teardown")
	}
	if out, _ := r.handle(watchMember); len(out) != 2 {
		t.Fatal("authorization did not start a new member subscription")
	}
}
