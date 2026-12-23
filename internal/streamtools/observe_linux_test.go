//go:build linux && !android

package streamtools

import (
	"os"
	"path/filepath"
	"testing"
)

func TestRunningCountsOBS(t *testing.T) {
	proc := t.TempDir()
	for pid, comm := range map[string]string{"10": "obs\n", "11": "obs-ffmpeg-mux\n", "12": "obs\n", "self": "obs\n"} {
		if err := os.Mkdir(filepath.Join(proc, pid), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(proc, pid, "comm"), []byte(comm), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if got := running(proc); got != 2 {
		t.Fatalf("running() = %d; want 2", got)
	}
}
