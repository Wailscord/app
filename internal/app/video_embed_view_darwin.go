//go:build darwin && !ios && cgo && !server

package app

/*
#cgo CFLAGS: -fblocks
#cgo LDFLAGS: -framework AppKit -framework Foundation -framework WebKit
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>

void *wailscordNewVideoEmbed(void *window, uint64_t generation, uintptr_t handle, const char *playerURL, const char *options, bool fullscreen, const char *rules, const char *bootstrap);
void wailscordCloseVideoEmbed(void *view);
bool wailscordLayoutVideoEmbed(void *view, double left, double top, double width, double height, bool visible);
bool wailscordPauseVideoEmbed(void *view);
*/
import "C"

import (
	"context"
	"errors"
	"runtime/cgo"
	"sync/atomic"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
)

type videoEmbedView struct {
	lease   *paymentSDKLease
	events  chan string
	closed  chan struct{}
	closing atomic.Bool

	native unsafe.Pointer
	handle cgo.Handle
}

func newVideoEmbedView(ctx context.Context, lease *paymentSDKLease, video VideoEmbed, receive func(string)) (*videoEmbedView, error) {
	if err := paymentSDKDocumentValid(ctx, lease.document); err != nil {
		return nil, err
	}
	rules, err := videoEmbedRules(lease.parentDocumentOrigin)
	if err != nil {
		return nil, err
	}
	if err := compilePaymentPrivacy(ctx); err != nil {
		return nil, err
	}
	v := &videoEmbedView{lease: lease, events: make(chan string, 17), closed: make(chan struct{})}
	err = invokePaymentSDKMain(ctx, func() error {
		if v.closing.Load() || !lease.valid() {
			return errors.New("Video embed lease expired")
		}
		src, query, fullscreen := video.playerOptions()
		options := C.CString(query)
		defer C.free(unsafe.Pointer(options))
		playerURL, policy, script := C.CString(src), C.CString(rules), C.CString(videoEmbedBootstrap)
		defer C.free(unsafe.Pointer(playerURL))
		defer C.free(unsafe.Pointer(policy))
		defer C.free(unsafe.Pointer(script))
		v.handle = cgo.NewHandle(v)
		v.native = C.wailscordNewVideoEmbed(lease.window.NativeWindow(), C.uint64_t(lease.documentGeneration),
			C.uintptr_t(v.handle), playerURL, options, C.bool(fullscreen), policy, script)
		if v.native == nil {
			return errors.New("Video embed window or application identity unavailable")
		}
		return nil
	})
	if err == nil {
		select {
		case event := <-v.events:
			if event != "installed" || !lease.valid() {
				err = errors.New("Video embed isolation failed")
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

func (v *videoEmbedView) relay(receive func(string)) {
	for {
		select {
		case <-v.closed:
			return
		case event := <-v.events:
			if v.closing.Load() {
				return
			}
			receive(event)
			if event == "failed" {
				v.close()
				return
			}
		}
	}
}

func (v *videoEmbedView) close() <-chan struct{} {
	if v.closing.CompareAndSwap(false, true) {
		application.InvokeAsync(func() {
			C.wailscordCloseVideoEmbed(v.native)
			v.native = nil
			if v.handle != 0 {
				v.handle.Delete()
			}
			close(v.closed)
		})
	}
	return v.closed
}

func (v *videoEmbedView) layout(ctx context.Context, bounds MainActivityBounds) error {
	if !bounds.valid() {
		return errors.New("invalid video embed layout")
	}
	return invokePaymentSDKMain(ctx, func() error {
		if v.closing.Load() || !bool(C.wailscordLayoutVideoEmbed(v.native, C.double(bounds.Left), C.double(bounds.Top),
			C.double(bounds.Width), C.double(bounds.Height), C.bool(bounds.Visible))) {
			return errors.New("Video embed layout unavailable")
		}
		return nil
	})
}

func (v *videoEmbedView) pause(ctx context.Context) error {
	return invokePaymentSDKMain(ctx, func() error {
		if v.closing.Load() || !bool(C.wailscordPauseVideoEmbed(v.native)) {
			return errors.New("Video embed player unavailable")
		}
		return nil
	})
}

//export wailscordVideoEmbedAuthorized
func wailscordVideoEmbedAuthorized(handle C.uintptr_t) C.bool {
	v := cgo.Handle(handle).Value().(*videoEmbedView)
	return C.bool(!v.closing.Load() && v.lease.valid())
}

//export wailscordVideoEmbedReceive
func wailscordVideoEmbedReceive(handle C.uintptr_t, raw *C.char) C.bool {
	v := cgo.Handle(handle).Value().(*videoEmbedView)
	return C.bool(queuePacket(v.events, raw))
}
