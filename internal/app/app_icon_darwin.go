//go:build darwin && !ios && cgo && !server

package app

/*
#cgo LDFLAGS: -framework AppKit
#include <stddef.h>

void wailscordSetAppIcon(const void *icon, size_t length);
*/
import "C"

import (
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func (s *AppService) showAppIcon(_ *application.App, icon []byte) error {
	C.wailscordSetAppIcon(unsafe.Pointer(unsafe.SliceData(icon)), C.size_t(len(icon)))
	return nil
}
