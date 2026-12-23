package rest

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/clips"
	"github.com/Wailscord/app/internal/discord/httpx"
)

type clipSendDoer struct {
	fakeDoer
	put func(context.Context, string, []byte) error
}

func (d *clipSendDoer) PutActivityMoment(ctx context.Context, url string, data []byte) error {
	return d.put(ctx, url, data)
}

func clipReply(raw string) func() (*httpx.Response, error) {
	return func() (*httpx.Response, error) { return &httpx.Response{Status: 200, Body: []byte(raw)}, nil }
}

func privateClipClient(t *testing.T, d Doer) *Client {
	t.Helper()
	b := &bus.Bus{}
	t.Cleanup(b.Subscribe(TraceTopic, func(bus.Event) { t.Error("clip share leaked to request tracing") }))
	c := New(d).WithHeader("Authorization", "login")
	c.SetBus(b)
	return c
}

func TestClipShareUploadAndMessage(t *testing.T) {
	const first = "https://uploads.discordapp.net/file?sig=private%2f+"
	const second = "https://discord-attachments-uploads-prd.storage.googleapis.com/file?sig=next"
	const created = "2024-01-02T03:04:05.006Z"
	at := time.Date(2024, 1, 2, 3, 4, 5, 6000000, time.UTC).UnixMilli()
	m := ClipDelivery{Account: 10, Channel: 201, Nonce: "123", Flags: FlagSuppressNotifications, Files: []clips.LocalClip{
		{ID: "local-a", Title: "  Win / #1!  ", ApplicationID: "42", ApplicationName: "private game name", Size: 3, CreatedAt: at},
		{ID: "local-b", Title: "Ж!", Size: 3, CreatedAt: at},
	}}
	d := &clipSendDoer{}
	d.resps = append(d.resps,
		clipReply(`{"attachments":[{"upload_url":"`+first+`","upload_filename":"key/a.mp4"}]}`),
		clipReply(`{"attachments":[{"upload_url":"`+second+`","upload_filename":"key/b.mp4"}]}`),
		clipReply(`{"id":"888","channel_id":"201","author":{"id":"10"},"nonce":"123","attachments":[{"id":"88","filename":"Win__1.mp4"},{"id":"89","filename":"Clip_-_20240102_030405.mp4"}]}`))
	puts := 0
	d.put = func(_ context.Context, url string, data []byte) error {
		if puts >= 2 || url != []string{first, second}[puts] || string(data) != []string{"one", "two"}[puts] || len(d.reqs) != puts+1 {
			t.Fatal("uploaded the wrong movie or changed a signed URL")
		}
		puts++
		return nil
	}
	read := func(file clips.LocalClip) ([]byte, error) {
		if puts >= 2 || m.Files[puts] != file {
			t.Fatal("read another file before completing this upload")
		}
		return []byte([]string{"one", "two"}[puts]), nil
	}
	if _, err := privateClipClient(t, d).SendClips(t.Context(), m, read, t.Context().Err); err != nil || len(d.reqs) != 3 || puts != 2 {
		t.Fatalf("delivery: %v, %d API requests, %d uploads", err, len(d.reqs), puts)
	}
	var post struct {
		Content     string
		Nonce       string
		Flags       int
		Attachments []map[string]any
	}
	last := d.reqs[2]
	location, err := base64.StdEncoding.DecodeString(last.header.Get("X-Context-Properties"))
	if err != nil || string(location) != `{"location":"instant_upload"}` || last.path != "/channels/201/messages" ||
		json.Unmarshal([]byte(last.body), &post) != nil || post.Content != "" || post.Nonce != m.Nonce || post.Flags != m.Flags || len(post.Attachments) != 2 {
		t.Fatal("wrong message location, nonce, flags or attachments")
	}
	for _, req := range d.reqs {
		if req.method != "POST" || req.header.Get("Authorization") != "login" || req.noAuth || strings.Contains(req.body, "private") || strings.Contains(req.body, "local-") {
			t.Fatal("wrong API credentials or leaked private gallery fields")
		}
	}
	for i, req := range d.reqs[:2] {
		var slot struct{ Files []map[string]any }
		if req.path != "/channels/201/attachments" || json.Unmarshal([]byte(req.body), &slot) != nil || len(slot.Files) != 1 {
			t.Fatal("did not reserve one upload at a time")
		}
		file := slot.Files[0]
		id, _ := file["id"].(string)
		if id == "" || file["file_size"] != float64(3) {
			t.Fatal("incorrect slot ID or file size")
		}
		delete(file, "id")
		delete(file, "file_size")
		want := map[string]any{"filename": []string{"Win__1.mp4", "Clip_-_20240102_030405.mp4"}[i],
			"is_clip": true, "title": m.Files[i].Title, "clip_created_at": created, "clip_participant_ids": []any{}, "original_content_type": "video/mp4"}
		if i == 0 {
			want["application_id"] = "42"
		}
		if !reflect.DeepEqual(file, want) {
			t.Errorf("reservation metadata = %#v, want %#v", file, want)
		}
		want["id"] = []string{"0", "1"}[i]
		want["uploaded_filename"] = []string{"key/a.mp4", "key/b.mp4"}[i]
		if !reflect.DeepEqual(post.Attachments[i], want) {
			t.Errorf("attachment %d = %#v, want %#v", i, post.Attachments[i], want)
		}
	}
}

