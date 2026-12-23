package rest

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"strconv"
	"strings"
	"testing"

	"github.com/Wailscord/app/internal/clips"
	"github.com/Wailscord/app/internal/discord/httpx"
)

const draftTime = "2030-01-02T03:04:05.006Z"

func TestClipDraftRejectedBeforeUpload(t *testing.T) {
	for name, invalidate := range map[string]func(*ClipDelivery){
		"missing clips":  func(m *ClipDelivery) { m.Files, m.Draft.Slots = nil, nil },
		"missing slot":   func(m *ClipDelivery) { m.Draft.Slots = m.Draft.Slots[:1] },
		"duplicate slot": func(m *ClipDelivery) { m.Draft.Slots[0].Index = 2 },
		"reverse order":  func(m *ClipDelivery) { m.Draft.Slots[0].Index = 3 },
		"negative slot":  func(m *ClipDelivery) { m.Draft.Slots[0].Index = -1 },
		"past end":       func(m *ClipDelivery) { m.Draft.Slots[1].Index = 4 },
		"eleven uploads": func(m *ClipDelivery) {
			for len(m.Draft.Files) < 9 {
				m.Draft.Files = append(m.Draft.Files, m.Draft.Files[0])
			}
		},
		"scheduled TTS":         func(m *ClipDelivery) { m.Draft.ScheduledTimestamp = draftTime },
		"missing nonce":         func(m *ClipDelivery) { m.Nonce, m.Draft.ScheduledTimestamp, m.Draft.TTS = "", draftTime, false },
		"bad timestamp":         func(m *ClipDelivery) { m.Draft.ScheduledTimestamp, m.Draft.TTS = "later", false },
		"no reply":              func(m *ClipDelivery) { m.Draft.MentionReply, m.Draft.ReplyID = true, 0 },
		"missing bytes":         func(m *ClipDelivery) { m.Draft.Files[1].Data = nil },
		"empty filename":        func(m *ClipDelivery) { m.Draft.Files[1].Name = "  " },
		"relative path":         func(m *ClipDelivery) { m.Draft.Files[1].Name = "../key" },
		"drive path":            func(m *ClipDelivery) { m.Draft.Files[1].Name = `C:\private` },
		"control":               func(m *ClipDelivery) { m.Draft.Files[1].Name = "note\x00.txt" },
		"invalid UTF-8":         func(m *ClipDelivery) { m.Draft.Files[1].Description = "\xff" },
		"invalid type":          func(m *ClipDelivery) { m.Draft.Files[1].ContentType = "not a type" },
		"type control":          func(m *ClipDelivery) { m.Draft.Files[1].ContentType = "text/plain\r\n" },
		"long description":      func(m *ClipDelivery) { m.Draft.Files[1].Description = strings.Repeat("𐐀", 513) },
		"standalone mixed send": func(m *ClipDelivery) { m.Draft = nil },
	} {
		t.Run(name, func(t *testing.T) {
			m := mixedClipDraft()
			invalidate(&m)
			d := &clipSendDoer{}
			read := func(clips.LocalClip) ([]byte, error) {
				t.Fatal("read clip before validating the entire tray")
				return nil, nil
			}
			raw, err := privateClipClient(t, d).SendClips(t.Context(), m, read, t.Context().Err)
			if !errors.Is(err, errClipShare) || raw != nil || len(d.reqs) != 0 {
				t.Fatalf("invalid tray returned %s, %v with %d requests", raw, err, len(d.reqs))
			}
		})
	}
}

func mixedClipDraft() ClipDelivery {
	return ClipDelivery{
		Account: 10, Channel: 201, GuildID: 301, Nonce: "123", Content: "look <@22>", Flags: FlagSuppressNotifications,
		Files: []clips.LocalClip{
			{ID: "local-a", Title: "Run one", ApplicationID: "42", Size: 1, CreatedAt: 1},
			{ID: "local-b", Title: "Final", Size: 3, CreatedAt: 2},
		},
		Draft: &ClipDraft{ReplyID: 77, TTS: true, Slots: []ClipDraftSlot{{Index: 0, Spoiler: true}, {Index: 2}},
			Files: []AttachmentFile{
				{Name: "photo.png", ContentType: "image/png", Spoiler: true, Description: "view", Data: []byte("bb")},
				{Name: "notes.txt", ContentType: "text/plain", Data: []byte("dddd")},
			},
		},
	}
}

