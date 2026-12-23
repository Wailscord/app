package session

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json/v2"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/Wailscord/app/internal/clips"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

func clipRender(ms int) clips.LocalClipEdit {
	movie := syntheticAVC(uint32(ms), []byte{0, 0, 0, 3, 0x65, 2, 3})
	return clips.LocalClipEdit{Title: "Highlights", DurationMS: ms, Data: base64.StdEncoding.EncodeToString(movie), Edits: `{"caption":"private overlay"}`}
}

func checkClipMovies(t *testing.T, b *broadcast, want clips.LocalClip, current, edits string) {
	t.Helper()
	ctx := t.Context()
	list, err := b.LocalClips(ctx, 1, "here")
	if err != nil || !slices.Equal(list, []clips.LocalClip{want}) {
		t.Fatalf("gallery = %+v, %v, want %+v", list, err, want)
	}
	if got, err := b.ReadLocalClip(ctx, 1, "here", want.ID, want.Revision); err != nil || got != current {
		t.Fatalf("wrong preview at revision %d: %v", want.Revision, err)
	}
	meta, data, err := b.ReadClipRevision(ctx, 1, "here", want.ID, want.Revision)
	if err != nil || meta != want || len(data) != want.Size || base64.StdEncoding.EncodeToString(data) != current {
		t.Fatalf("wrong sharing movie or metadata: %+v, %v", meta, err)
	}
	source, err := b.ReadClipSource(ctx, 1, "here", want.ID, want.Revision)
	if err != nil || source.Data != clipInput().Data || source.DurationMS != clipInput().DurationMS || source.Edits != edits {
		t.Fatalf("lost original or wrong edits at revision %d: %v", want.Revision, err)
	}
}

func TestLocalClipEditAndReset(t *testing.T) {
	b, _ := clipBroadcast(t, true)
	original := saveTaggedClip(t, b)
	b.dispatch("USER_UPDATE", `{"id":"1","premium_type":0}`)
	want := original
	apply := func(change clips.LocalClipEdit) {
		t.Helper()
		change.Revision = want.Revision
		want.Revision++
		want.Title = change.Title
		if change.Reset {
			want.DurationMS, want.Size = original.DurationMS, original.Size
		} else if change.Data != "" {
			want.DurationMS, want.Size = change.DurationMS, original.Size+1
		}
		if got, err := b.EditLocalClip(t.Context(), 1, "here", original.ID, change); err != nil || got != want {
			t.Fatalf("edit = %+v, %v, want %+v", got, err, want)
		}
	}
	apply(clips.LocalClipEdit{Title: strings.Repeat("\U00010400", 100)})
	checkClipMovies(t, b, want, clipInput().Data, "")
	first := clipRender(500)
	apply(first)
	checkClipMovies(t, b, want, first.Data, first.Edits)
	var rename clips.LocalClipEdit
	if err := json.Unmarshal([]byte(`{"title":"New title","id":"other","createdAt":1,"applicationId":"99","applicationName":"Other","size":3}`), &rename); err != nil {
		t.Fatal(err)
	}
	apply(rename)
	checkClipMovies(t, b, want, first.Data, first.Edits)
	second := clipRender(850)
	second.Edits = `{"startMs":150}`
	apply(second)
	checkClipMovies(t, b, want, second.Data, second.Edits)
	apply(clips.LocalClipEdit{Reset: true, Title: "Full recording"})
	checkClipMovies(t, b, want, clipInput().Data, "")
}

func TestLocalClipEditBounds(t *testing.T) {
	b, _ := clipBroadcast(t, true)
	clip := saveTaggedClip(t, b)
	render := clipRender(500)
	for name, change := range map[string]clips.LocalClipEdit{
		"control":         {Title: "bad\u009f"},
		"utf16 length":    {Title: strings.Repeat("\U00010400", 100) + "x"},
		"bad UTF-8":       {Title: "\xff"},
		"duration alone":  {DurationMS: 1},
		"edits alone":     {Edits: "{}"},
		"extra reset":     {Reset: true, Edits: "{}", Data: render.Data, DurationMS: 500},
		"missing edits":   {Data: render.Data, DurationMS: 500},
		"missing time":    {Data: render.Data, Edits: "{}"},
		"wrong duration":  {Data: render.Data, DurationMS: 999, Edits: "{}"},
		"past original":   clipRender(1200),
		"remote URL":      {Data: "https://example.invalid/video.mp4", DurationMS: 500, Edits: "{}"},
		"base64 newline":  {Data: render.Data + "\n", DurationMS: 500, Edits: "{}"},
		"not AVC":         {Data: "YWJjZA==", DurationMS: 500, Edits: "{}"},
		"array":           {Data: render.Data, DurationMS: 500, Edits: "[]"},
		"bad JSON":        {Data: render.Data, DurationMS: 500, Edits: "{oops}"},
		"bad string":      {Data: render.Data, DurationMS: 500, Edits: "{\"x\":\"\xff\"}"},
		"duplicate field": {Data: render.Data, DurationMS: 500, Edits: `{"x":1,"x":2}`},
		"oversized edits": {Data: render.Data, DurationMS: 500, Edits: "{" + strings.Repeat(" ", (8<<20)-1) + "}"},
	} {
		t.Run(name, func(t *testing.T) {
			if got, err := b.EditLocalClip(t.Context(), 1, "here", clip.ID, change); err == nil || got != (clips.LocalClip{}) {
				t.Fatalf("invalid edit returned %+v, %v", got, err)
			}
		})
	}
	checkClipMovies(t, b, clip, clipInput().Data, "")
}

