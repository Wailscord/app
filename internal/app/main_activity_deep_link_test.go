package app

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/updates"
)

const frameLinkSubscription = `[1,{"cmd":"SUBSCRIBE","evt":"FRAME_DEEP_LINK","nonce":"room"}]`

func channelLinkGuest(t *testing.T) *mainActivityRPC {
	t.Helper()
	r := toastGuest(t)
	r.host.app.ID = 42
	r.host.app.ProjectID = "project"
	r.host.link.FrameLink = &AppChannelLink{Hash: "page/a%2Fb?turn=4", ExpiresAt: time.Now().Add(time.Minute).UnixMilli()}
	return r
}

func TestMainActivityChannelLink(t *testing.T) {
	r := channelLinkGuest(t)
	h := r.host
	prefs := MainActivityPreferences{Theme: "dark", Density: "cozy", FontScale: 100}
	query, err := prefs.query("guest", h.link)
	if err != nil {
		t.Fatal(err)
	}
	h.location.apply(query)
	h.query = query
	hello, _ := r.handle("loaded")
	wire, err := json.Marshal([]any{h.launchContext(), hello, query.Encode()})
	if err != nil || strings.Contains(string(wire), "page") || strings.Contains(string(wire), "turn") {
		t.Fatal("room code escaped through URL, context or HELLO")
	}
	r.ready = false
	if out, _ := r.handle(frameLinkSubscription); len(out) != 0 {
		t.Fatal("unregistered document received a link")
	}
	r.ready = true
	bad := strings.Replace(frameLinkSubscription, `"nonce"`, `"args":{"channel_id":"999"},"nonce"`, 1)
	if out, _ := r.handle(bad); len(out) != 1 || out[0][1].(map[string]any)["evt"] != "ERROR" {
		t.Fatal("accepted a guest channel selector")
	}
	out, _ := r.handle(frameLinkSubscription)
	if len(out) != 2 || out[0][1].(map[string]any)["nonce"] != "room" || out[0][1].(map[string]any)["evt"] != nil {
		t.Fatalf("expected subscribe reply followed by a single dispatch: %v", out)
	}
	data, err := json.Marshal(out[1])
	if err != nil || string(data) != `[1,{"cmd":"DISPATCH","data":{"hash":"page/a%2Fb?turn=4"},"evt":"FRAME_DEEP_LINK","nonce":null}]` {
		t.Fatalf("unexpected link dispatch: %s (%v)", data, err)
	}
	for _, cmd := range []string{"SUBSCRIBE", "UNSUBSCRIBE", "SUBSCRIBE"} {
		out, _ = r.handle(strings.Replace(frameLinkSubscription, "SUBSCRIBE", cmd, 1))
		if len(out) != 1 || out[0][1].(map[string]any)["evt"] != nil {
			t.Fatalf("replayed link on %s", cmd)
		}
	}
}

func TestMainActivityChannelLinkCoveredAfterAck(t *testing.T) {
	r := channelLinkGuest(t)
	out, _ := r.handle(frameLinkSubscription)
	if len(out) != 2 || !r.host.post(out[0]) {
		t.Fatal("missing subscription acknowledgement")
	}
	r.host.bounds.Visible = false
	if !r.host.post(out[1]) || len(r.host.view.(*dialogFrame).packets) != 1 {
		t.Fatal("a covered view received the link or closed the guest")
	}
}

func TestMainActivityChannelLinkScope(t *testing.T) {
	for _, change := range []string{"hidden", "expired", "revoked", "covered", "non-project", "main", "test origin"} {
		t.Run(change, func(t *testing.T) {
			r := channelLinkGuest(t)
			h := r.host
			switch change {
			case "hidden":
				h.bounds.Visible = false
			case "expired":
				h.link.FrameLink.ExpiresAt = time.Now().UnixMilli()
			case "revoked":
				h.lease.revoke()
			case "covered":
				h.pending = &mainActivityDecision{}
			case "non-project":
				h.app.ProjectID = ""
			case "main":
				h.location = mainActivityLocation{}
			case "test origin":
				h.location.testOrigin = "https://localhost:3000"
			}
			out, _ := r.handle(frameLinkSubscription)
			if len(out) != 1 {
				t.Fatal("unavailable guest received a link")
			}
			h.bounds.Visible, h.pending = true, nil
			if out, _ := r.handle(frameLinkSubscription); len(out) != 1 {
				t.Fatal("link retained after a hidden or failed subscription")
			}
		})
	}
}

func TestMainActivityChannelLinkValidation(t *testing.T) {
	link := AppChannelLink{Hash: strings.Repeat("a", 512), ExpiresAt: time.Now().Add(time.Minute).UnixMilli()}
	if !(MainActivityLink{FrameLink: &link}).valid() || (MainActivityLink{FrameLink: &link, CustomID: "mixed"}).valid() ||
		(MainActivityLink{FrameLink: &link, ReferrerID: "10"}).valid() {
		t.Fatal("invalid link type separation")
	}
	for _, hash := range []string{"", strings.Repeat("a", 513), "a\x00b", "x%0a", "x%7f", "%ff", "%gg", "%E2%80%AE", "x#access_token=secret", "%74oken=secret", "code=secret"} {
		if validFrameHash(hash) {
			t.Fatalf("accepted invalid hash %q", hash)
		}
	}
	for _, duration := range []time.Duration{-time.Second, 5 * time.Minute} {
		link.ExpiresAt = time.Now().Add(duration).UnixMilli()
		if (MainActivityLink{FrameLink: &link}).valid() {
			t.Fatal("accepted a stale or extended approval")
		}
	}
}

