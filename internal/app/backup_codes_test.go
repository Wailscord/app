package app

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestSaveBackupCodes(t *testing.T) {
	const codes = "* 0001-ABCD (used)\r\n* 0002-abcd"
	const activation = "Account: test@example.invalid\r\n\r\n" + codes
	dir := t.TempDir()
	dst := filepath.Join(dir, "codes.txt")
	check := func() error { return nil }
	choose := func() (string, error) { return dst, nil }
	if saved, err := saveBackupCodes(t.Context(), activation, check, func() (string, error) { return "", nil }); saved || err != nil {
		t.Fatalf("cancel: %v, %v", saved, err)
	}
	if _, err := os.Stat(dst); !os.IsNotExist(err) {
		t.Fatal("created a file after cancellation")
	}
	if saved, err := saveBackupCodes(t.Context(), activation, check, choose); !saved || err != nil {
		t.Fatalf("save: %v, %v", saved, err)
	}
	if info, err := os.Stat(dst); err != nil || runtime.GOOS != "windows" && info.Mode().Perm()&0077 != 0 {
		t.Fatalf("recovery file is not private: %v, %v", info, err)
	}
	checks := 0
	revoke := func() error {
		checks++
		if checks == 2 {
			return context.Canceled
		}
		return nil
	}
	if saved, err := saveBackupCodes(t.Context(), codes, revoke, choose); saved || !errors.Is(err, context.Canceled) {
		t.Fatalf("revocation before rename: %v, %v", saved, err)
	}
	if raw, err := os.ReadFile(dst); err != nil || string(raw) != activation {
		t.Fatal("old backup lost after cancellation")
	}
	if files, err := os.ReadDir(dir); err != nil || len(files) != 1 {
		t.Fatal("temporary recovery file left behind")
	}
	for _, invalid := range []string{"", "* invalid", codes + "\r\nother", "private\nextra\r\n\r\n" + codes} {
		if saved, err := saveBackupCodes(t.Context(), invalid, check, func() (string, error) {
			t.Fatal("prompted for invalid backup data")
			return dst, nil
		}); saved || err == nil {
			t.Fatal("accepted invalid data")
		}
	}
	if saved, err := saveBackupCodes(t.Context(), codes, check, func() (string, error) { return dst + ".sh", nil }); saved || err == nil {
		t.Fatal("accepted non-text destination")
	}
}
