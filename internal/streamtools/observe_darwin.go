//go:build darwin && !ios && cgo

package streamtools

/*
#cgo LDFLAGS: -framework AppKit -framework Foundation
#include <stdint.h>

void *wailscordObserveStreamTools(uintptr_t handle, void *workspace);
void wailscordStopObservingStreamTools(void *observer);
*/
import "C"

import (
	"runtime/cgo"
	"sync"
	"unsafe"
)

func Observe(notify func(count int)) func() {
	return observe(nil, notify)
}

func observe(workspace unsafe.Pointer, notify func(int)) func() {
	h := cgo.NewHandle(notify)
	observer := C.wailscordObserveStreamTools(C.uintptr_t(h), workspace)
	return sync.OnceFunc(func() {
		C.wailscordStopObservingStreamTools(observer)
		h.Delete()
	})
}

//export wailscordStreamToolsChanged
func wailscordStreamToolsChanged(handle C.uintptr_t, count C.size_t) {
	notify := cgo.Handle(handle).Value().(func(int))
	notify(int(count))
}
