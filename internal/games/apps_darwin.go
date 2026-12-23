//go:build darwin && !ios && cgo

package games

/*
#cgo LDFLAGS: -framework AppKit -framework Foundation
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>

typedef struct {
    int64_t started;
    bool active;
} WailscordAppState;

bool wailscordRunningApps(uintptr_t handle);
WailscordAppState wailscordRunningApp(const char *identifier, size_t length);
char *wailscordLocateApp(const char *identifier, size_t length, bool *running);
*/
import "C"

import (
	"errors"
	"runtime/cgo"
	"unsafe"
)

const catalogOS = "darwin"

func runningApps() ([]Candidate, error) {
	apps := []Candidate{}
	h := cgo.NewHandle(&apps)
	defer h.Delete()
	if !C.wailscordRunningApps(C.uintptr_t(h)) {
		return nil, errors.New("games: could not read running applications")
	}
	return apps, nil
}

//export wailscordAppendCandidate
func wailscordAppendCandidate(handle C.uintptr_t, id, name *C.char) {
	apps := cgo.Handle(handle).Value().(*[]Candidate)
	*apps = append(*apps, Candidate{ID: C.GoString(id), Name: C.GoString(name)})
}

func runningApp(id string) (started int64, active bool) {
	if id == "" {
		return 0, false
	}
	state := C.wailscordRunningApp((*C.char)(unsafe.Pointer(unsafe.StringData(id))), C.size_t(len(id)))
	return int64(state.started), bool(state.active)
}

func locateApp(id string) (path string, running bool) {
	if id == "" {
		return "", false
	}
	var open C.bool
	found := C.wailscordLocateApp((*C.char)(unsafe.Pointer(unsafe.StringData(id))), C.size_t(len(id)), &open)
	if found == nil {
		return "", false
	}
	defer C.free(unsafe.Pointer(found))
	return C.GoString(found), bool(open)
}