func TestLocalClipRevisionAccess(t *testing.T) {
	b, _ := clipBroadcast(t, true)
	ctx := t.Context()
	original := saveTaggedClip(t, b)
	render := clipRender(500)
	clip, err := b.EditLocalClip(ctx, 1, "here", original.ID, render)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name     string
		account  snowflake.ID
		session  string
		id       string
		revision uint32
	}{
		{"account", 2, "here", clip.ID, clip.Revision},
		{"session", 1, "previous", clip.ID, clip.Revision},
		{"path", 1, "here", "./" + clip.ID, clip.Revision},
		{"revision", 1, "here", clip.ID, original.Revision},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got, err := b.ReadClipSource(ctx, tc.account, tc.session, tc.id, tc.revision); err == nil || got != (clips.ClipSource{}) {
				t.Fatal("unauthorized editor read")
			}
			if got, err := b.ReadLocalClip(ctx, tc.account, tc.session, tc.id, tc.revision); err == nil || got != "" {
				t.Fatal("unauthorized preview")
			}
			if got, data, err := b.ReadClipRevision(ctx, tc.account, tc.session, tc.id, tc.revision); err == nil || got != (clips.LocalClip{}) || data != nil {
				t.Fatal("unauthorized sharing read")
			}
			if b.CheckClipRevision(ctx, tc.account, tc.session, tc.id, tc.revision) == nil {
				t.Fatal("unauthorized revision accepted")
			}
			if got, err := b.EditLocalClip(ctx, tc.account, tc.session, tc.id, clips.LocalClipEdit{Revision: tc.revision, Reset: true}); err == nil || got != (clips.LocalClip{}) {
				t.Fatal("unauthorized reset")
			}
			if b.DeleteLocalClip(ctx, tc.account, tc.session, tc.id, tc.revision) == nil {
				t.Fatal("unauthorized deletion")
			}
		})
	}
	checkClipMovies(t, b, clip, render.Data, render.Edits)
	ok, err := b.WithLocalClip(ctx, 1, "here", clip.ID, clip.Revision, func(data []byte, check func() error) (bool, error) {
		if base64.StdEncoding.EncodeToString(data) != render.Data || check() != nil {
			t.Fatal("export did not receive the reviewed movie")
		}
		if _, err := b.EditLocalClip(ctx, 1, "here", clip.ID, clips.LocalClipEdit{Revision: clip.Revision, Title: "New"}); err != nil {
			t.Fatal(err)
		}
		return false, check()
	})
	if ok || err == nil {
		t.Fatal("export survived an edit while choosing the destination")
	}
}

func TestLocalClipInterruptedRewrite(t *testing.T) {
	b, _ := clipBroadcast(t, true)
	ctx := t.Context()
	clip := saveTaggedClip(t, b)
	access, err := b.clipAccess(ctx, 1, "here", false)
	if err != nil {
		t.Fatal(err)
	}
	store, err := clips.Open(b.opts.DataDir, 1)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	checks := 0
	got, err := store.Edit(clip.ID, clipRender(500), func() error {
		checks++
		if checks == 2 {
			b.beginEmbeddedActivityReady([]byte(`{"session_id":"here"}`))
		}
		return access.check(ctx)
	})
	if !errors.Is(err, context.Canceled) || got != (clips.LocalClip{}) {
		t.Fatalf("interrupted edit returned %+v, %v", got, err)
	}
	checkClipMovies(t, b, clip, clipInput().Data, "")
	entries, err := os.ReadDir(filepath.Join(b.opts.DataDir, "clips-1"))
	if err != nil || len(entries) != 2 {
		t.Fatalf("expected only the original and key, got %v, %v", entries, err)
	}
}

