package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Wailscord/app/internal/clips"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

func TestSendClipsBinding(t *testing.T) {
	const reviewed = `{"account_id":"10","session_id":"s","nonce":"123","flags":0,"content":"","clip_audience":{"type":0,"guildId":"100"},"local_clips":[{"id":"movie","revision":0,"title":"Clip"}]}`
	var input ClipMessage
	if err := json.Unmarshal([]byte(reviewed), &input); err != nil || len(input.Clips) != 1 || input.Clips[0].Revision == nil || *input.Clips[0].Revision != 0 {
		t.Fatalf("initial clip version not accepted: %v", err)
	}
	service := &AppService{c: &Core{}}
	if _, err := service.SendClips(t.Context(), 101, input, "stale"); !errors.Is(err, errNoApp) {
		t.Fatalf("unapproved document returned %v, want errNoApp", err)
	}
	for _, extra := range []string{`"data":"private"`, `"path":"private"`, `"application_id":"999"`, `"clip_participant_ids":["1"]`, `"revision":1`} {
		payload := strings.Replace(reviewed, `"id":"movie"`, `"id":"movie",`+extra, 1)
		if err := json.Unmarshal([]byte(payload), &input); err == nil || strings.Contains(err.Error(), "private") {
			t.Error("accepted or echoed renderer-supplied media or metadata")
		}
	}
	if json.Unmarshal([]byte(strings.Replace(reviewed, `"flags":0`, `"attachments":[{"uploaded_filename":"key"}]`, 1)), &input) == nil {
		t.Fatal("accepted an arbitrary attachment")
	}
	for _, draft := range []string{
		`{"files":[{"path":"private"}]}`, `{"files":[{"uploaded_filename":"private"}]}`,
		`{"slots":[{"upload_url":"private"}]}`, `{"reply_channel_id":"private"}`, `{"allowed_mentions":{}}`,
	} {
		payload := strings.Replace(reviewed, `"flags":0`, `"clip_draft":`+draft, 1)
		if err := json.Unmarshal([]byte(payload), &input); err == nil || strings.Contains(err.Error(), "private") {
			t.Fatal("accepted or echoed an unreviewed field in the draft")
		}
	}
}

type shareGallery struct {
	st     *state.State
	file   clips.LocalClip
	onRead func()
}

func (g *shareGallery) State() *state.State { return g.st }

func (g *shareGallery) LocalClips(_ context.Context, account snowflake.ID, session string) ([]clips.LocalClip, error) {
	if account != 10 || session != "s" {
		return nil, context.Canceled
	}
	return []clips.LocalClip{g.file}, nil
}

func (g *shareGallery) CheckClipRevision(ctx context.Context, account snowflake.ID, session, id string, revision uint32) error {
	if account != 10 || session != "s" || id != g.file.ID || revision != g.file.Revision {
		return context.Canceled
	}
	return ctx.Err()
}

func (g *shareGallery) ReadClipRevision(ctx context.Context, account snowflake.ID, session, id string, revision uint32) (clips.LocalClip, []byte, error) {
	if err := g.CheckClipRevision(ctx, account, session, id, revision); err != nil {
		return clips.LocalClip{}, nil, err
	}
	file := g.file
	if g.onRead != nil {
		g.onRead()
	}
	return file, []byte("edit"), nil
}

func clipShareFixture(t *testing.T) (*shareGallery, ClipMessage) {
	t.Helper()
	g := &shareGallery{st: state.New(), file: clips.LocalClip{ID: "movie", Revision: 2, Title: "Final", CreatedAt: 1700000000000, DurationMS: 1000, Size: 4}}
	if err := g.st.Apply("READY", json.RawMessage(`{"session_id":"s","user":{"id":"10"},"guilds":[{"id":"100","owner_id":"20",
		"roles":[{"id":"100","permissions":"35840"}],"members":[{"user_id":"10"}],"channels":[{"id":"101","type":0}]}],
		"private_channels":[{"id":"202","type":3,"recipients":[{"id":"11"},{"id":"12"}]}]}`)); err != nil {
		t.Fatal(err)
	}
	return g, ClipMessage{Account: 10, Session: "s", Nonce: "123", Audience: state.GameInviteAudience{GuildID: 100},
		Clips: []ClipSelection{{ID: "movie", Revision: new(uint32(2)), Title: "Final"}}}
}

