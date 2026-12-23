//go:build (!linux || android) && (!darwin || ios || !cgo)

package streamtools

import "testing"

func TestObserveUnavailable(t *testing.T) {
	stop := Observe(func(count int) { t.Errorf("unexpected count %d", count) })
	if stop != nil {
		t.Error("Observe returned a stop function on an unsupported platform")
	}
}
