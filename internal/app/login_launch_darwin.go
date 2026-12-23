//go:build darwin && !ios

package app

/*
#cgo LDFLAGS: -framework AppKit
#include <stdbool.h>

bool wailscordOpenedAtLogin(void);
*/
import "C"

func openedAtLogin() bool { return bool(C.wailscordOpenedAtLogin()) }
