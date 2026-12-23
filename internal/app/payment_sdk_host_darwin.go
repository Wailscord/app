//go:build darwin && !ios && cgo && !server

package app

/*
#cgo CFLAGS: -fblocks
#cgo LDFLAGS: -framework AppKit -framework Foundation -framework WebKit
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>

void wailscordReadPaymentSDKParentOrigin(void *window, uintptr_t handle);
bool wailscordObservePaymentSDKDocument(void *window, uint64_t generation, uintptr_t observer);
bool wailscordPaymentSDKDocumentMatches(void *window, uint64_t generation);
void wailscordReleasePaymentSDKDocument(uintptr_t observer);
void wailscordInstallPaymentSDKHost(void *window, const char *url, const char *parentOrigin, const char *rules, const char *childRules, uint64_t generation, uintptr_t authorization);
bool wailscordConfigurePaymentSDKPopup(uintptr_t authorization);
void wailscordRevokePaymentSDKHost(uintptr_t authorization);
*/
import "C"

import (
	"context"
	"errors"
	"net/url"
	"runtime/cgo"
	"sync/atomic"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/Wailscord/app/internal/paymentprivacy"
	"github.com/Wailscord/app/internal/paymentsdk"
)

func invokePaymentSDKMain(ctx context.Context, run func() error) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	result := make(chan error, 1)
	application.InvokeAsync(func() {
		if err := ctx.Err(); err != nil {
			result <- err
			return
		}
		result <- run()
	})
	select {
	case <-ctx.Done():
		return ctx.Err()
	case err := <-result:
		if canceled := ctx.Err(); canceled != nil {
			return canceled
		}
		return err
	}
}

const hasNativeDocument = true

func preparePaymentSDKBridge(ctx context.Context, s *AppService) (*paymentSDKDocument, error) {
	if s.c.app.Load() == nil {
		return nil, nil
	}
	ctx, cancel := context.WithTimeout(ctx, paymentSDKStartupTimeout)
	defer cancel()
	window, err := s.paymentMainWindow(ctx)
	if err != nil {
		return nil, err
	}
	s.watchPaymentSDKHosts()
	parent, err := paymentSDKParentOrigin(ctx, window)
	if err != nil {
		return nil, err
	}
	if parent.unsupported {
		return nil, nil
	}
	if _, err := s.paymentMainWindow(ctx); err != nil {
		return nil, err
	}
	if existing := s.paymentSDK.existingDocument(window, parent); existing != nil {
		if err := paymentSDKDocumentValid(ctx, existing); err != nil {
			return nil, err
		}
		return existing, nil
	}
	document := newPaymentSDKDocument(&s.paymentSDK, window, parent)
	result := make(chan error, 1)
	application.InvokeAsync(func() {
		if err := ctx.Err(); err != nil {
			result <- err
			return
		}
		if document.revoked.Load() {
			result <- errors.New("payment SDK main document was revoked")
			return
		}
		handle := cgo.NewHandle(document)
		if !C.wailscordObservePaymentSDKDocument(window.NativeWindow(), C.uint64_t(parent.documentGeneration), C.uintptr_t(handle)) {
			handle.Delete()
			result <- errors.New("payment SDK main document changed before registration")
			return
		}
		document.attachNative(func() {
			application.InvokeAsync(func() { C.wailscordReleasePaymentSDKDocument(C.uintptr_t(handle)) })
		})
		result <- nil
	})
	select {
	case <-ctx.Done():
		document.revoke()
		return nil, ctx.Err()
	case err := <-result:
		if err != nil {
			document.revoke()
			return nil, err
		}
	}
	if _, err := s.paymentMainWindow(ctx); err != nil {
		document.revoke()
		return nil, err
	}
	bound, ok := s.paymentSDK.bindDocument(document)
	if !ok {
		document.revoke()
		return nil, errors.New("payment SDK main document is no longer available")
	}
	if err := paymentSDKDocumentValid(ctx, bound); err != nil {
		return nil, err
	}
	return bound, nil
}

func paymentSDKParentOrigin(ctx context.Context, window application.Window) (paymentSDKOriginResult, error) {
	result := make(chan paymentSDKOriginResult, 1)
	application.InvokeAsync(func() {
		if err := ctx.Err(); err != nil {
			result <- paymentSDKOriginResult{err: err}
			return
		}
		handle := cgo.NewHandle(result)
		C.wailscordReadPaymentSDKParentOrigin(window.NativeWindow(), C.uintptr_t(handle))
	})
	select {
	case value := <-result:
		if err := ctx.Err(); err != nil {
			return paymentSDKOriginResult{}, err
		}
		return value, value.err
	case <-ctx.Done():
		return paymentSDKOriginResult{}, ctx.Err()
	}
}

func paymentSDKDocumentValid(ctx context.Context, document *paymentSDKDocument) error {
	return invokePaymentSDKMain(ctx, func() error {
		if document.revoked.Load() || !bool(C.wailscordPaymentSDKDocumentMatches(document.window.NativeWindow(), C.uint64_t(document.parent.documentGeneration))) {
			document.revoke()
			return errors.New("payment SDK originating main document changed")
		}
		return nil
	})
}

