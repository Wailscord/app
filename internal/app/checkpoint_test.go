package app

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestSaveCheckpointImage(t *testing.T) {
	file := filepath.Join(t.TempDir(), "card.png")
	choose := func() (string, error) { return file, nil }
	valid := func() error { return nil }
	card := func(width int) []byte {
		var b bytes.Buffer
		if err := png.Encode(&b, image.NewNRGBA(image.Rect(0, 0, width, 64))); err != nil {
			t.Fatal(err)
		}
		return b.Bytes()
	}
	for _, data := range [][]byte{nil, []byte("not png"), card(1023)} {
		if saved, err := saveCheckpointImage(t.Context(), data, valid, func() (string, error) {
			t.Fatal("prompted for invalid image")
			return "", nil
		}); saved || err == nil {
			t.Fatal("accepted invalid data")
		}
	}
	data := card(1024)
	if saved, err := saveCheckpointImage(t.Context(), data, valid, func() (string, error) { return "", nil }); saved || err != nil {
		t.Fatalf("cancellation: %v, %v", saved, err)
	}
	if saved, err := saveCheckpointImage(t.Context(), data, valid, func() (string, error) { return file + ".sh", nil }); saved || err == nil {
		t.Fatal("accepted non-PNG path")
	}
	if saved, err := saveCheckpointImage(t.Context(), data, valid, choose); !saved || err != nil {
		t.Fatalf("save: %v, %v", saved, err)
	}
	if info, err := os.Stat(file); err != nil || runtime.GOOS != "windows" && info.Mode().Perm()&0077 != 0 {
		t.Fatalf("image permissions: %v, %v", info, err)
	}
	checks := 0
	revoke := func() error {
		checks++
		if checks == 2 {
			return context.Canceled
		}
		return nil
	}
	if saved, err := saveCheckpointImage(t.Context(), data, revoke, choose); saved || !errors.Is(err, context.Canceled) {
		t.Fatalf("revocation before rename: %v, %v", saved, err)
	}
	if written, err := os.ReadFile(file); err != nil || !bytes.Equal(written, data) {
		t.Fatal("saved image changed")
	}
	if files, err := os.ReadDir(filepath.Dir(file)); err != nil || len(files) != 1 {
		t.Fatal("temporary image left behind")
	}
}