func TestSendClipsRejectsInvalidSelection(t *testing.T) {
	for _, reason := range []string{"missing revision", "old revision", "wrong title", "empty default", "long default", "duplicate", "too many", "empty list", "mixed", "wrong account", "wrong session", "missing nonce", "flags", "tag", "too large", "too long", "blank note", "long note"} {
		t.Run(reason, func(t *testing.T) {
			g, in := clipShareFixture(t)
			switch reason {
			case "missing revision":
				g.file.Revision, in.Clips[0].Revision = 0, nil
			case "old revision":
				in.Clips[0].Revision = new(uint32(1))
			case "wrong title":
				in.Clips[0].Title = "Not reviewed"
			case "empty default":
				g.file.Title, in.Clips[0].Title = "", ""
			case "long default":
				g.file.Title, in.Clips[0].Title = "", strings.Repeat("a", 201)
			case "duplicate":
				in.Clips = append(in.Clips, in.Clips[0])
			case "too many":
				in.Clips = make([]ClipSelection, 11)
			case "empty list":
				in.Clips = []ClipSelection{}
			case "mixed":
				in.Content = "caption"
			case "wrong account":
				in.Account = 11
			case "wrong session":
				in.Session = "old"
			case "missing nonce":
				in.Nonce = ""
			case "flags":
				in.Flags = 1 << 13
			case "tag":
				g.file.ApplicationID = "not an app"
			case "too large":
				g.file.Size = 24<<20 + 1
			case "too long":
				g.file.DurationMS = 30001
			case "blank note":
				in.Clips, in.Content = nil, " \n"
			case "long note":
				in.Clips, in.Content = nil, strings.Repeat("a", 2001)
			}
			g.onRead = func() { t.Fatal("read a movie despite invalid selection") }
			d := momentTransport{imageTransport: func(context.Context, *httpx.Request) (*httpx.Response, error) {
				t.Fatal("started delivery despite invalid selection")
				return nil, nil
			}}
			cmd := gameCommand{ctx: t.Context(), rest: rest.New(d), valid: t.Context().Err}
			if _, err := cmd.sendClips(g, 101, in); err == nil {
				t.Fatal("accepted invalid selection")
			}
		})
	}
}

func mixedClipDraft(t *testing.T) (*shareGallery, ClipMessage) {
	t.Helper()
	g, in := clipShareFixture(t)
	in.Content = "look"
	in.Draft = &rest.ClipDraft{
		Slots: []rest.ClipDraftSlot{{Index: 1}},
		Files: []rest.AttachmentFile{{Name: "note.txt", ContentType: "text/plain", Data: []byte("note")}},
	}
	return g, in
}

