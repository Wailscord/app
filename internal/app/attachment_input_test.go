package app

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

var uploadTestScope = uploadScope{10, "session", 101, "document"}

func TestAttachmentInputHandoff(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var inputs attachmentInputs
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		var active atomic.Bool
		active.Store(true)
		id, err := inputs.open(ctx, uploadTestScope, 6, active.Load)
		if err != nil {
			t.Fatal(err)
		}
		for _, wrong := range []uploadScope{{11, "session", 101, "document"}, {10, "other", 101, "document"}, {10, "session", 102, "document"}, {10, "session", 101, "later"}} {
			if inputs.claim(id, wrong, 6, cancel) != nil {
				t.Fatal("foreign scope claimed the stream")
			}
		}
		if inputs.get(id, "other") != nil || inputs.claim(id, uploadTestScope, 7, cancel) != nil {
			t.Fatal("changed document or declared size")
		}
		p := inputs.get(id, "document")
		defer p.cancel()
		written := make(chan error, 1)
		go func() { written <- p.write(ctx, 0, "YWJjZA==") }()
		synctest.Wait()
		if len(written) != 0 || p.write(ctx, 0, "eA==") == nil {
			t.Fatal("accepted a second chunk before reading the first")
		}
		source := inputs.claim(id, uploadTestScope, 6, cancel)
		if source == nil || inputs.claim(id, uploadTestScope, 6, cancel) != nil {
			t.Fatal("input must have one consumer")
		}
		source.check = ctx.Err
		first, err := io.ReadAll(io.LimitReader(source, 2))
		if err != nil || string(first) != "ab" || <-written != nil {
			t.Fatal("first file did not stop at its reservation boundary")
		}
		go func() { written <- p.write(ctx, 4, "ZWY=") }()
		second, err := io.ReadAll(source)
		if err != nil || string(second) != "cdef" || <-written != nil {
			t.Fatal("second file lost its prefix or crossed EOF")
		}
		if p.write(ctx, 6, "eA==") == nil {
			t.Fatal("accepted extra bytes")
		}
		synctest.Wait()
		if ctx.Err() == nil || inputs.get(id, "document") != nil {
			t.Fatal("canceled input remained reachable")
		}
	})
}

func TestAttachmentInputBoundaries(t *testing.T) {
	var inputs attachmentInputs
	ctx := t.Context()
	current := func() bool { return true }
	for _, size := range []int64{0, -1, 1<<30 + 1} {
		if _, err := inputs.open(ctx, uploadTestScope, size, current); err == nil {
			t.Fatalf("accepted size %d", size)
		}
	}
	for _, tc := range []struct {
		offset int64
		data   string
	}{{0, ""}, {0, "bad!"}, {-1, "eA=="}, {1, "eA=="}, {0, base64.StdEncoding.EncodeToString(make([]byte, inputChunk+1))}} {
		var testInputs attachmentInputs
		id, err := testInputs.open(ctx, uploadTestScope, 1<<30, current)
		if err != nil || testInputs.get(id, "document").write(ctx, tc.offset, tc.data) == nil {
			t.Fatalf("offset %d, encoded length %d", tc.offset, len(tc.data))
		}
	}
}

func TestAttachmentInputSlowReader(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var inputs attachmentInputs
		id, _ := inputs.open(t.Context(), uploadTestScope, 3, func() bool { return true })
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		p := inputs.claim(id, uploadTestScope, 3, cancel)
		p.check = func() error { return nil }
		go func() { _ = p.write(ctx, 0, "YWJj") }()
		for i := range 3 {
			if n, err := p.Read(make([]byte, 1)); err != nil || n != 1 {
				t.Fatalf("byte %d: read %d bytes, %v", i, n, err)
			}
			time.Sleep(50 * time.Second)
		}
		if ctx.Err() != nil {
			t.Fatal("a slow but active upload was stopped")
		}
		time.Sleep(11 * time.Second)
		synctest.Wait()
		if ctx.Err() == nil {
			t.Fatal("an idle upload was not stopped")
		}
	})
}

func TestAttachmentInputRevocation(t *testing.T) {
	for _, cause := range []string{"idle", "login", "permission", "call", "window"} {
		t.Run(cause, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				var inputs attachmentInputs
				life, closeWindow := context.WithCancel(t.Context())
				defer closeWindow()
				ctx, cancel := context.WithCancel(t.Context())
				defer cancel()
				valid := true
				id, _ := inputs.open(life, uploadTestScope, 3, func() bool { return valid })
				p := inputs.claim(id, uploadTestScope, 3, cancel)
				p.check = func() error {
					if cause == "permission" {
						return errAttachment
					}
					return nil
				}
				switch cause {
				case "login":
					valid = false
				case "window":
					closeWindow()
				case "idle":
					time.Sleep(time.Minute + time.Nanosecond)
					synctest.Wait()
				case "call":
					cancel()
				}
				go func() { _ = p.write(ctx, 0, "YWJj") }()
				if n, err := io.Copy(io.Discard, p); err == nil || n != 0 {
					t.Fatalf("read %d bytes after %s", n, cause)
				}
				synctest.Wait()
				if ctx.Err() == nil || inputs.get(id, "document") != nil {
					t.Fatal("caller remained active after input failure")
				}
			})
		})
	}
}

func TestChannelUploadEnvelope(t *testing.T) {
	const body = `{"account_id":"10","session_id":"s","kind":"message","audience":{"type":0,"guildId":"100"},"files":[{"name":"visible","data":"YQ=="}]}`
	var in ChannelUpload
	if err := json.Unmarshal([]byte(body), &in); err != nil || string(in.Files[0].Data) != "a" {
		t.Fatalf("valid upload: %v", err)
	}
	for _, key := range []string{"path", "uploaded_filename", "upload_url", "is_clip"} {
		raw := strings.Replace(body, `"name":`, `"`+key+`":"private","name":`, 1)
		if err := json.Unmarshal([]byte(raw), &in); !errors.Is(err, errAttachment) {
			t.Fatalf("accepted or echoed %s: %v", key, err)
		}
	}
	service := &AppService{c: &Core{}}
	if _, err := service.UploadAttachments(t.Context(), 101, in, ""); !errors.Is(err, errNoApp) {
		t.Fatal("upload accepted outside main window")
	}
}
