package app

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	jsonv2 "encoding/json/v2"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

type activityFrameBuild struct {
	project string
	digest  [sha256.Size]byte
	after   time.Time
}

func frameBuild(cmd mainActivityCommand) ([sha256.Size]byte, bool) {
	var args map[string]string
	if cmd.Event != "" || jsonv2.Unmarshal(cmd.Args, &args) != nil || len(args) != 1 || !validDialogText(args["build"], 64, false) {
		return [sha256.Size]byte{}, false
	}
	return sha256.Sum256([]byte(args["build"])), true
}

func (h *mainActivityHost) canReviewBuild(digest [sha256.Size]byte) bool {
	owner := h.lease.owner
	owner.mu.Lock()
	defer owner.mu.Unlock()
	last := owner.frameBuilds[h.app.ID]
	return owner.mainActivity == h.lease && (last.project != h.app.ProjectID ||
		last.digest != digest && !time.Now().Before(last.after))
}

func (h *mainActivityHost) rememberBuild(digest [sha256.Size]byte) bool {
	owner := h.lease.owner
	owner.mu.Lock()
	defer owner.mu.Unlock()
	if owner.mainActivity != h.lease || h.lease.revoked.Load() {
		return false
	}
	if owner.frameBuilds == nil {
		owner.frameBuilds = make(map[snowflake.ID]activityFrameBuild)
	}
	owner.frameBuilds[h.app.ID] = activityFrameBuild{project: h.app.ProjectID, digest: digest, after: time.Now().Add(time.Second)}
	return true
}

func (h *mainActivityHost) requestRelaunch(cmd mainActivityCommand) []activityPacket {
	if !h.location.assignedFrame() || h.app.ProjectID == "" || h.testOrigin != "" || h.location.testOrigin != "" {
		return []activityPacket{cmd.reply(mainActivityError{4006, "This frame cannot request a reload."})}
	}
	digest, ok := frameBuild(cmd)
	if !ok {
		return []activityPacket{cmd.reply(mainActivityError{4000, "Invalid app build."})}
	}
	if !h.canReviewBuild(digest) {
		return []activityPacket{cmd.reply(map[string]bool{"relaunched": false})}
	}
	event := MainActivityEvent{Type: "relaunch", RequestID: rand.Text()}
	ctx, cancel := context.WithTimeout(h.ctx, 2*time.Minute)
	pending := h.beginDecision(ctx, event)
	if pending == nil {
		cancel()
		return []activityPacket{cmd.reply(map[string]bool{"relaunched": false})}
	}
	cmd.Args = nil
	go func() {
		defer cancel()
		accepted := h.present(ctx, pending, event)
		if !h.lease.valid() || !h.rememberBuild(digest) || !h.post(cmd.reply(map[string]bool{"relaunched": accepted})) {
			h.lease.revoke()
			return
		}
		if !accepted {
			h.finishDecision()
			return
		}
		h.notify("relaunchApproved")
		h.lease.revoke()
	}()
	return nil
}