func TestSendClipsInvalidDraft(t *testing.T) {
	for _, reason := range []string{"no clip", "bad slot", "duplicate", "wrong game", "old revision", "account", "oversize", "long caption",
		"official", "tts", "mention only", "other channel", "unlisted DM", "malformed", "expired", "too soon", "too late", "scheduled tts", "no nonce"} {
		t.Run(reason, func(t *testing.T) {
			g, in := mixedClipDraft(t)
			d := in.Draft
			at := func(delay time.Duration) string {
				return time.Now().Add(delay).UTC().Format("2006-01-02T15:04:05.000Z")
			}
			switch reason {
			case "no clip":
				in.Clips, d.Slots = nil, nil
			case "bad slot":
				d.Slots[0].Index = 2
			case "duplicate":
				in.Clips = append(in.Clips, in.Clips[0])
				d.Slots = append(d.Slots, rest.ClipDraftSlot{Index: 2})
			case "wrong game":
				g.file.ApplicationName = "missing ID"
			case "old revision":
				g.file.Revision++
			case "account":
				in.Account = 11
			case "oversize":
				d.Input, d.Files[0].Data, d.Files[0].Size = "input", nil, 20<<20+1
			case "long caption":
				in.Content = strings.Repeat("\U00010000", 1000) + "a"
			case "official":
				in.Flags = guildOfficial
			case "tts":
				d.TTS = true
			case "mention only":
				d.MentionReply = true
			case "other channel":
				if err := g.st.PutMessages(202, json.RawMessage(`[{"id":"321"}]`)); err != nil {
					t.Fatal(err)
				}
				d.ReplyID = 321
			case "unlisted DM":
				in.Audience = state.GameInviteAudience{Type: 1, RecipientIDs: []snowflake.ID{11}}
			case "malformed":
				d.ScheduledTimestamp = "soon"
			case "expired":
				d.ScheduledTimestamp = at(-time.Hour)
			case "too soon":
				d.ScheduledTimestamp = at(9 * time.Minute)
			case "too late":
				d.ScheduledTimestamp = at(193 * time.Hour)
			case "scheduled tts":
				d.ScheduledTimestamp, d.TTS = at(time.Hour), true
			case "no nonce":
				d.ScheduledTimestamp, in.Nonce = at(time.Hour), ""
			}
			g.onRead = func() { t.Fatal("read a movie for a rejected draft") }
			transport := momentTransport{imageTransport: func(context.Context, *httpx.Request) (*httpx.Response, error) {
				t.Fatal("made a request for a rejected draft")
				return nil, nil
			}}
			cmd := gameCommand{ctx: t.Context(), rest: rest.New(transport), valid: t.Context().Err}
			channel := snowflake.ID(101)
			if reason == "unlisted DM" {
				channel = 201
			}
			if _, err := cmd.sendClips(g, channel, in); err == nil {
				t.Fatal("accepted invalid draft")
			}
		})
	}
}

func TestSendClipsMixedDraft(t *testing.T) {
	for _, reason := range []string{"immediate", "scheduled", "expired during upload", "reply deleted", "tts revoked", "downgrade", "edited", "left guild"} {
		t.Run(reason, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				g, in := mixedClipDraft(t)
				if err := g.st.Apply("CHANNEL_UPDATE", json.RawMessage(`{"id":"101","permission_overwrites":[{"id":"10","type":1,"allow":"69632"}]}`)); err != nil {
					t.Fatal(err)
				}
				if err := g.st.PutMessages(101, json.RawMessage(`[{"id":"321","author":{"id":"11"}}]`)); err != nil {
					t.Fatal(err)
				}
				in.Draft.ReplyID = 321
				if reason == "scheduled" || reason == "expired during upload" {
					in.Draft.ScheduledTimestamp = time.Now().UTC().Add(10 * time.Minute).Format("2006-01-02T15:04:05.000Z")
				} else {
					in.Draft.TTS = true
				}
				if reason == "downgrade" {
					if err := g.st.Apply("USER_UPDATE", json.RawMessage(`{"id":"10","premium_type":2}`)); err != nil {
						t.Fatal(err)
					}
					in.Content = strings.Repeat("x", 4000)
				}
				var puts, posts int
				transport := momentTransport{}
				transport.imageTransport = func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
					if req.Path == "/channels/101/attachments" {
						var body struct{ Files []rest.UploadFile }
						if json.NewDecoder(req.Body).Decode(&body) != nil || len(body.Files) != 1 {
							t.Fatal("unexpected reservation")
						}
						return &httpx.Response{Status: 200, Body: fmt.Appendf(nil, `{"attachments":[{"upload_url":"https://uploads.discordapp.net/key","upload_filename":"key/%s"}]}`, body.Files[0].Filename)}, nil
					}
					posts++
					return clipDraftReceipt(t, req, in.Draft), nil
				}
				transport.put = func(_ context.Context, _ string, _ []byte) error {
					puts++
					switch reason {
					case "scheduled":
						time.Sleep(time.Second)
					case "expired during upload":
						time.Sleep(10 * time.Minute)
					case "reply deleted":
						return g.st.Apply("MESSAGE_DELETE", json.RawMessage(`{"channel_id":"101","id":"321"}`))
					case "tts revoked":
						return g.st.Apply("CHANNEL_UPDATE", json.RawMessage(`{"id":"101","permission_overwrites":[{"id":"10","type":1,"allow":"65536"}]}`))
					case "downgrade":
						return g.st.Apply("USER_UPDATE", json.RawMessage(`{"id":"10","premium_type":0}`))
					case "edited":
						g.file.Revision++
					case "left guild":
						return g.st.Apply("GUILD_MEMBER_REMOVE", json.RawMessage(`{"guild_id":"100","user":{"id":"10"}}`))
					}
					return nil
				}
				cmd := gameCommand{ctx: t.Context(), rest: rest.New(transport), valid: t.Context().Err}
				res, err := cmd.sendClips(g, 101, in)
				if reason == "immediate" || reason == "scheduled" {
					if err != nil || res.Status != 200 || puts != 2 || posts != 1 {
						t.Fatalf("delivery: %v, status %d, uploads %d, posts %d", err, res.Status, puts, posts)
					}
				} else if err == nil || res.Body != nil || puts != 1 || posts != 0 {
					t.Fatalf("stale draft: %v, uploads %d, posts %d", err, puts, posts)
				}
			})
		})
	}
}

