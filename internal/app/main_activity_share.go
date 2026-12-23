package app

import (
	"context"
	"crypto/rand"
	jsonv2 "encoding/json/v2"
	"errors"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

type mainActivityShare struct {
	ctx       context.Context
	message   string
	moment    *url.URL
	content   *MainActivityContent
	attempted []snowflake.ID
	note      string
	files     []rest.MultipartFile
	cancel    context.CancelFunc
	sent      bool
}

var (
	activityLinkID      = regexp.MustCompile(`^[01]-[0-9]{1,20}$`)
	activityShareURL    = regexp.MustCompile("(?i)(?:[a-z]+://|//|www\\.)[^\\s<>`\"\\[\\]()]+")
	activityQuestURL    = regexp.MustCompile(`^https://discord\.com/quests/[0-9]{1,20}/?$`)
	activityShareEscape = strings.NewReplacer(`\`, `\\`, "`", "\\`", `[`, `\[`, `]`, `\]`, `<`, `\<`, `>`, `\>`)
)

func activityShareMessage(text, name, link string) string {
	var b strings.Builder
	quest, start := false, 0
	for _, at := range activityShareURL.FindAllStringIndex(text, -1) {
		b.WriteString(activityShareEscape.Replace(text[start:at[0]]))
		raw := text[at[0]:at[1]]
		if activityQuestURL.MatchString(raw) {
			quest = true
			b.WriteString(raw)
		} else {
			b.WriteByte('`')
			b.WriteString(raw)
			b.WriteByte('`')
		}
		start = at[1]
	}
	b.WriteString(activityShareEscape.Replace(text[start:]))
	if !quest {
		b.WriteString("\n\n-# Shared from [")
		b.WriteString(activityShareEscape.Replace(name))
		b.WriteString("](")
		b.WriteString(link)
		b.WriteByte(')')
	}
	return b.String()
}

func (h *mainActivityHost) sharePreview(cmd mainActivityCommand) (MainActivityEvent, bool) {
	var args map[string]string
	if cmd.Event != "" || jsonv2.Unmarshal(cmd.Args, &args) != nil || !validDialogText(args["message"], 1000, true) {
		return MainActivityEvent{}, false
	}
	custom, hasCustom := args["custom_id"]
	link, hasLink := args["link_id"]
	delete(args, "custom_id")
	delete(args, "link_id")
	destination := h.shareURL(custom, link)
	if len(args) != 1 || hasCustom && custom == "" || hasLink && link == "" || destination == "" {
		return MainActivityEvent{}, false
	}
	message := activityShareMessage(args["message"], h.app.Name, destination)
	if !validDialogText(message, 2000, true) {
		return MainActivityEvent{}, false
	}
	return MainActivityEvent{Type: "shareLink", RequestID: rand.Text(), URL: destination, Message: message}, true
}

func (h *mainActivityHost) shareURL(custom, link string) string {
	if !(MainActivityLink{CustomID: custom}).valid() || link != "" && !activityLinkID.MatchString(link) {
		return ""
	}
	var b strings.Builder
	b.WriteString("https://discord.com/activities/")
	b.WriteString(h.app.ID.String())
	b.WriteByte('?')
	if link != "" {
		b.WriteString("link_id=" + link + "&")
	}
	b.WriteString("referrer_id=" + h.account.String())
	if custom != "" {
		encoded := strings.ReplaceAll(url.QueryEscape(custom), "%2A", "*")
		b.WriteString("&custom_id=" + strings.ReplaceAll(encoded, "~", "%7E"))
	}
	if h.location.surface == appChannelSurface {
		b.WriteString("&channel_id=" + h.location.channelID.String())
	}
	return b.String()
}

func activityShareResult(copied, sent bool) map[string]bool {
	return map[string]bool{"success": copied || sent, "didCopyLink": copied, "didSendMessage": sent}
}

func (r *mainActivityRPC) requestShare(cmd mainActivityCommand) []activityPacket {
	h := r.host
	content := cmd.Command == "SHARE_CONTENT"
	if content && !h.location.assignedFrame() {
		return []activityPacket{cmd.reply(mainActivityError{4006, "This frame cannot share content."})}
	}
	if !content && !r.authorized() {
		return []activityPacket{cmd.reply(mainActivityError{4009, "Activity authorization required."})}
	}
	if len(h.app.Surfaces) == 0 || !validDialogText(h.app.Name, 100, false) {
		return []activityPacket{cmd.reply(mainActivityError{4002, "This application cannot share."})}
	}
	var event MainActivityEvent
	var moment *url.URL
	var files []rest.MultipartFile
	switch cmd.Command {
	case "SHARE_CONTENT":
		h.layoutMu.Lock()
		visible := h.bounds.Visible && !h.bounds.PiP && h.pending == nil && h.lease.valid() && !time.Now().Before(h.momentAfter)
		h.layoutMu.Unlock()
		if !visible {
			return []activityPacket{cmd.reply(activityShareResult(false, false))}
		}
		var ok bool
		event, files, ok = h.contentPreview(cmd)
		if !ok || !h.lease.valid() || event.Content.CustomLink && !h.rest.TrustedActivityLink(h.ctx, h.app.ID, event.URL) {
			return []activityPacket{cmd.reply(mainActivityError{4000, "Invalid activity content or untrusted link."})}
		}
	case "OPEN_SHARE_MOMENT_DIALOG":
		moment = activityMomentURL(cmd)
		if moment == nil {
			return []activityPacket{cmd.reply(mainActivityError{4000, "Invalid activity image request."})}
		}
		event = MainActivityEvent{Type: "shareMoment", RequestID: rand.Text(), Message: activityMomentCaption(h.app.Name)}
	default:
		var ok bool
		event, ok = h.sharePreview(cmd)
		if !ok {
			return []activityPacket{cmd.reply(mainActivityError{4000, "Invalid activity link request."})}
		}
	}
	cmd.Args, cmd.files = nil, nil
	return r.presentShare(cmd, event, moment, files)
}

