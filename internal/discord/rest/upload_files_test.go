package rest

import (
	"context"
	"errors"
	"io"
	"strings"
	"testing"
)

func (d *clipSendDoer) PutSignedFile(ctx context.Context, url string, data io.Reader, size int64) error {
	body, err := io.ReadAll(io.LimitReader(data, size))
	if err != nil || int64(len(body)) != size {
		return io.ErrUnexpectedEOF
	}
	return d.put(ctx, url, body)
}

func TestClipDraftStreamed(t *testing.T) {
	for _, body := range []string{"bbdddd", "bbddd"} {
		m := mixedClipDraft()
		m.Draft.Input, m.Source = "stream", strings.NewReader(body)
		for i := range m.Draft.Files {
			file := &m.Draft.Files[i]
			file.Size, file.Data = len(file.Data), nil
		}
		d, read := mixedDraftTransport(t, mixedMessage)
		raw, err := privateClipClient(t, d).SendClips(t.Context(), m, read, t.Context().Err)
		if len(body) == 6 {
			if err != nil || string(raw) != mixedMessage || len(d.reqs) != 5 {
				t.Fatalf("wrong mixed upload order: %s %v", raw, err)
			}
		} else if err == nil || len(d.reqs) != 4 {
			t.Fatal("sent a message after a truncated last file")
		}
	}
}

func TestUploadFiles(t *testing.T) {
	for _, revoke := range []bool{false, true} {
		d := &clipSendDoer{}
		d.resps = append(d.resps, clipReply(`{"attachments":[{"upload_url":"https://uploads.discordapp.net/a","upload_filename":"key/a"}]}`),
			clipReply(`{"attachments":[{"upload_url":"https://uploads.discordapp.net/b","upload_filename":"key/b"}]}`))
		puts := 0
		d.put = func(_ context.Context, url string, data []byte) error {
			if !strings.HasSuffix(url, []string{"/a", "/b"}[puts]) || string(data) != []string{"ab", "cde"}[puts] {
				t.Fatal("signed body mismatch")
			}
			puts++
			return nil
		}
		files := []AttachmentFile{{Name: "first.txt", Size: 2, Spoiler: true}, {Name: "next.png", Size: 3, Description: "drawing"}}
		out, err := privateClipClient(t, d).UploadFiles(t.Context(), 100, files, strings.NewReader("abcde"), func() error {
			if revoke && puts == 1 {
				return errors.New("revoked")
			}
			return nil
		})
		if revoke {
			if err == nil || out != nil || len(d.reqs) != 1 || puts != 1 {
				t.Fatal("reserved another file after revocation")
			}
		} else if err != nil || len(out) != 2 || !out[0].IsSpoiler || out[1].ID != "1" || out[1].UploadedFilename != "key/b" || out[1].Description != "drawing" || puts != 2 {
			t.Fatalf("attachments = %+v, %v", out, err)
		}
	}
}

func TestUploadFilesBoundaries(t *testing.T) {
	for _, tc := range []struct {
		stream bool
		files  []AttachmentFile
	}{
		{true, []AttachmentFile{{Name: "a", Size: 1 << 30}, {Name: "b", Size: 1}}},
		{true, []AttachmentFile{{Name: "a", Size: 1}, {Name: "b", Data: []byte("x")}}},
		{true, []AttachmentFile{{Name: "a", Size: 1, Data: []byte("x")}}},
		{false, []AttachmentFile{{Name: "a", Size: 1}}},
		{false, []AttachmentFile{{Name: "a", Data: make([]byte, 1<<20)}, {Name: "b", Data: []byte("x")}}},
		{false, []AttachmentFile{{Name: "a", Data: []byte("x")}, {Name: "../private", Data: []byte("x")}}},
	} {
		var r io.Reader
		if tc.stream {
			r = strings.NewReader("x")
		}
		d := &clipSendDoer{}
		if _, err := privateClipClient(t, d).UploadFiles(t.Context(), 100, tc.files, r, t.Context().Err); err == nil || len(d.reqs) != 0 {
			t.Fatal("invalid batch reserved an attachment")
		}
	}
}
