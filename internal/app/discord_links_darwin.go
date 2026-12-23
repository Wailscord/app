//go:build darwin && !ios && cgo && !server

package app

/*
#cgo LDFLAGS: -framework AppKit -framework CoreServices
#include <stdbool.h>

bool wailscordClaimDiscordLinks(bool claim);
*/
import "C"

import "errors"

func claimDiscordLinks(claim bool) error {
	if !C.wailscordClaimDiscordLinks(C.bool(claim)) {
		return errors.New("macOS didn't change which app opens Discord links.")
	}
	return nil
}
