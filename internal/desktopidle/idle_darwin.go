//go:build darwin && !ios && cgo

package desktopidle

/*
#cgo LDFLAGS: -framework AppKit -framework Foundation -framework CoreGraphics
#include <stdbool.h>
#include <stdint.h>

double wailscordIdleSeconds(void);
void *wailscordObserveIdle(uintptr_t handle);
void wailscordStopObservingIdle(void *observer);
*/
import "C"

import (
	"math"
	"runtime/cgo"
	"sync"
	"time"
)

func SinceInput() time.Duration {
	return idleDuration(float64(C.wailscordIdleSeconds()))
}

func idleDuration(seconds float64) time.Duration {
	if !(seconds >= 0 && seconds < float64(math.MaxInt64/time.Second+1)) {
		return -1
	}
	return time.Duration(seconds) * time.Second
}

func Observe(notify func(locked, suspended bool)) func() {
	h := cgo.NewHandle(notify)
	observer := C.wailscordObserveIdle(C.uintptr_t(h))
	return sync.OnceFunc(func() {
		C.wailscordStopObservingIdle(observer)
		h.Delete()
	})
}

//export wailscordIdleChanged
func wailscordIdleChanged(handle C.uintptr_t, locked, suspended C.bool) {
	notify := cgo.Handle(handle).Value().(func(bool, bool))
	notify(bool(locked), bool(suspended))
}