func clipDraftReceipt(t *testing.T, req *httpx.Request, draft *rest.ClipDraft) *httpx.Response {
	t.Helper()
	var raw json.RawMessage
	var body struct {
		Content   string
		TTS       bool
		Reference struct {
			Guild   string `json:"guild_id"`
			Channel string `json:"channel_id"`
			Message string `json:"message_id"`
		} `json:"message_reference"`
		Attachments []struct{ Filename string }
		Scheduled   string `json:"scheduled_timestamp"`
	}
	if req.Method != "POST" || json.NewDecoder(req.Body).Decode(&raw) != nil || json.Unmarshal(raw, &body) != nil ||
		body.Content != "look" || body.TTS != draft.TTS || body.Scheduled != draft.ScheduledTimestamp ||
		body.Reference.Guild != "100" || body.Reference.Channel != "101" || body.Reference.Message != "321" ||
		len(body.Attachments) != 2 || body.Attachments[0].Filename != "note.txt" || body.Attachments[1].Filename != "Final.mp4" {
		t.Fatal("mixed draft lost content, options, reply destination or attachment order")
	}
	if draft.ScheduledTimestamp != "" {
		if req.Path != "/users/@me/scheduled-messages" {
			t.Fatal("scheduled draft sent immediately")
		}
		return &httpx.Response{Status: 200, Body: fmt.Appendf(nil, `{"user_id":"10","scheduled_message_id":"222","send_at_timestamp":"%s","create_args":%s}`, draft.ScheduledTimestamp, raw)}
	}
	if req.Path != "/channels/101/messages" {
		t.Fatal("wrong immediate destination")
	}
	return &httpx.Response{Status: 200, Body: []byte(`{"id":"222","channel_id":"101","author":{"id":"10"},"nonce":"123","attachments":[{"id":"121","filename":"note.txt"},{"id":"122","filename":"Final.mp4"}]}`)}
}

