package rest

import (
	"mime"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/Wailscord/app/sdk/snowflake"
)

type ClipDraft struct {
	Slots              []ClipDraftSlot  `json:"slots"`
	Files              []AttachmentFile `json:"files"`
	Input              string           `json:"input,omitempty"`
	ReplyID            snowflake.ID     `json:"reply_id,omitempty"`
	MentionReply       bool             `json:"mention_reply,omitempty"`
	TTS                bool             `json:"tts,omitempty"`
	ScheduledTimestamp string           `json:"scheduled_timestamp,omitempty"`
	StickerIDs         []snowflake.ID   `json:"sticker_ids,omitempty"`
}

type ClipDraftSlot struct {
	Index   int  `json:"index"`
	Spoiler bool `json:"spoiler"`
}

type AttachmentFile struct {
	Name        string `json:"name"`
	ContentType string `json:"contentType"`
	Spoiler     bool   `json:"spoiler"`
	Description string `json:"description"`
	Data        []byte `json:"data,omitempty"`
	Size        int    `json:"size,omitempty"`
}

const draftTimeLayout = "2006-01-02T15:04:05.000Z07:00"

func (d *ClipDraft) Valid(count int) bool {
	if d == nil || count < 1 || count > 10 || len(d.Slots) != count || len(d.Files) > 10-count || d.MentionReply && d.ReplyID == 0 || len(d.StickerIDs) > 3 || slices.Contains(d.StickerIDs, 0) {
		return false
	}
	if d.ScheduledTimestamp != "" {
		if _, err := time.Parse(draftTimeLayout, d.ScheduledTimestamp); err != nil || d.TTS {
			return false
		}
	}
	previous := -1
	for _, slot := range d.Slots {
		if slot.Index <= previous || slot.Index >= count+len(d.Files) {
			return false
		}
		previous = slot.Index
	}
	if len(d.Files) == 0 {
		return d.Input == ""
	}
	_, _, ok := AttachmentSizes(d.Files, d.Input != "")
	return ok
}

func AttachmentSizes(files []AttachmentFile, stream bool) (largest int, total int64, valid bool) {
	if len(files) == 0 || len(files) > 10 {
		return 0, 0, false
	}
	for i := range files {
		f := &files[i]
		if !f.valid() || (stream && (f.Size <= 0 || f.Size > 1<<30 || len(f.Data) != 0)) ||
			(!stream && (len(f.Data) == 0 || f.Size != 0)) {
			return 0, 0, false
		}
		size := max(f.Size, len(f.Data))
		largest = max(largest, size)
		total += int64(size)
	}
	return largest, total, total <= 1<<30 && (stream || total <= 1<<20)
}

func (f *AttachmentFile) valid() bool {
	name := strings.TrimSpace(f.Name)
	if name == "" || name == "." || name == ".." ||
		len(f.Name) > 1024 || !utf8.ValidString(f.Name) || strings.ContainsAny(f.Name, `/\:`) || strings.IndexFunc(f.Name, unicode.IsControl) >= 0 {
		return false
	}
	if f.ContentType != "" {
		if len(f.ContentType) > 256 || !utf8.ValidString(f.ContentType) || strings.IndexFunc(f.ContentType, unicode.IsControl) >= 0 {
			return false
		}
		if mediaType, _, err := mime.ParseMediaType(f.ContentType); err != nil || !strings.Contains(mediaType, "/") {
			return false
		}
	}
	remaining := 1024
	for _, r := range f.Description {
		remaining -= utf16.RuneLen(r)
		if remaining < 0 || unicode.IsControl(r) && r != '\n' && r != '\r' && r != '\t' {
			return false
		}
	}
	return utf8.ValidString(f.Description)
}
