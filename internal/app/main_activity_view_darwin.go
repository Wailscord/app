//go:build darwin && !ios && cgo && !server

package app

/*
#cgo CFLAGS: -fblocks
#cgo LDFLAGS: -framework AppKit -framework Foundation -framework WebKit
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>

void *wailscordNewMainActivity(void *window, uint64_t generation, uintptr_t handle, const char *origin, const char *url, const char *rules, const char *bootstrap, size_t limit);
void wailscordCloseMainActivity(void *view);
bool wailscordLayoutMainActivity(void *view, double left, double top, double width, double height, bool visible, bool passive, bool muted);
bool wailscordPopOutMainActivity(void *view, bool popped, const char *title);
bool wailscordPostMainActivity(void *view, const void *packet, size_t length, size_t budget, bool tooltip);
*/
import "C"

import (
	"context"
	"encoding/json"
	"errors"
	"runtime/cgo"
	"sync/atomic"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
)

const mainActivityViewAvailable = true

type mainActivityView struct {
	lease   *paymentSDKLease
	ready   chan bool
	packets chan string
	closed  chan struct{}
	closing atomic.Bool

	native unsafe.Pointer
	handle cgo.Handle
}

func newMainActivityView(ctx context.Context, lease *paymentSDKLease, origin, guestURL string, receive func(epoch uint64, packet string)) (*mainActivityView, error) {
	rules, err := mainActivityGuestRules(ctx, lease, origin, guestURL)
	if err != nil {
		return nil, err
	}
	if err := compilePaymentPrivacy(ctx); err != nil {
		return nil, err
	}
	v := &mainActivityView{
		lease: lease, ready: make(chan bool, 1), packets: make(chan string, 33), closed: make(chan struct{}),
	}
	err = invokePaymentSDKMain(ctx, func() error {
		if v.closing.Load() || !lease.valid() {
			return errors.New("activity lease expired")
		}
		guest, src := C.CString(origin), C.CString(guestURL)
		policy, bootstrap := C.CString(rules), C.CString(mainActivityBootstrap)
		defer C.free(unsafe.Pointer(guest))
		defer C.free(unsafe.Pointer(src))
		defer C.free(unsafe.Pointer(policy))
		defer C.free(unsafe.Pointer(bootstrap))
		v.handle = cgo.NewHandle(v)
		v.native = C.wailscordNewMainActivity(lease.window.NativeWindow(), C.uint64_t(lease.documentGeneration),
			C.uintptr_t(v.handle), guest, src, policy, bootstrap, mainActivityRequestLimit)
		if v.native == nil {
			return errors.New("activity window is unavailable")
		}
		return nil
	})
	if err == nil {
		select {
		case ok := <-v.ready:
			if !ok || !lease.valid() {
				err = errors.New("activity guest isolation failed")
			}
		case <-ctx.Done():
		}
		if ctx.Err() != nil {
			err = ctx.Err()
		}
	}
	if err != nil {
		v.close()
		return nil, err
	}
	go v.relay(receive)
	return v, nil
}

func (v *mainActivityView) relay(receive func(uint64, string)) {
	for {
		select {
		case <-v.closed:
			return
		case packet := <-v.packets:
			if v.closing.Load() {
				return
			}
			receive(1, packet)
			if packet == "failed" {
				v.close()
				return
			}
		}
	}
}

func (v *mainActivityView) close() <-chan struct{} {
	if v.closing.CompareAndSwap(false, true) {
		application.InvokeAsync(func() {
			C.wailscordCloseMainActivity(v.native)
			v.native = nil
			if v.handle != 0 {
				v.handle.Delete()
			}
			close(v.closed)
		})
	}
	return v.closed
}

func (v *mainActivityView) layout(ctx context.Context, bounds MainActivityBounds) error {
	if !bounds.valid() {
		return errors.New("invalid activity layout")
	}
	return invokePaymentSDKMain(ctx, func() error {
		if v.closing.Load() {
			return errors.New("activity view closed")
		}
		title := C.CString(v.lease.main.app.Name)
		defer C.free(unsafe.Pointer(title))
		if !bool(C.wailscordPopOutMainActivity(v.native, C.bool(bounds.PopOut), title)) || !bool(C.wailscordLayoutMainActivity(v.native,
			C.double(bounds.Left), C.double(bounds.Top), C.double(bounds.Width), C.double(bounds.Height),
			C.bool(bounds.Visible), C.bool(bounds.passive), C.bool(bounds.Muted || !bounds.Visible))) {
			return errors.New("activity layout unavailable")
		}
		return nil
	})
}

func (v *mainActivityView) post(ctx context.Context, epoch uint64, packet []byte) error {
	if epoch != 1 {
		return nil
	}
	if len(packet) == 0 || len(packet) > mainActivityReplyLimit || packet[0] != '[' || !json.Valid(packet) {
		return errors.New("invalid activity response")
	}
	return v.deliver(ctx, packet, false)
}

func (v *mainActivityView) tooltip(ctx context.Context, tip *activityTooltip) error {
	packet, err := json.Marshal(tip)
	if err != nil {
		return err
	}
	return v.deliver(ctx, packet, true)
}

func (v *mainActivityView) deliver(ctx context.Context, packet []byte, tooltip bool) error {
	return invokePaymentSDKMain(ctx, func() error {
		if v.closing.Load() {
			return errors.New("activity view closed")
		}
		if !C.wailscordPostMainActivity(v.native, unsafe.Pointer(unsafe.SliceData(packet)), C.size_t(len(packet)), 2*mainActivityReplyLimit, C.bool(tooltip)) {
			return errors.New("activity frame unavailable")
		}
		return nil
	})
}

//export wailscordMainActivityAuthorized
func wailscordMainActivityAuthorized(handle C.uintptr_t) C.bool {
	v := cgo.Handle(handle).Value().(*mainActivityView)
	return C.bool(!v.closing.Load() && v.lease.valid())
}

//export wailscordMainActivityReady
func wailscordMainActivityReady(handle C.uintptr_t, ready C.bool) {
	cgo.Handle(handle).Value().(*mainActivityView).ready <- bool(ready)
}

//export wailscordMainActivityShare
func wailscordMainActivityShare(handle C.uintptr_t, manifest *C.char, data **C.char, count C.int) C.bool {
	v := cgo.Handle(handle).Value().(*mainActivityView)
	if count < 1 || count > 10 || manifest == nil || len(v.packets) >= cap(v.packets)-1 {
		return false
	}
	h := v.lease.main
	packet := C.GoString(manifest)
	if !h.location.assignedFrame() || h.staged.Load() != nil {
		v.packets <- packet
		return true
	}
	files := make([]string, count)
	for i, raw := range unsafe.Slice(data, count) {
		files[i] = C.GoString(raw)
	}
	h.staged.Store(&activityContentInput{packet: packet, files: files})
	v.packets <- "share"
	return true
}

func queuePacket(packets chan<- string, raw *C.char) bool {
	if raw == nil {
		packets <- "failed"
		return true
	}
	if len(packets) >= cap(packets)-1 {
		return false
	}
	packets <- C.GoString(raw)
	return true
}

//export wailscordMainActivityReceive
func wailscordMainActivityReceive(handle C.uintptr_t, raw *C.char) C.bool {
	v := cgo.Handle(handle).Value().(*mainActivityView)
	return C.bool(queuePacket(v.packets, raw))
}
