package app

import (
	"encoding/json"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

const relaunchRequest = `[1,{"cmd":"RELAUNCH_FRAME","nonce":"one","args":{"build":"private-build"}}]`

func TestMainActivityRelaunchScope(t *testing.T) {
	active := true
	rpc, _ := reviewGuest(t, "accept", &active)
	h := rpc.host
	h.app.ID = 42
	deny := func(packet string, code int) {
		t.Helper()
		out, _ := rpc.handle(packet)
		if len(out) != 1 || out[0][1].(map[string]any)["data"].(mainActivityError).Code != code || len(h.events) != 0 {
			t.Fatal("an ineligible request opened a reload prompt")
		}
	}
	deny(relaunchRequest, 4006)
	h.app.ProjectID = "project"
	h.testOrigin = "http://localhost:3000"
	deny(relaunchRequest, 4006)
	h.testOrigin = ""
	assigned := h.location
	for _, loc := range []mainActivityLocation{{}, {channelID: 20, guildID: 10}, {surface: appChannelSurface, guildID: 10}, {surface: voiceChannelSurface, channelID: 20}} {
		h.location = loc
		deny(relaunchRequest, 4006)
	}
	h.location = assigned
	for _, args := range []string{`{}`, `{"build":""}`, `{"build":null}`, `{"build":5}`, `{"build":"a","build":"b"}`,
		`{"build":"x","url":"https://example.org"}`, `{"build":"x\n"}`, `{"build":"` + strings.Repeat("𐐷", 32) + `x"}`} {
		deny(strings.Replace(relaunchRequest, `{"build":"private-build"}`, args, 1), 4000)
	}
	deny(strings.Replace(relaunchRequest, `"nonce"`, `"evt":"OTHER","nonce"`, 1), 4000)
	h.bounds.Visible = false
	out, _ := rpc.handle(strings.Replace(relaunchRequest, "private-build", strings.Repeat("𐐷", 32), 1))
	if len(out) != 1 || out[0][1].(map[string]any)["data"].(map[string]bool)["relaunched"] || len(h.events) != 0 {
		t.Fatal("hidden frame requested a reload")
	}
}

func TestMainActivityRelaunchReview(t *testing.T) {
	for name, surface := range map[string]int{"room": appChannelSurface, "voice": voiceChannelSurface} {
		for _, reason := range []string{"accept", "dismiss", "timeout", "closed", "revoked", "reload"} {
			t.Run(name+"/"+reason, func(t *testing.T) {
				synctest.Test(t, func(t *testing.T) { checkRelaunch(t, surface, reason) })
			})
		}
	}
}

func checkRelaunch(t *testing.T, surface int, reason string) {
	t.Helper()
	active := true
	rpc, frame := reviewGuest(t, reason, &active)
	h := rpc.host
	h.app.ID, h.app.ProjectID, h.location.surface = 42, "project", surface
	out, _ := rpc.handle(relaunchRequest)
	synctest.Wait()
	if len(out) != 0 || !frame.hidden || frame.hasReply() || len(h.events) != 1 {
		t.Fatal("reload did not wait for a visible, independent review")
	}
	event := <-h.events
	raw, _ := json.Marshal(event)
	if event.Type != "relaunch" || event.RequestID == "" || strings.Contains(string(raw), "private-build") {
		t.Fatal("untrusted build label reached the prompt")
	}
	second, _ := rpc.handle(strings.Replace(relaunchRequest, "private-build", "next", 1))
	if len(second) != 1 || second[0][1].(map[string]any)["data"].(map[string]bool)["relaunched"] || len(h.events) != 0 {
		t.Fatal("parallel build replaced a pending request")
	}
	finishDialog(t, h, event.RequestID, reason, &active)
	synctest.Wait()
	if reason == "reload" || reason == "closed" || reason == "revoked" {
		if frame.hasReply() || len(h.events) != 0 || h.lease.valid() {
			t.Fatal("restart survived the requesting guest")
		}
		return
	}
	accepted := reason == "accept"
	assertDialogReply(t, frame.packets, "RELAUNCH_FRAME", "relaunched", accepted)
	want := "resume"
	if accepted {
		want = "relaunchApproved"
	}
	if len(h.events) != 1 || (<-h.events).Type != want || h.lease.valid() == accepted {
		t.Fatal("review resumed the wrong document")
	}
	checkBuildLifetime(t, h)
}

func checkBuildLifetime(t *testing.T, old *mainActivityHost) {
	t.Helper()
	owner := old.lease.owner
	old.lease.revoke()
	open := func() *mainActivityHost {
		lease := testPaymentLease(owner, "replacement", func() bool { return true })
		h := &mainActivityHost{app: old.app, lease: lease, location: old.location}
		lease.main = h
		if !owner.track(lease) || !owner.add(lease) {
			t.Fatal("old guest prevented reopening")
		}
		t.Cleanup(lease.revoke)
		return h
	}
	h := open()
	build, _ := frameBuild(mainActivityCommand{Args: json.RawMessage(`{"build":"private-build"}`)})
	next, _ := frameBuild(mainActivityCommand{Args: json.RawMessage(`{"build":"next"}`)})
	if h.canReviewBuild(next) {
		t.Fatal("a replacement bypassed the prompt cooldown")
	}
	time.Sleep(time.Second)
	if h.canReviewBuild(build) || !h.canReviewBuild(next) {
		t.Fatal("duplicate deployment requested another restart or suppressed a new build")
	}
	h.app.ID++
	if !h.canReviewBuild(build) {
		t.Fatal("build identity leaked across applications")
	}
	owner.invalidate(false)
	if h.rememberBuild(build) || !open().canReviewBuild(build) {
		t.Fatal("a build survived account or document invalidation")
	}
}
