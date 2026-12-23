//go:build darwin && !ios && cgo && !server

package app

/*
#cgo CFLAGS: -fblocks
#cgo LDFLAGS: -framework AppKit -framework Foundation -framework WebKit
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>

void wailscordCompilePaymentPrivacy(const char *rules, size_t length, const char *identifier, uintptr_t handle);
bool wailscordAttachPaymentPrivacy(void *window);
bool wailscordPaymentSDKDocumentMatches(void *window, uint64_t generation);
*/
import "C"

import (
	"context"
	"errors"
	"runtime/cgo"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/Wailscord/app/internal/paymentprivacy"
)

var paymentPrivacyCompilation paymentSDKCompilation

func compilePaymentPrivacy(ctx context.Context) error {
	return paymentPrivacyCompilation.wait(ctx, func(complete func(error)) {
		handle := cgo.NewHandle(complete)
		application.InvokeAsync(func() {
			identifier := C.CString("dev.wailscord." + paymentprivacy.Policy)
			defer C.free(unsafe.Pointer(identifier))
			C.wailscordCompilePaymentPrivacy(
				(*C.char)(unsafe.Pointer(unsafe.StringData(paymentprivacy.RuleList))),
				C.size_t(len(paymentprivacy.RuleList)), identifier, C.uintptr_t(handle),
			)
		})
	})
}

//export wailscordPaymentPrivacyCompiled
func wailscordPaymentPrivacyCompiled(handle C.uintptr_t, message *C.char) {
	h := cgo.Handle(handle)
	defer h.Delete()
	var err error
	if text := C.GoString(message); text != "" {
		err = errors.New(text)
	}
	h.Value().(func(error))(err)
}

func preparePaymentSDKHost(ctx context.Context, lease *paymentSDKLease) error {
	if err := paymentSDKDocumentValid(ctx, lease.document); err != nil {
		return err
	}
	if !lease.valid() {
		return errors.New("payment SDK lease is revoked")
	}
	if err := compilePaymentPrivacy(ctx); err != nil {
		return err
	}
	if !lease.valid() {
		return errors.New("payment SDK lease is revoked")
	}
	return invokePaymentSDKMain(ctx, func() error {
		if !lease.valid() {
			return errors.New("payment SDK lease is revoked")
		}
		if !C.wailscordPaymentSDKDocumentMatches(lease.window.NativeWindow(), C.uint64_t(lease.documentGeneration)) {
			lease.document.revoke()
			return errors.New("payment SDK originating main document changed")
		}
		if !C.wailscordAttachPaymentPrivacy(lease.window.NativeWindow()) {
			return errors.New("payment SDK privacy rules could not attach to the native web view")
		}
		return nil
	})
}
