package rest

import (
	"context"
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/Wailscord/app/internal/clips"
	"github.com/Wailscord/app/internal/discord/httpx"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

var errClipShare = errors.New("could not share clips")

func (c *Client) ShareDM(ctx context.Context, channel snowflake.ID) (*types.Channel, error) {
	raw, err := c.raw(ctx, call{method: http.MethodGet, path: Endpoints.Channel(channel.String()), omitTrace: true})
	var dm types.Channel
	if err != nil || jsonv2.Unmarshal(raw, &dm) != nil || dm.ID != channel || dm.Type != types.ChannelDM {
		return nil, errors.New("direct message unavailable")
	}
	return &dm, nil
}

type ClipDelivery struct {
	Account, Channel, GuildID snowflake.ID
	Nonce, Content            string
	Flags                     int
	Files                     []clips.LocalClip
	Draft                     *ClipDraft
	Source                    io.Reader
}

type clipMetadata struct {
	IsClip         bool      `json:"is_clip"`
	Title          string    `json:"title"`
	ApplicationID  string    `json:"application_id,omitempty"`
	CreatedAt      string    `json:"clip_created_at"`
	ParticipantIDs [0]string `json:"clip_participant_ids"`
}

type clipUpload struct {
	Filename string `json:"filename"`
	FileSize int    `json:"file_size"`
	ID       string `json:"id"`
	clipMetadata
	OriginalContentType string `json:"original_content_type"`
}

type clipAttachment struct {
	Attachment
	*clipMetadata
}

func (a *clipAttachment) matches(name string) bool {
	return name == a.Filename || a.IsSpoiler && !strings.HasPrefix(a.Filename, "SPOILER_") && name == "SPOILER_"+a.Filename
}

func clipFilename(title string, created time.Time) string {
	name := strings.Map(func(r rune) rune {
		switch {
		case r == ' ':
			return '_'
		case 'a' <= r && r <= 'z', 'A' <= r && r <= 'Z', '0' <= r && r <= '9', r == '-', r == '_', r == '.':
			return r
		}
		return -1
	}, strings.TrimSpace(title))
	if name == "" {
		name = created.Format("Clip_-_20060102_150405")
	}
	return name + ".mp4"
}

func clipRequestError(err error) error {
	if api, ok := errors.AsType[*httpx.APIError](err); ok {
		return &httpx.APIError{Status: api.Status, Code: api.Code}
	}
	return errClipShare
}

func (c *Client) SendClips(ctx context.Context, m ClipDelivery, read func(clips.LocalClip) ([]byte, error), check func() error) (json.RawMessage, error) {
	if m.Account == 0 || m.Channel == 0 || m.Nonce == "" || len(m.Files) > 10 {
		return nil, errClipShare
	}
	params := SendMessageParams{Content: m.Content, Nonce: m.Nonce, Flags: m.Flags, Location: LocationInstantUpload}
	if d := m.Draft; d != nil {
		if !d.Valid(len(m.Files)) || (d.Input != "") != (m.Source != nil) {
			return nil, errClipShare
		}
		params.Location, params.TTS, params.StickerIDs = LocationChatInput, d.TTS, d.StickerIDs
		if d.ReplyID != 0 {
			params.MessageReference = &MessageReference{GuildID: m.GuildID, ChannelID: m.Channel, MessageID: d.ReplyID}
			if !d.MentionReply {
				params.AllowedMentions = NoReplyPing()
			}
		}
	} else if len(m.Files) == 0 {
		if strings.TrimSpace(m.Content) == "" {
			return nil, errClipShare
		}
		params.Location = LocationForwarding
		params.AllowedMentions = &AllowedMentions{Parse: []string{}}
	} else if m.Content != "" {
		return nil, errClipShare
	}

	attachments, err := c.uploadClipTray(ctx, &m, read, check)
	if err != nil {
		return nil, err
	}
	cl := call{method: http.MethodPost, omitTrace: true, timeout: time.Minute}
	if m.Draft != nil && m.Draft.ScheduledTimestamp != "" {
		cl.path = Endpoints.ScheduledMessages()
		cl.body = struct {
			ChannelID          snowflake.ID      `json:"channel_id"`
			Content            string            `json:"content"`
			ScheduledTimestamp string            `json:"scheduled_timestamp"`
			Flags              int               `json:"flags"`
			MessageReference   *MessageReference `json:"message_reference,omitempty"`
			AllowedMentions    *AllowedMentions  `json:"allowed_mentions,omitempty"`
			StickerIDs         []snowflake.ID    `json:"sticker_ids,omitempty"`
			Attachments        []clipAttachment  `json:"attachments"`
		}{m.Channel, m.Content, m.Draft.ScheduledTimestamp, m.Flags, params.MessageReference, params.AllowedMentions, params.StickerIDs, attachments}
	} else {
		cl.path, cl.context = Endpoints.Messages(m.Channel.String()), Location(params.Location)
		cl.body = struct {
			sendBody
			Attachments []clipAttachment `json:"attachments,omitempty"`
		}{c.sendBody(&params), attachments}
	}
	if check() != nil {
		return nil, errClipShare
	}
	raw, err := c.raw(ctx, cl)
	if check() != nil {
		return nil, errClipShare
	}
	if err != nil {
		return nil, clipRequestError(err)
	}
	if !m.matchesReceipt(raw, attachments) {
		return nil, errClipShare
	}
	return raw, nil
}

func (m *ClipDelivery) matchesReceipt(raw json.RawMessage, attachments []clipAttachment) bool {
	var created shareReceipt
	if m.Draft != nil && m.Draft.ScheduledTimestamp != "" {
		var record struct {
			UserID     string    `json:"user_id"`
			ID         string    `json:"scheduled_message_id"`
			SendAt     time.Time `json:"send_at_timestamp"`
			CreateArgs struct {
				ChannelID string `json:"channel_id"`
			} `json:"create_args"`
			Preview *shareReceipt `json:"message_preview"`
			Uploads []struct {
				Filename string `json:"filename"`
			} `json:"attachment_uploads"`
		}
		if jsonv2.Unmarshal(raw, &record) != nil || record.UserID != m.Account.String() || record.CreateArgs.ChannelID != m.Channel.String() {
			return false
		}
		id, err := snowflake.Parse(record.ID)
		when, _ := time.Parse(draftTimeLayout, m.Draft.ScheduledTimestamp)
		if err != nil || id == 0 || id.String() != record.ID || !record.SendAt.Equal(when) {
			return false
		}
		if record.Uploads != nil {
			if len(record.Uploads) != len(attachments) {
				return false
			}
			for i, upload := range record.Uploads {
				if !attachments[i].matches(upload.Filename) {
					return false
				}
			}
		}
		if record.Preview == nil {
			return true
		}
		created = *record.Preview
		if created.ChannelID != m.Channel || created.Author.ID != m.Account || len(created.Attachments) != len(attachments) {
			return false
		}
	} else if !created.matches(raw, m.Account, m.Channel, m.Nonce, len(attachments)) {
		return false
	}
	for i, attachment := range created.Attachments {
		if attachment.ID == 0 || !attachments[i].matches(attachment.Filename) {
			return false
		}
	}
	return true
}

func (c *Client) uploadClipTray(ctx context.Context, m *ClipDelivery, read func(clips.LocalClip) ([]byte, error), check func() error) ([]clipAttachment, error) {
	count := len(m.Files)
	d := m.Draft
	if d != nil {
		count += len(d.Files)
	}
	attachments := make([]clipAttachment, count)
	nextClip := 0
	for i := range attachments {
		a := &attachments[i]
		a.ID = strconv.Itoa(i)
		if d != nil && (nextClip == len(d.Slots) || d.Slots[nextClip].Index != i) {
			if err := c.uploadOrdinary(ctx, m.Channel, &a.Attachment, &d.Files[i-nextClip], m.Source, check); err != nil {
				return nil, err
			}
			continue
		}
		if check() != nil {
			return nil, errClipShare
		}
		clip := m.Files[nextClip]
		data, err := read(clip)
		if err != nil || len(data) == 0 || len(data) != clip.Size {
			return nil, errClipShare
		}
		created := time.UnixMilli(clip.CreatedAt).UTC()
		a.Filename = clipFilename(clip.Title, created)
		a.OriginalContentType = "video/mp4"
		a.clipMetadata = &clipMetadata{IsClip: true, Title: clip.Title, ApplicationID: clip.ApplicationID,
			CreatedAt: created.Format("2006-01-02T15:04:05.000Z")}
		if d != nil {
			a.IsSpoiler = d.Slots[nextClip].Spoiler
		}
		nextClip++
		if err := c.uploadClipAttachment(ctx, m.Channel, a, data, check); err != nil {
			return nil, err
		}
	}
	return attachments, nil
}

func (c *Client) uploadClipAttachment(ctx context.Context, channel snowflake.ID, a *clipAttachment, data []byte, check func() error) error {
	uploader, ok := c.d.(interface {
		PutActivityMoment(context.Context, string, []byte) error
	})
	if !ok || check() != nil {
		return errClipShare
	}
	file := clipUpload{
		Filename: a.Filename, FileSize: len(data), ID: strconv.FormatUint(uploadCounter.Add(1), 10),
		clipMetadata: *a.clipMetadata, OriginalContentType: a.OriginalContentType,
	}
	body := struct {
		Files [1]clipUpload `json:"files"`
	}{[1]clipUpload{file}}
	slot, err := c.requestUpload(ctx, channel, call{body: body, omitTrace: true})
	if check() != nil {
		return errClipShare
	}
	if err != nil {
		return clipRequestError(err)
	}
	if !validUploadFilename(slot.UploadFilename) || uploader.PutActivityMoment(ctx, slot.UploadURL, data) != nil {
		return errClipShare
	}
	a.UploadedFilename = slot.UploadFilename
	return nil
}