func (r *mainActivityRPC) presentShare(cmd mainActivityCommand, event MainActivityEvent, moment *url.URL, files []rest.MultipartFile) []activityPacket {
	h := r.host
	content := event.Content != nil
	var ctx context.Context
	var cancel context.CancelFunc
	if content {
		ctx, cancel = context.WithTimeout(h.ctx, 5*time.Minute)
	} else {
		ctx, cancel = r.reviewContext()
	}
	pending := h.beginDecision(ctx, event)
	if pending == nil {
		cancel()
		if content {
			return []activityPacket{cmd.reply(activityShareResult(false, false))}
		}
		if moment != nil {
			h.layoutMu.Lock()
			limited := h.pending != nil && h.pending.kind == "shareMoment" || time.Now().Before(h.momentAfter)
			h.layoutMu.Unlock()
			if limited {
				return []activityPacket{cmd.reply(mainActivityError{5011, "A share dialog was opened too recently."})}
			}
		}
		return []activityPacket{cmd.reply(mainActivityError{4002, "The activity is not visible."})}
	}
	h.layoutMu.Lock()
	pending.share = &mainActivityShare{ctx: ctx, message: event.Message, moment: moment, content: event.Content, files: files}
	h.layoutMu.Unlock()
	go func() {
		defer h.finishDecision()
		copied := h.present(ctx, pending, event)
		cancel()
		var result any
		if moment == nil {
			h.layoutMu.Lock()
			sent := pending.share.sent
			h.layoutMu.Unlock()
			result = activityShareResult(copied, sent)
		}
		if !h.post(cmd.reply(result)) {
			h.lease.revoke()
		}
	}()
	return nil
}

func (s *AppService) SendMainActivityShare(ctx context.Context, id, requestID string, channel snowflake.ID, audience state.GameInviteAudience, note, document string) error {
	h, err := s.mainActivity(ctx, id, document)
	if err != nil {
		return err
	}
	return h.sendShare(ctx, requestID, channel, audience, note)
}

func (h *mainActivityHost) startShare(ctx context.Context, requestID string, preview bool) (*mainActivityShare, context.Context, func(), error) {
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	d := h.pending
	if d == nil || d.id != requestID || d.answered || d.share == nil || d.share.cancel != nil || d.share.ctx.Err() != nil ||
		ctx.Err() != nil || !h.lease.valid() || preview != (d.share.moment != nil && len(d.share.files) == 0) {
		return nil, nil, nil, errors.New("activity share expired or unavailable")
	}
	share := d.share
	timeout := 15 * time.Second
	if share.moment != nil || len(share.files) != 0 {
		timeout = time.Minute
	}
	call, cancel := context.WithTimeout(share.ctx, timeout)
	share.cancel = cancel
	stop := context.AfterFunc(ctx, cancel)
	return share, call, func() {
		stop()
		cancel()
		h.layoutMu.Lock()
		share.cancel = nil
		h.layoutMu.Unlock()
	}, nil
}

func (h *mainActivityHost) sendShare(ctx context.Context, requestID string, channel snowflake.ID, audience state.GameInviteAudience, note string) error {
	share, call, finish, err := h.startShare(ctx, requestID, false)
	if err != nil {
		return err
	}
	defer finish()
	limit := 5
	if share.moment != nil {
		limit = 10
	}
	message := share.message
	if note != "" {
		if share.content == nil || !validDialogText(note, share.content.Limit, true) {
			return errors.New("invalid activity forwarding note")
		}
		message += "\n" + note
		if !validDialogText(message, share.content.Limit, true) {
			return errors.New("activity message too long")
		}
	}
	if len(share.attempted) != 0 && share.note != note {
		return errors.New("activity forwarding note changed")
	}
	if len(share.attempted) >= limit || slices.Contains(share.attempted, channel) {
		return errors.New("activity share already used")
	}
	started := false
	check := func() error {
		if ctx.Err() != nil || call.Err() != nil || !h.lease.valid() ||
			!h.session.State().CanShareActivity(h.account, h.sessionID, channel, audience, len(share.files) != 0) {
			return errors.New("activity share destination changed")
		}
		if !started {
			share.attempted = append(share.attempted, channel)
			share.note = note
			started = true
		}
		return nil
	}
	if err := h.rest.SendActivityShare(call, h.account, channel, message, share.files, check); err != nil {
		return err
	}
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	if call.Err() != nil || ctx.Err() != nil || !h.lease.valid() {
		return context.Canceled
	}
	share.sent = true
	return nil
}
