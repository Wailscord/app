package app

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"testing/iotest"

	types "github.com/Wailscord/app/sdk/discord"
)

const signedAttachment = "https://cdn.discordapp.com/attachments/12/14/abc.txt?ex=0&hm=secret"

func TestAttachmentURL(t *testing.T) {
	for _, raw := range []string{signedAttachment, "https://media.discordapp.net/ephemeral-attachments/12/14/hello%20world.txt"} {
		if u, err := attachmentURL(raw); err != nil || u.String() != raw {
			t.Errorf("valid URL was rejected or modified: %v", err)
		}
	}
	for _, raw := range []string{
		"http://cdn.discordapp.com/attachments/1/2/file", "https://cdn.discordapp.com.evil.test/attachments/1/2/file",
		"https://media.discordapp.net:444/attachments/1/2/file", "https://evil@cdn.discordapp.com/attachments/1/2/file",
		"https://cdn.discordapp.com/avatars/1/2/file", "https://cdn.discordapp.com/attachments/../assets/1",
		"https://cdn.discordapp.com/attachments/%2e%2e/assets/file", "https://cdn.discordapp.com/attachments/",
		"https://cdn.discordapp.com/attachments/file%5cname", "https://cdn.discordapp.com/attachments/file#fragment",
		"https://cdn.discordapp.com/attachments/%zz?hm=secret", "https://cdn.discordapp.com/attachments/a%2fb",
	} {
		if _, err := attachmentURL(raw); err == nil || strings.Contains(err.Error(), "secret") {
			t.Errorf("accepted unsafe URL or leaked its signature: %v", err)
		}
	}
}

func TestAttachmentFilename(t *testing.T) {
	for name, want := range map[string]string{
		"../.ssh/../a.txt": "a.txt", `..\..\image.png`: "image.png", ".bashrc": "bashrc", "...": "attachment",
		"\x00hi\u202e.txt\n": "_hi_.txt_", "猫.jpg": "猫.jpg", "C:ads": "C_ads", strings.Repeat("a", 256): "attachment",
	} {
		if got := attachmentFilename(name); got != want {
			t.Errorf("attachmentFilename(%q) = %q, want %q", name, got, want)
		}
	}
}

func TestAttachmentDialog(t *testing.T) {
	a := types.Attachment{Filename: "../abc.txt", URL: signedAttachment, Size: 3}
	for _, tc := range []string{"cancel", "dialog error", "revoked", "invalid URL"} {
		t.Run(tc, func(t *testing.T) {
			file := a
			if tc == "invalid URL" {
				file.URL = "https://example.com/attachments/1/2/file"
			}
			prompt := func(name string) (string, error) {
				if name != "abc.txt" || tc == "invalid URL" {
					t.Fatalf("unsafe prompt %q", name)
				}
				switch tc {
				case "cancel":
					return "", nil
				case "dialog error":
					return "", errors.New("dialog unavailable")
				}
				return filepath.Join(t.TempDir(), name), nil
			}
			ok, err := saveAttachment(t.Context(), file, func() error { return context.Canceled }, prompt, func(context.Context, *url.URL) (*http.Response, error) {
				t.Fatal("unexpected download")
				return nil, nil
			})
			if ok || (err == nil) != (tc == "cancel") {
				t.Fatalf("saved = %v, err = %v", ok, err)
			}
		})
	}
}

func TestAttachmentAtomicSave(t *testing.T) {
	for _, tc := range []string{"success", "zero bytes", "redirect", "partial response", "wrong length", "truncated", "oversized", "read failure", "request failure", "revoked during copy"} {
		t.Run(tc, func(t *testing.T) {
			dir := t.TempDir()
			dst := filepath.Join(dir, "chosen.txt")
			if err := os.WriteFile(dst, []byte("original"), 0o700); err != nil {
				t.Fatal(err)
			}
			a := types.Attachment{Filename: "abc.txt", URL: signedAttachment, Size: 3}
			if tc == "zero bytes" {
				a.Size = 0
			}
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			fetch := func(_ context.Context, u *url.URL) (*http.Response, error) {
				if u.String() != signedAttachment {
					t.Fatal("lost signed query")
				}
				resp := &http.Response{StatusCode: 200, ContentLength: -1}
				var body io.Reader = strings.NewReader("abc")
				switch tc {
				case "zero bytes":
					body = strings.NewReader("")
				case "redirect":
					resp.StatusCode = 302
					resp.Header = http.Header{"Location": {"https://evil.test"}}
				case "partial response":
					resp.StatusCode = 206
				case "wrong length":
					resp.ContentLength = 10
				case "truncated":
					body = strings.NewReader("ab")
				case "oversized":
					body = strings.NewReader("abcd")
				case "read failure":
					body = io.MultiReader(body, iotest.ErrReader(errors.New(signedAttachment)))
				case "request failure":
					return nil, errors.New(signedAttachment)
				case "revoked during copy":
					body = io.TeeReader(body, revokeDownload(cancel))
				}
				resp.Body = io.NopCloser(body)
				return resp, nil
			}
			ok, err := saveAttachment(t.Context(), a, ctx.Err, func(string) (string, error) { return dst, nil }, fetch)
			success := tc == "success" || tc == "zero bytes"
			if ok != success || (err == nil) != success || err != nil && strings.Contains(err.Error(), "secret") {
				t.Fatalf("saved = %v, err = %v", ok, err)
			}
			want := "original"
			if success {
				want = "abc"[:a.Size]
				info, err := os.Stat(dst)
				if err != nil || !info.Mode().IsRegular() || runtime.GOOS != "windows" && info.Mode()&0o111 != 0 {
					t.Fatalf("not a regular non-executable file: %v, %v", info, err)
				}
			}
			if got, err := os.ReadFile(dst); err != nil || string(got) != want {
				t.Fatalf("file = %q, %v, want %q", got, err, want)
			}
			if files, err := os.ReadDir(dir); err != nil || len(files) != 1 {
				t.Fatalf("unexpected temp files: %v, %v", files, err)
			}
		})
	}
}

type revokeDownload func()

func (revoke revokeDownload) Write(b []byte) (int, error) {
	revoke()
	return len(b), nil
}
