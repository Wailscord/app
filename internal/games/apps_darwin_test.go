//go:build darwin && !ios && cgo

package games

import "testing"

func TestRunningAppAbsent(t *testing.T) {
	const id = "invalid.wailscord.tests.<absent>"
	if started, active := runningApp(id); started != 0 || active {
		t.Fatalf("runningApp(%q) = (%d, %t); want (0, false)", id, started, active)
	}
}