//export wailscordPaymentSDKParentOriginRead
func wailscordPaymentSDKParentOriginRead(handle C.uintptr_t, raw, documentURL, message *C.char, generation C.uint64_t, unsupported C.bool) {
	h := cgo.Handle(handle)
	defer h.Delete()
	result := paymentSDKOriginResult{}
	if bool(unsupported) {
		result.unsupported = true
	} else if text := C.GoString(message); text != "" {
		result.err = errors.New(text)
	} else {
		origin := C.GoString(raw)
		expected, err := paymentsdk.DocumentOrigin(C.GoString(documentURL))
		if err != nil || origin != "null" && origin != expected || generation == 0 {
			result.err = errors.New("payment SDK parent origin does not match the real native document")
		} else {
			result.origin, result.documentOrigin = origin, expected
			result.documentGeneration = uint64(generation)
		}
	}
	h.Value().(chan paymentSDKOriginResult) <- result
}

//export wailscordPaymentSDKDocumentInvalidated
func wailscordPaymentSDKDocumentInvalidated(handle C.uintptr_t) {
	h := cgo.Handle(handle)
	defer h.Delete()
	h.Value().(*paymentSDKDocument).revoke()
}

type paymentSDKNativeAccess struct {
	lease     *paymentSDKLease
	result    chan error
	closed    chan struct{}
	revoke    func()
	abandoned atomic.Bool
}

func completePaymentSDKInstall(handle cgo.Handle, err error) {
	access := handle.Value().(*paymentSDKNativeAccess)
	if err != nil {
		handle.Delete()
		close(access.closed)
	}
	access.result <- err
	if err == nil && access.abandoned.Load() {
		access.revoke()
	}
}

func installPaymentSDKHost(ctx context.Context, lease *paymentSDKLease) error {
	rules, err := paymentsdk.IsolationRuleList(lease.parentDocumentOrigin, lease.info.URL)
	if err != nil {
		return err
	}
	parentURL, err := url.Parse(lease.parentDocumentOrigin)
	if err != nil {
		return err
	}
	childRules, err := paymentprivacy.ChildRuleList(parentURL.Hostname())
	if err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	access := &paymentSDKNativeAccess{lease: lease, result: make(chan error, 1), closed: make(chan struct{})}
	handle := cgo.NewHandle(access)
	access.revoke = func() {
		application.InvokeAsync(func() { C.wailscordRevokePaymentSDKHost(C.uintptr_t(handle)) })
	}
	application.InvokeAsync(func() {
		if err := ctx.Err(); err != nil {
			completePaymentSDKInstall(handle, err)
			return
		}
		if !lease.valid() {
			completePaymentSDKInstall(handle, errors.New("payment SDK lease is revoked"))
			return
		}
		url := C.CString(lease.info.URL)
		parent := C.CString(lease.parentDocumentOrigin)
		policy := C.CString(rules)
		childPolicy := C.CString(childRules)
		defer C.free(unsafe.Pointer(url))
		defer C.free(unsafe.Pointer(parent))
		defer C.free(unsafe.Pointer(policy))
		defer C.free(unsafe.Pointer(childPolicy))
		C.wailscordInstallPaymentSDKHost(lease.window.NativeWindow(), url, parent, policy, childPolicy, C.uint64_t(lease.documentGeneration), C.uintptr_t(handle))
	})
	releaseNative := func() {
		access.abandoned.Store(true)
		access.revoke()
	}
	abandon := func() {
		releaseNative()
		lease.revoke()
	}
	select {
	case err := <-access.result:
		if err != nil {
			return err
		}
	case <-ctx.Done():
		abandon()
		return ctx.Err()
	}
	if err := ctx.Err(); err != nil {
		abandon()
		return err
	}
	closeNative := func() <-chan struct{} {
		releaseNative()
		return access.closed
	}
	configure := func() error {
		return application.InvokeSyncWithResult(func() error {
			if !lease.valid() || !bool(C.wailscordConfigurePaymentSDKPopup(C.uintptr_t(handle))) {
				return errors.New("native Venmo authorization is unavailable for this payment lease")
			}
			return nil
		})
	}
	if !lease.attachNative(closeNative, configure) {
		return errors.New("payment SDK lease is revoked")
	}
	return nil
}

//export wailscordPaymentSDKAuthorized
func wailscordPaymentSDKAuthorized(handle C.uintptr_t) C.bool {
	return C.bool(cgo.Handle(handle).Value().(*paymentSDKNativeAccess).lease.valid())
}

//export wailscordPaymentSDKInstalled
func wailscordPaymentSDKInstalled(handle C.uintptr_t, message *C.char) {
	var err error
	if text := C.GoString(message); text != "" {
		err = errors.New(text)
	}
	completePaymentSDKInstall(cgo.Handle(handle), err)
}

//export wailscordPaymentSDKInvalidate
func wailscordPaymentSDKInvalidate(handle C.uintptr_t) {
	cgo.Handle(handle).Value().(*paymentSDKNativeAccess).lease.revoke()
}

//export wailscordPaymentSDKRelease
func wailscordPaymentSDKRelease(handle C.uintptr_t) {
	releasePaymentSDKAccess(cgo.Handle(handle))
}

func releasePaymentSDKAccess(handle cgo.Handle) {
	access := handle.Value().(*paymentSDKNativeAccess)
	access.lease.revoke()
	close(access.closed)
	handle.Delete()
}
