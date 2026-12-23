package app

import (
	"errors"
	"os"
	"strings"
	"testing"

	"golang.org/x/sys/unix"
)

func TestAttachmentQuarantine(t *testing.T) {
	f, err := os.CreateTemp(t.TempDir(), "file")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if err := quarantineAttachment(f); err != nil {
		t.Fatal(err)
	}
	var value [256]byte
	n, err := unix.Fgetxattr(int(f.Fd()), "com.apple.quarantine", value[:])
	if errors.Is(err, unix.ENOTSUP) {
		t.Skip("filesystem cannot store quarantine attributes")
	}
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(string(value[:n]), "0081;") {
		t.Errorf("unexpected quarantine flags in %q", value[:n])
	}
}
