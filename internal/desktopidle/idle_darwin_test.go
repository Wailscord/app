//go:build darwin && !ios && cgo

package desktopidle

import (
	"math"
	"testing"
	"time"
)

func TestIdleDuration(t *testing.T) {
	for _, tc := range []struct {
		seconds float64
		want    time.Duration
	}{
		{0.999, 0},
		{math.Nextafter(60, 0), 59 * time.Second},
		{60, time.Minute},
	} {
		if got := idleDuration(tc.seconds); got != tc.want {
			t.Errorf("idleDuration(%g) = %v; want %v", tc.seconds, got, tc.want)
		}
	}
}

func TestInvalidIdleDuration(t *testing.T) {
	for _, seconds := range []float64{-0.1, math.NaN(), math.Inf(1), math.MaxFloat64, 1 << 35} {
		if got := idleDuration(seconds); got >= 0 {
			t.Errorf("idleDuration(%g) = %v; want a negative duration", seconds, got)
		}
	}
}