const mixedReceiptFiles = `[{"id":"1","filename":"SPOILER_Run_one.mp4"},{"id":"2","filename":"photo.png"},{"id":"3","filename":"Final.mp4"},{"id":"4","filename":"notes.txt"}]`
const mixedMessage = `{"id":"888","channel_id":"201","author":{"id":"10"},"nonce":"123","attachments":` + mixedReceiptFiles + `}`
const mixedScheduled = `{"user_id":"10","scheduled_message_id":"888","send_at_timestamp":"2030-01-02T03:04:05.006000+00:00","state":0,"create_args":{"channel_id":"201","content":"look <@22>","flags":4096},"attachment_uploads":` + mixedReceiptFiles + `,"message_preview":` + mixedMessage + `}`

var mixedMetadata = [...]string{
	`"filename":"Run_one.mp4","original_content_type":"video/mp4","is_clip":true,"title":"Run one","application_id":"42","clip_created_at":"1970-01-01T00:00:00.001Z","clip_participant_ids":[]`,
	`"filename":"photo.png","original_content_type":"image/png"`,
	`"filename":"Final.mp4","original_content_type":"video/mp4","is_clip":true,"title":"Final","clip_created_at":"1970-01-01T00:00:00.002Z","clip_participant_ids":[]`,
	`"filename":"notes.txt","original_content_type":"text/plain"`,
}

func assertDraftJSON(t *testing.T, got, want string) {
	t.Helper()
	var a, b any
	if json.Unmarshal([]byte(got), &a) != nil || json.Unmarshal([]byte(want), &b) != nil || !reflect.DeepEqual(a, b) {
		t.Fatalf("request = %s, want %s", got, want)
	}
}

func mixedDraftTransport(t *testing.T, receipt string) (*clipSendDoer, func(clips.LocalClip) ([]byte, error)) {
	t.Helper()
	d := &clipSendDoer{}
	for i := range mixedMetadata {
		d.resps = append(d.resps, clipReply(fmt.Sprintf(`{"attachments":[{"upload_url":"https://uploads.discordapp.net/file?sig=%d","upload_filename":"key/%d"}]}`, i, i)))
	}
	d.resps = append(d.resps, clipReply(receipt))
	puts := 0
	d.put = func(_ context.Context, url string, data []byte) error {
		if len(d.reqs) != puts+1 || url != fmt.Sprintf("https://uploads.discordapp.net/file?sig=%d", puts) || string(data) != [...]string{"a", "bb", "ccc", "dddd"}[puts] {
			t.Fatalf("unexpected upload %d: %s %q after %d requests", puts, url, data, len(d.reqs))
		}
		puts++
		return nil
	}
	read := func(file clips.LocalClip) ([]byte, error) {
		switch {
		case puts == 0 && file.ID == "local-a":
			return []byte("a"), nil
		case puts == 2 && file.ID == "local-b":
			return []byte("ccc"), nil
		}
		t.Fatalf("read %s after %d uploads", file.ID, puts)
		return nil, nil
	}
	return d, read
}

