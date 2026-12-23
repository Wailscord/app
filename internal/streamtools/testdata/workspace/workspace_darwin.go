//go:build darwin && !ios && cgo

package workspace

/*
#cgo LDFLAGS: -framework AppKit -framework Foundation
#include <stdbool.h>
void *newStreamWorkspace(bool running);
void streamWorkspaceEvents(void *workspace);
void closeStreamWorkspace(void *workspace);
*/
import "C"

import "unsafe"

func New(running bool) unsafe.Pointer { return C.newStreamWorkspace(C.bool(running)) }

func Events(w unsafe.Pointer) { C.streamWorkspaceEvents(w) }

func Close(w unsafe.Pointer) { C.closeStreamWorkspace(w) }