func TestLocalClipEditedFileDamage(t *testing.T) {
	for _, part := range []string{"header", "current", "original", "edits"} {
		t.Run(part, func(t *testing.T) {
			b, _ := clipBroadcast(t, true)
			ctx := t.Context()
			original := saveTaggedClip(t, b)
			render := clipRender(500)
			clip, err := b.EditLocalClip(ctx, 1, "here", original.ID, render)
			if err != nil {
				t.Fatal(err)
			}
			dir := filepath.Join(b.opts.DataDir, "clips-1")
			name := filepath.Join(dir, clip.ID+".clip")
			file, err := os.ReadFile(name)
			if err != nil {
				t.Fatal(err)
			}
			current, err := base64.StdEncoding.DecodeString(render.Data)
			if err != nil {
				t.Fatal(err)
			}
			target := map[string][]byte{"header": []byte(clip.Title), "current": current, "original": syntheticMovie(), "edits": []byte("private overlay")}[part]
			pos := bytes.Index(file, target)
			if pos < 0 {
				t.Fatalf("missing %s in saved recording", part)
			}
			file[pos+len(target)-1] ^= 1
			if err := os.WriteFile(name, file, 0600); err != nil {
				t.Fatal(err)
			}
			if part != "current" {
				if source, err := b.ReadClipSource(ctx, 1, "here", clip.ID, clip.Revision); err == nil || source != (clips.ClipSource{}) {
					t.Fatal("damaged source, edits or title reached the editor")
				}
			}
			if part == "current" || part == "header" {
				if meta, data, err := b.ReadClipRevision(ctx, 1, "here", clip.ID, clip.Revision); err == nil || data != nil || meta != (clips.LocalClip{}) {
					t.Fatal("shared damaged output or fell back to the original")
				}
			}
			if _, err := b.EditLocalClip(ctx, 1, "here", clip.ID, clips.LocalClipEdit{Revision: clip.Revision, Reset: true}); err == nil {
				t.Fatal("rewrote a damaged recording")
			}
			if part == "header" {
				if b.CheckClipRevision(ctx, 1, "here", clip.ID, clip.Revision) == nil || b.DeleteLocalClip(ctx, 1, "here", clip.ID, clip.Revision) == nil {
					t.Fatal("trusted an altered header")
				}
				return
			}
			if err := b.DeleteLocalClip(ctx, 1, "here", clip.ID, clip.Revision); err != nil {
				t.Fatal(err)
			}
			entries, err := os.ReadDir(dir)
			if err != nil || len(entries) != 1 || entries[0].Name() != ".integrity" {
				t.Fatalf("delete left private clip data: %v, %v", entries, err)
			}
		})
	}
}

func TestLocalClipLegacyRecord(t *testing.T) {
	b, _ := clipBroadcast(t, true)
	clip := saveTaggedClip(t, b)
	dir := filepath.Join(b.opts.DataDir, "clips-1")
	key, err := os.ReadFile(filepath.Join(dir, ".integrity"))
	if err != nil {
		t.Fatal(err)
	}
	writeLegacy := func(data []byte) {
		t.Helper()
		header, err := json.Marshal(map[string]any{
			"id": clip.ID, "createdAt": clip.CreatedAt, "durationMs": clip.DurationMS, "size": len(data),
			"applicationId": clip.ApplicationID, "applicationName": clip.ApplicationName,
			"Account": snowflake.ID(1), "Digest": sha256.Sum256(data),
		})
		if err != nil {
			t.Fatal(err)
		}
		mac := hmac.New(sha256.New, key)
		mac.Write(header)
		file := mac.Sum(binary.BigEndian.AppendUint16(nil, uint16(len(header))))
		file = append(file, header...)
		file = append(file, data...)
		if err := os.WriteFile(filepath.Join(dir, clip.ID+".clip"), file, 0600); err != nil {
			t.Fatal(err)
		}
	}
	writeLegacy(bytes.Replace(syntheticMovie(), []byte("vide"), []byte("soun"), 1))
	if source, err := b.ReadClipSource(t.Context(), 1, "here", clip.ID, 0); err == nil || source != (clips.ClipSource{}) {
		t.Fatal("authenticated non-video source reached the editor")
	}
	writeLegacy(syntheticMovie())
	checkClipMovies(t, b, clip, clipInput().Data, "")
	render := clipRender(600)
	edited, err := b.EditLocalClip(t.Context(), 1, "here", clip.ID, render)
	if err != nil {
		t.Fatal(err)
	}
	checkClipMovies(t, b, edited, render.Data, render.Edits)
}

func TestUploadBoardClipRevisionChange(t *testing.T) {
	b, _ := clipBroadcast(t, true)
	clip := saveTaggedClip(t, b)
	b.rest = rest.New(clipUpload{
		requestDoerFunc: func(ctx context.Context, _ *httpx.Request) (*httpx.Response, error) {
			if _, err := b.EditLocalClip(ctx, 1, "here", clip.ID, clipRender(500)); err != nil {
				t.Fatal(err)
			}
			return &httpx.Response{Status: 200, Body: []byte(clipSlot)}, nil
		},
		put: func(context.Context, string, []byte) error {
			t.Fatal("uploaded an original after the reviewed revision changed")
			return nil
		},
	})
	if name, err := b.UploadBoardClip(t.Context(), 1, "here", clip.ID, clip.Revision); err == nil || name != "" {
		t.Fatalf("stale Board upload returned %q, %v", name, err)
	}
}