func TestClipDraftMixedRequests(t *testing.T) {
	for _, tc := range []struct{ name, receipt, path, location, fields string }{
		{"send", mixedMessage, "/channels/201/messages", `{"location":"chat_input"}`,
			`"mobile_network_type":"unknown","nonce":"123","tts":true,"message_reference":{"guild_id":"301","channel_id":"201","message_id":"77"},"allowed_mentions":{"parse":["users","roles","everyone"],"replied_user":false}`},
		{"schedule", mixedScheduled, "/users/@me/scheduled-messages", "",
			`"channel_id":"201","scheduled_timestamp":"` + draftTime + `","message_reference":{"channel_id":"201","message_id":"77"}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			m := mixedClipDraft()
			if tc.name == "schedule" {
				m.GuildID, m.Draft.TTS, m.Draft.MentionReply, m.Draft.ScheduledTimestamp = 0, false, true, draftTime
			}
			d, read := mixedDraftTransport(t, tc.receipt)
			raw, err := privateClipClient(t, d).SendClips(t.Context(), m, read, t.Context().Err)
			if err != nil || string(raw) != tc.receipt || len(d.reqs) != 5 {
				t.Fatalf("delivery: %s, %v with %d requests", raw, err, len(d.reqs))
			}
			for _, req := range d.reqs {
				if req.method != "POST" || req.noAuth || req.header.Get("Authorization") != "login" {
					t.Fatal("expected authenticated POST")
				}
			}
			var attachments []string
			for i, meta := range mixedMetadata {
				req := d.reqs[i]
				var slot struct{ Files []struct{ ID string } }
				if req.path != "/channels/201/attachments" || json.Unmarshal([]byte(req.body), &slot) != nil || len(slot.Files) != 1 {
					t.Fatalf("reservation %d = %s %s", i, req.path, req.body)
				}
				id := slot.Files[0].ID
				if n, err := strconv.ParseUint(id, 10, 64); err != nil || n == 0 {
					t.Fatalf("invalid reservation ID %q", id)
				}
				reservation := meta
				if i == 1 || i == 3 {
					reservation += `,"is_clip":false`
				}
				assertDraftJSON(t, req.body, fmt.Sprintf(`{"files":[{%s,"file_size":%d,"id":"%s"}]}`, reservation, i+1, id))
				if i < 2 {
					meta += `,"is_spoiler":true`
				}
				if i == 1 {
					meta += `,"description":"view"`
				}
				attachments = append(attachments, fmt.Sprintf(`{%s,"id":"%d","uploaded_filename":"key/%d"}`, meta, i, i))
			}
			last := d.reqs[4]
			location, err := base64.StdEncoding.DecodeString(last.header.Get("X-Context-Properties"))
			if err != nil || string(location) != tc.location || last.path != tc.path {
				t.Fatalf("message route %s, location %s", last.path, location)
			}
			assertDraftJSON(t, last.body, `{`+tc.fields+`,"content":"look <@22>","flags":4096,"attachments":[`+strings.Join(attachments, ",")+`]}`)
		})
	}
}

func TestClipDraftRejectsUnexpectedReceipts(t *testing.T) {
	for _, tc := range []struct{ name, receipt, replace, with string }{
		{"wrong author", mixedScheduled, `"user_id":"10"`, `"user_id":"11"`},
		{"missing ID", mixedScheduled, `"scheduled_message_id":"888"`, `"scheduled_message_id":null`},
		{"wrong destination", mixedScheduled, `"channel_id":"201"`, `"channel_id":"202"`},
		{"wrong time", mixedScheduled, `05.006000`, `05.006001`},
		{"wrong scheduled file", mixedScheduled, `photo.png`, `other.png`},
		{"wrong preview", mixedScheduled, `"author":{"id":"10"}`, `"author":{"id":"11"}`},
		{"sent instead of scheduled", mixedScheduled, mixedScheduled, mixedMessage},
		{"scheduled instead of sent", mixedMessage, mixedMessage, mixedScheduled},
		{"not a spoiler", mixedMessage, `Final.mp4`, `SPOILER_Final.mp4`},
		{"wrong spoiler", mixedMessage, `SPOILER_Run_one.mp4`, `SPOILER_Final.mp4`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			m := mixedClipDraft()
			if tc.receipt == mixedScheduled {
				m.Draft.TTS, m.Draft.ScheduledTimestamp = false, draftTime
			}
			d, read := mixedDraftTransport(t, strings.Replace(tc.receipt, tc.replace, tc.with, 1))
			raw, err := privateClipClient(t, d).SendClips(t.Context(), m, read, t.Context().Err)
			if !errors.Is(err, errClipShare) || raw != nil || len(d.reqs) != 5 {
				t.Fatalf("unexpected receipt returned %s, %v with %d requests", raw, err, len(d.reqs))
			}
		})
	}
}

func TestClipDraftAuthorityAndFailure(t *testing.T) {
	for _, tc := range []struct {
		name              string
		requests, uploads int
	}{
		{"after clip", 1, 1}, {"after ordinary reservation", 2, 1}, {"ordinary PUT failed", 2, 2},
		{"after final PUT", 4, 4}, {"after schedule", 5, 4}, {"schedule failed", 5, 4},
	} {
		t.Run(tc.name, func(t *testing.T) {
			m := mixedClipDraft()
			m.Draft.TTS, m.Draft.ScheduledTimestamp = false, draftTime
			d, read := mixedDraftTransport(t, mixedScheduled)
			put := d.put
			puts := 0
			d.put = func(ctx context.Context, url string, data []byte) error {
				puts++
				if tc.name == "ordinary PUT failed" && puts == 2 {
					return errors.New("private signed URL")
				}
				return put(ctx, url, data)
			}
			if tc.name == "schedule failed" {
				d.resps[4] = func() (*httpx.Response, error) {
					return nil, &httpx.APIError{Status: 502, Code: 640003, Body: []byte("private"), Message: "private"}
				}
			}
			check := func() error {
				if !strings.HasSuffix(tc.name, "failed") && len(d.reqs) == tc.requests && puts == tc.uploads {
					return errors.New("private reason")
				}
				return nil
			}
			raw, err := privateClipClient(t, d).SendClips(t.Context(), m, read, check)
			if err == nil || raw != nil || len(d.reqs) != tc.requests || puts != tc.uploads || strings.Contains(err.Error(), "private") {
				t.Fatalf("returned %s, %v with %d requests and %d uploads", raw, err, len(d.reqs), puts)
			}
			if tc.name == "schedule failed" {
				if api, ok := errors.AsType[*httpx.APIError](err); !ok || api.Status != 502 || api.Code != 640003 || api.Body != nil || api.Message != "" {
					t.Fatal("expected only the public status and scheduling error code")
				}
			}
		})
	}
}
