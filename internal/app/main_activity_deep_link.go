package app

import (
	"encoding/json"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/Wailscord/app/sdk/snowflake"
)

type AppChannelLink struct {
	Hash      string `json:"hash"`
	ExpiresAt int64  `json:"expiresAt"`
}

const appChannelLinkLifetime = 2 * time.Minute

var appChannelPath = regexp.MustCompile(`^/channels/(` + linkID + `)/(` + linkID + `)$`)
var frameHash = regexp.MustCompile(`^[A-Za-z0-9._~!$&'()*+,;=:@/?%#-]+$`)
var sensitiveFrameHash = regexp.MustCompile(`(?i)(?:^|[?#&;/])(?:access_token|refresh_token|token|discord_proxy_ticket|password|code)=`)

func validFrameHash(hash string) bool {
	if len(hash) > 512 || !frameHash.MatchString(hash) {
		return false
	}
	decoded, err := url.PathUnescape(hash)
	return err == nil && validDialogText(decoded, 512, false) && !sensitiveFrameHash.MatchString(decoded)
}

func (l *AppChannelLink) current() bool {
	remaining := time.Until(time.UnixMilli(l.ExpiresAt))
	return remaining > 0 && remaining <= appChannelLinkLifetime
}

func (c *Core) queueChannelHash(suffix string) {
	_, hash, ok := strings.Cut(suffix, "#")
	if !ok || !validFrameHash(hash) {
		return
	}
	match := appChannelPath.FindStringSubmatch(c.link.path)
	if match == nil || !linkSnowflake(match[1]) || !linkSnowflake(match[2]) {
		return
	}
	guild, _ := snowflake.Parse(match[1])
	channel, _ := snowflake.Parse(match[2])
	state := c.sess.State()
	room, ok := state.Channel(channel)
	if !ok || room.ApplicationID == nil || !state.CanViewAppChannel(c.link.account, guild, channel, *room.ApplicationID, 0) {
		return
	}
	c.link.room = &queuedChannelLink{guild, channel, *room.ApplicationID, hash, time.Now().Add(appChannelLinkLifetime)}
}

type queuedChannelLink struct {
	guild, channel, application snowflake.ID
	hash                        string
	expires                     time.Time
}

func (h *mainActivityHost) acceptsChannelLink() bool {
	return h.location.surface == appChannelSurface && h.app.ProjectID != "" && h.location.testOrigin == "" && h.testOrigin == ""
}

func (l *AppChannelLink) launchHash(saved string) string {
	if l == nil {
		return saved
	}
	if !l.current() {
		return ""
	}
	return l.Hash
}

func (r *mainActivityRPC) consumeChannelLink() (activityPacket, bool) {
	if r.linkChecked {
		return activityPacket{}, false
	}
	r.linkChecked = true
	h := r.host
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	link := h.link.FrameLink
	h.link.FrameLink = nil
	if !h.acceptsChannelLink() || !h.lease.valid() {
		return activityPacket{}, false
	}
	var saved string
	if h.appRoom != nil {
		saved = h.appRoom.TakeRelaunchHash()
	}
	hash := link.launchHash(saved)
	if hash == "" || !h.bounds.Visible || h.pending != nil {
		return activityPacket{}, false
	}
	return activityDispatch("FRAME_DEEP_LINK", map[string]string{"hash": hash}), true
}

func relaunchHash(cmd mainActivityCommand) (string, bool) {
	var args map[string]*string
	if cmd.Event != "" || json.Unmarshal(cmd.Args, &args) != nil || len(args) != 1 || args["hash"] == nil {
		return "", false
	}
	hash := *args["hash"]
	units := 0
	for _, c := range hash {
		units += utf16.RuneLen(c)
		if units > 512 || c < 0x20 || c == 0x7f || c == '\ufffd' {
			return "", false
		}
	}
	return strings.TrimPrefix(hash, "#"), true
}

func (r *mainActivityRPC) setRelaunchLink(cmd mainActivityCommand) any {
	h := r.host
	if !h.acceptsChannelLink() {
		return mainActivityError{4006, "This frame cannot save a room position."}
	}
	hash, ok := relaunchHash(cmd)
	if !ok {
		return mainActivityError{4000, "Invalid room position."}
	}
	if r.linkSubscribed {
		h.layoutMu.Lock()
		defer h.layoutMu.Unlock()
		if !h.bounds.Visible || h.pending != nil || !h.lease.valid() || h.appRoom == nil || !h.appRoom.SetRelaunchHash(hash) {
			return mainActivityError{4006, "The room is no longer available."}
		}
	}
	return map[string]string{"hash": hash}
}