func TestSendClipsRechecksAuthority(t *testing.T) {
	for _, tc := range []struct {
		reason             string
		slots, puts, posts int
	}{
		{"changed after read", 0, 0, 0}, {"permission lost", 1, 0, 0}, {"edited", 1, 0, 0},
		{"deleted", 1, 1, 0}, {"group changed", 1, 1, 0}, {"rotated login", 1, 1, 0},
		{"document closed", 1, 1, 1}, {"denied", 1, 1, 1}, {"sent", 1, 1, 1},
	} {
		t.Run(tc.reason, func(t *testing.T) {
			g, in := clipShareFixture(t)
			channel := snowflake.ID(101)
			if tc.reason == "group changed" {
				channel = 202
				in.Audience = state.GameInviteAudience{Type: 3, RecipientIDs: []snowflake.ID{11, 12}}
			}
			if tc.reason == "changed after read" {
				g.onRead = func() { g.file.Revision++ }
			}
			if tc.reason == "sent" {
				g.file.Title = ""
			}
			var invalid error
			var slots, puts, posts int
			d := momentTransport{}
			d.imageTransport = func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
				if req.Path == "/channels/"+channel.String()+"/attachments" {
					slots++
					switch tc.reason {
					case "permission lost":
						if err := g.st.Apply("CHANNEL_UPDATE", json.RawMessage(`{"id":"101","permission_overwrites":[{"id":"10","type":1,"deny":"32768"}]}`)); err != nil {
							t.Fatal(err)
						}
					case "edited":
						g.file.Revision++
					}
					return &httpx.Response{Status: 200, Body: []byte(`{"attachments":[{"upload_url":"https://uploads.discordapp.net/key","upload_filename":"key/Final.mp4"}]}`)}, nil
				}
				posts++
				if tc.reason == "document closed" {
					invalid = context.Canceled
				}
				if tc.reason == "denied" {
					return nil, &httpx.APIError{Status: 403, Code: 50013, Body: []byte(`{"message":"private"}`)}
				}
				return &httpx.Response{Status: 200, Body: fmt.Appendf(nil, `{"id":"222","channel_id":"%s","author":{"id":"10"},"nonce":"123","attachments":[{"id":"122","filename":"Final.mp4"}]}`, channel)}, nil
			}
			d.put = func(_ context.Context, _ string, data []byte) error {
				puts++
				if string(data) != "edit" {
					t.Fatal("did not upload exactly the approved revision")
				}
				switch tc.reason {
				case "deleted":
					g.file.ID = ""
				case "group changed":
					return g.st.Apply("CHANNEL_RECIPIENT_ADD", json.RawMessage(`{"channel_id":"202","user":{"id":"13"}}`))
				case "rotated login":
					invalid = context.Canceled
				}
				return nil
			}
			cmd := gameCommand{ctx: t.Context(), rest: rest.New(d), valid: func() error { return invalid }}
			result, err := cmd.sendClips(g, channel, in)
			if slots != tc.slots || puts != tc.puts || posts != tc.posts {
				t.Fatalf("sent %d slots, %d uploads, %d messages, want %d/%d/%d", slots, puts, posts, tc.slots, tc.puts, tc.posts)
			}
			switch tc.reason {
			case "sent":
				if err != nil || result.Status != 200 {
					t.Fatalf("send: %v, status %d", err, result.Status)
				}
			case "denied":
				if err != nil || result.Status != 403 || string(result.Body) != `{"code":50013}` {
					t.Fatal("lost denial code or returned private API error")
				}
			default:
				if err == nil || result.Body != nil {
					t.Fatal("returned a message after authorization was lost")
				}
			}
		})
	}
}

func TestSendClipsRechecksFreshDMNote(t *testing.T) {
	for _, recipient := range []string{"11", "12"} {
		g, in := clipShareFixture(t)
		in.Audience = state.GameInviteAudience{Type: 1, RecipientIDs: []snowflake.ID{11}}
		in.Clips, in.Content = nil, "@everyone"
		var posts int
		d := imageTransport(func(_ context.Context, req *httpx.Request) (*httpx.Response, error) {
			if req.Path == "/channels/201" {
				return &httpx.Response{Status: 200, Body: fmt.Appendf(nil, `{"id":"201","type":1,"recipients":[{"id":"%s"}]}`, recipient)}, nil
			}
			posts++
			return &httpx.Response{Status: 200, Body: []byte(`{"id":"222","channel_id":"201","author":{"id":"10"},"nonce":"123"}`)}, nil
		})
		cmd := gameCommand{ctx: t.Context(), rest: rest.New(d), valid: t.Context().Err}
		result, err := cmd.sendClips(g, 201, in)
		if recipient == "11" && (err != nil || posts != 1 || result.Status != 200) || recipient != "11" && (err == nil || posts != 0) {
			t.Fatalf("recipient %s, sent %d notes, status %d, error %v", recipient, posts, result.Status, err)
		}
	}
}
