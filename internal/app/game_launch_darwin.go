//go:build darwin && !ios && cgo

package app

/*
#cgo LDFLAGS: -framework AppKit -framework Foundation
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
bool wailscordGameURLRegistered(const char *target);
bool wailscordPaymentSDKDocumentMatches(void *window, uint64_t generation);
bool wailscordOpenGameURL(const char *target);
*/
import "C"

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"unsafe"

	"github.com/Wailscord/app/sdk/snowflake"
)

func registeredGameLaunchTarget(id snowflake.ID) (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return resolveRegisteredGame(id, filepath.Join(home, "Library", "Application Support", "discord", "games"), func(target string) bool {
		raw := C.CString(target)
		defer C.free(unsafe.Pointer(raw))
		return bool(C.wailscordGameURLRegistered(raw))
	})
}

func withGameDocument(ctx context.Context, document *paymentSDKDocument, current func() bool, action func() error) error {
	return invokePaymentSDKMain(ctx, func() error {
		if !current() || document.revoked.Load() || !bool(C.wailscordPaymentSDKDocumentMatches(document.window.NativeWindow(), C.uint64_t(document.parent.documentGeneration))) {
			return errors.New("game command session or document changed")
		}
		return action()
	})
}

func dispatchGameURL(target string) error {
	raw := C.CString(target)
	defer C.free(unsafe.Pointer(raw))
	if !bool(C.wailscordOpenGameURL(raw)) {
		return errors.New("the OS rejected the game URL")
	}
	return nil
}