func TestMainActivityRelaunchHash(t *testing.T) {
	const cmd = "SET_FRAME_RELAUNCH_DEEP_LINK"
	r := channelLinkGuest(t)
	set := func(hash string) any {
		t.Helper()
		raw, err := json.Marshal(map[string]string{"hash": hash})
		if err != nil {
			t.Fatal(err)
		}
		out, _ := r.handle(`[1,{"cmd":"` + cmd + `","nonce":"save","args":` + string(raw) + `}]`)
		if len(out) != 1 {
			t.Fatal("setting a position dispatched an event")
		}
		return out[0][1].(map[string]any)["data"]
	}
	for _, hash := range []string{"", "#", "##level/4", "#a%2Fb", "table/4", "#" + strings.Repeat("a", 511), strings.Repeat("𐐀", 256)} {
		got, ok := set(hash).(map[string]string)
		if !ok || len(got) != 1 || got["hash"] != strings.TrimPrefix(hash, "#") {
			t.Fatal("incorrect unsubscribed normalization")
		}
	}
	for _, hash := range []string{"#" + strings.Repeat("a", 512), strings.Repeat("𐐀", 257), "a\x00b", "\n", "\x1f", "\x7f"} {
		if failure, ok := set(hash).(mainActivityError); !ok || failure.Code != 4000 {
			t.Fatal("accepted invalid position")
		}
	}
	for _, args := range []string{`{}`, `{"hash":null}`, `{"hash":4}`, `{"hash":"a","channel_id":"1"}`} {
		if _, ok := r.execute(mainActivityCommand{Command: cmd, Args: json.RawMessage(args)}).(mainActivityError); !ok {
			t.Fatal("accepted invalid arguments")
		}
	}
	out, _ := r.handle(frameLinkSubscription)
	if len(out) != 2 || !strings.Contains(out[1][1].(map[string]any)["data"].(map[string]string)["hash"], "page/") {
		t.Fatal("unsubscribed write replaced the user link")
	}
	r.host.bounds.Visible = false
	if failure, ok := set("hidden").(mainActivityError); !ok || failure.Code != 4006 {
		t.Fatal("covered frame could change the saved position")
	}
	r.host.bounds.Visible = true
	r.handle(strings.Replace(frameLinkSubscription, "SUBSCRIBE", "UNSUBSCRIBE", 1))
	if _, ok := set("#ignored").(map[string]string); !ok {
		t.Fatal("unsubscribe did not disable storage")
	}
	r.host.app.ProjectID = ""
	if failure, ok := set("#other").(mainActivityError); !ok || failure.Code != 4006 {
		t.Fatal("non-project could set a position")
	}
}

func TestMainActivityRelaunchSuperseded(t *testing.T) {
	var link *AppChannelLink
	if link.launchHash("position") != "position" {
		t.Fatal("ordinary launch ignored a saved position")
	}
	link = &AppChannelLink{Hash: "click", ExpiresAt: time.Now().Add(time.Minute).UnixMilli()}
	if link.launchHash("position") != "click" {
		t.Fatal("saved position took priority over user link")
	}
	link.ExpiresAt = time.Now().Add(-time.Second).UnixMilli()
	if link.launchHash("position") != "" {
		t.Fatal("expired link revived an older position")
	}
}

func TestDesktopLinkAppChannel(t *testing.T) {
	s, _ := backgroundApp(t)
	c := s.c
	c.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelNone})
	state := c.sess.State()
	if err := state.Apply("GUILD_CREATE", json.RawMessage(`{"id":"100","owner_id":"42","members":[{"user_id":"42"}],"roles":[{"id":"100","permissions":"1024"}],"channels":[{"id":"101","type":21,"application_id":"50"},{"id":"102","type":0}]}`)); err != nil {
		t.Fatal(err)
	}
	const path = "/channels/100/101"
	const link = "wailscord://-" + path + "?discard=1#table/4"
	c.QueueDesktopLink(link)
	if s.TakeDesktopLink(41) != "" || s.TakeDesktopLink(42) != path+"#table/4" || s.TakeDesktopLink(42) != "" {
		t.Fatal("link was lost, replayed or handed to a different account")
	}
	for _, test := range []string{"/channels/100/101/30", "/channels/100/102", "/channels/100/101/threads/32", "/channels/100/101/threads/32/33", "/channels/99/101", "/channels/@me/101"} {
		c.QueueDesktopLink("wailscord://-" + test + "#table/4")
		if s.TakeDesktopLink(42) != test {
			t.Errorf("unexpected fragment on %s", test)
		}
	}
	c.QueueDesktopLink(link)
	c.link.room.expires = time.Now().Add(-time.Second)
	if s.TakeDesktopLink(42) != path {
		t.Fatal("expired code reached the renderer")
	}
	c.QueueDesktopLink(link)
	if err := state.Apply("CHANNEL_UPDATE", json.RawMessage(`{"id":"101","application_id":"51"}`)); err != nil {
		t.Fatal(err)
	}
	if s.TakeDesktopLink(42) != path {
		t.Fatal("replacement app inherited a link")
	}
}
