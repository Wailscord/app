package rest

import (
	"errors"
	"io"
	"mime"
	"mime/multipart"
	"strings"
	"testing"

	"github.com/Wailscord/app/internal/discord/httpx"
)

func TestUploadStickerMultipart(t *testing.T) {
	for _, tc := range []struct {
		filename, mimeType, data, tags, description string
		originalMD5, wantMD5                        string
	}{
		{`a "wave".png`, "image/png", "\x89PNG\r\n\x1a\n\x00\xff", "\U0001f44b", "", "", "ba78c8657b1d02893c2e8356f3f26330"},
		{"wave.apng", "image/apng", strings.Repeat("a", 524288), "123456789012345678", "A wave", "", "30c2557e8302a5beb290c71520d87f42"},
		{"wave.jpg", "image/png", "\x89PNG\r\n\x1a\n", "\U0001f44b", "A wave", "900150983CD24FB0D6963F7D28E17F72", "900150983cd24fb0d6963f7d28e17f72"},
		{"wave.gif", "image/gif", "GIF89a\x00", "\U0001f44b", "A wave", "", "3096d9ba5fb29e59647e9c9523fa034e"},
		{"wave.json", "application/json", `{"v":"5.7.0"}`, "\U0001f44b", "A wave", "", "8bc39bdfcdd86becefc8d10f31c0febb"},
	} {
		t.Run(tc.mimeType, func(t *testing.T) {
			f := &fakeDoer{}
			p := UploadStickerParams{
				Name: "Wave", Tags: tc.tags, Description: tc.description, OriginalMD5: tc.originalMD5,
				File: MultipartFile{Filename: tc.filename, ContentType: tc.mimeType, Data: []byte(tc.data)},
			}
			if _, err := New(f).UploadSticker(t.Context(), gID, p); err != nil {
				t.Fatal(err)
			}
			if len(f.reqs) != 1 {
				t.Fatalf("sent %d requests, want one", len(f.reqs))
			}
			r := f.reqs[0]
			if r.method != "POST" || r.path != "/guilds/333333333333333333/stickers" || r.noAuth {
				t.Fatalf("got %s %s noAuth=%v, want authenticated guild sticker POST", r.method, r.path, r.noAuth)
			}
			const header = "X-Discord-Original-MD5"
			if got := r.header.Get(header); got != tc.wantMD5 {
				t.Errorf("original checksum = %q, want %q", got, tc.wantMD5)
			}
			mediaType, params, err := mime.ParseMediaType(r.contentType)
			if err != nil || mediaType != "multipart/form-data" || params["boundary"] == "" {
				t.Fatalf("invalid Content-Type %q: %v", r.contentType, err)
			}
			reader := multipart.NewReader(strings.NewReader(r.body), params["boundary"])
			for _, want := range []struct{ field, value, filename, contentType string }{
				{"name", p.Name, "", ""},
				{"tags", tc.tags, "", ""},
				{"description", tc.description, "", ""},
				{"file", tc.data, tc.filename, tc.mimeType},
			} {
				part, err := reader.NextPart()
				if err != nil {
					t.Fatalf("read %s: %v", want.field, err)
				}
				if part.FormName() != want.field || part.FileName() != want.filename || part.Header.Get("Content-Type") != want.contentType {
					t.Errorf("unexpected headers for %s: %v", want.field, part.Header)
				}
				if data, err := io.ReadAll(part); err != nil || string(data) != want.value {
					t.Errorf("%s data mismatch (%d bytes): %v", want.field, len(data), err)
				}
			}
			if _, err := reader.NextPart(); !errors.Is(err, io.EOF) {
				t.Errorf("after file got %v, want EOF", err)
			}
		})
	}
}

func TestUploadStickerRejectedBeforeSend(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(*UploadStickerParams)
	}{
		{"empty", func(p *UploadStickerParams) { p.File.Data = nil }},
		{"over limit", func(p *UploadStickerParams) { p.File.Data = make([]byte, 1572865) }},
		{"unsupported", func(p *UploadStickerParams) { p.File.ContentType = "image/jpeg" }},
		{"content type injection", func(p *UploadStickerParams) { p.File.ContentType += "\r\nX-Bad: 1" }},
		{"filename injection", func(p *UploadStickerParams) { p.File.Filename += "\r\nX-Bad: 1" }},
		{"control character", func(p *UploadStickerParams) { p.File.Filename = "bad\x00.png" }},
		{"unix path", func(p *UploadStickerParams) { p.File.Filename = "../a.png" }},
		{"windows path", func(p *UploadStickerParams) { p.File.Filename = `C:\private\a.png` }},
		{"empty filename", func(p *UploadStickerParams) { p.File.Filename = "" }},
		{"short name", func(p *UploadStickerParams) { p.Name = "a" }},
		{"long name", func(p *UploadStickerParams) { p.Name = strings.Repeat("a", 31) }},
		{"short description", func(p *UploadStickerParams) { p.Description = "x" }},
		{"long description", func(p *UploadStickerParams) { p.Description = strings.Repeat("a", 101) }},
		{"missing tag", func(p *UploadStickerParams) { p.Tags = " " }},
		{"short digest", func(p *UploadStickerParams) { p.OriginalMD5 = "bad" }},
		{"invalid digest", func(p *UploadStickerParams) { p.OriginalMD5 = strings.Repeat("a", 30) + "\r\n" }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := UploadStickerParams{Name: "OK", Tags: "123456789012345678", File: MultipartFile{Filename: "a.png", ContentType: "image/png", Data: []byte("abc")}}
			tc.change(&p)
			f := &fakeDoer{}
			if _, err := New(f).UploadSticker(t.Context(), gID, p); err == nil || len(f.reqs) != 0 {
				t.Errorf("invalid sticker: err=%v requests=%d, want error without sending", err, len(f.reqs))
			}
		})
	}
}

func TestUploadStickerReturnsDiscordError(t *testing.T) {
	want := &httpx.APIError{Status: 400, Code: 50035}
	f := &fakeDoer{resps: []func() (*httpx.Response, error){func() (*httpx.Response, error) { return nil, want }}}
	p := UploadStickerParams{Name: "OK", Tags: "123456789012345678", File: MultipartFile{Filename: "a.png", ContentType: "image/png", Data: []byte("abc")}}
	if _, err := New(f).UploadSticker(t.Context(), gID, p); !errors.Is(err, want) || len(f.reqs) != 1 {
		t.Errorf("err=%v requests=%d, want Discord error after one attempt", err, len(f.reqs))
	}
}