func TestClipSharePrivateDMAndNote(t *testing.T) {
	d := &fakeDoer{}
	d.resps = append(d.resps, clipReply(`{"id":"201","type":1,"recipients":[{"id":"11"}]}`),
		clipReply(`{"id":"999","channel_id":"201","author":{"id":"10"},"nonce":"124"}`))
	c := privateClipClient(t, d)
	dm, err := c.ShareDM(t.Context(), 201)
	if err != nil || dm.ID != 201 || len(dm.Recipients) != 1 || dm.Recipients[0].ID != 11 || d.reqs[0].method != "GET" || d.reqs[0].path != "/channels/201" {
		t.Fatal("could not resolve new DM")
	}
	m := ClipDelivery{Account: 10, Channel: 201, Nonce: "124", Content: "@everyone <@11>"}
	if _, err := c.SendClips(t.Context(), m, nil, t.Context().Err); err != nil || len(d.reqs) != 2 {
		t.Fatalf("note delivery = %v, %d requests", err, len(d.reqs))
	}
	req := d.reqs[1]
	location, err := base64.StdEncoding.DecodeString(req.header.Get("X-Context-Properties"))
	var body struct {
		Content     string
		Nonce       string
		Attachments json.RawMessage
		Mentions    *AllowedMentions `json:"allowed_mentions"`
	}
	if err != nil || string(location) != `{"location":"forwarding"}` || req.path != "/channels/201/messages" || req.method != "POST" ||
		json.Unmarshal([]byte(req.body), &body) != nil || body.Content != m.Content || body.Nonce != m.Nonce || body.Attachments != nil ||
		body.Mentions == nil || body.Mentions.Parse == nil || len(body.Mentions.Parse) != 0 || body.Mentions.RepliedUser {
		t.Fatal("follow-up note could ping users or became part of the clip upload")
	}
}

func TestClipShareFailuresArePrivateAndNeverRetried(t *testing.T) {
	m := ClipDelivery{Account: 10, Channel: 201, Nonce: "123", Content: "note"}
	for _, failure := range []func() (*httpx.Response, error){
		func() (*httpx.Response, error) { return nil, errors.New("private network error") },
		func() (*httpx.Response, error) {
			return nil, &httpx.APIError{Status: 502, Code: 50013, Message: "private title", Body: []byte("private body")}
		},
		clipReply(`{"id":"999","channel_id":"201","author":{"id":"11"},"nonce":"123"}`),
		clipReply(`{"id":"999","channel_id":"202","author":{"id":"10"},"nonce":"123"}`),
		clipReply(`{"id":"999","channel_id":"201","author":{"id":"10"},"nonce":"124"}`),
	} {
		d := &fakeDoer{}
		d.resps = append(d.resps, failure)
		raw, err := privateClipClient(t, d).SendClips(t.Context(), m, nil, t.Context().Err)
		if err == nil || raw != nil || strings.Contains(err.Error(), "private") || len(d.reqs) != 1 {
			t.Fatal("unexpected receipt, private error detail or duplicate message")
		}
		if api, ok := errors.AsType[*httpx.APIError](err); ok && (api.Code != 50013 || api.Status != 502 || api.Body != nil) {
			t.Fatal("API error did not preserve only its public code and status")
		}
	}
}

func TestClipShareInvalidSlot(t *testing.T) {
	m := ClipDelivery{Account: 10, Channel: 201, Nonce: "123", Files: []clips.LocalClip{{Title: "video", Size: 1, CreatedAt: 1}}}
	for _, slot := range []string{
		`{"attachments":[]}`, `{"attachments":[{},{}]}`,
		`{"attachments":[{"upload_url":"https://uploads.discordapp.net/key","upload_filename":"../file.mp4"}]}`,
		`{"attachments":[{"upload_url":"https://uploads.discordapp.net.example.invalid/private","upload_filename":"key/file.mp4"}]}`,
		`{"attachments":[{"upload_url":"https://uploads.discordapp.net/key%2fprivate","upload_filename":"key/file.mp4"}]}`,
	} {
		d := &clipSendDoer{put: (&httpx.Client{}).PutActivityMoment}
		d.resps = append(d.resps, clipReply(slot))
		read := func(clips.LocalClip) ([]byte, error) { return []byte{1}, nil }
		if _, err := privateClipClient(t, d).SendClips(t.Context(), m, read, t.Context().Err); err == nil || len(d.reqs) != 1 || strings.Contains(err.Error(), "private") {
			t.Fatal("unsafe upload target or leaked signed URL")
		}
	}
}
