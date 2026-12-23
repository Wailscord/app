//go:build darwin && !ios && cgo && !server

package app

/*
#cgo LDFLAGS: -framework AppKit -framework Foundation
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>

bool wailscordCheckSpelling(const char *word, size_t length, uintptr_t handle);
const char *wailscordEditorClipboardKind(void);
bool wailscordCopyFile(const char *path);
*/
import "C"

import (
	"errors"
	"runtime/cgo"
	"strings"
	"unicode"
	"unicode/utf8"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func (s *AppService) SpellingSuggestions(word string) ([]string, error) {
	if len(word) > 256 || !utf8.ValidString(word) {
		return nil, errors.New("spelling input must be at most 256 bytes of UTF-8")
	}
	if word == "" || strings.ContainsRune(word, 0) || strings.ContainsFunc(word, unicode.IsSpace) {
		return nil, nil
	}
	return application.InvokeSyncWithResult(func() []string {
		guesses := []string{}
		h := cgo.NewHandle(&guesses)
		defer h.Delete()
		if !C.wailscordCheckSpelling((*C.char)(unsafe.Pointer(unsafe.StringData(word))), C.size_t(len(word)), C.uintptr_t(h)) {
			return nil
		}
		return guesses
	}), nil
}

//export wailscordAppendSpellingGuess
func wailscordAppendSpellingGuess(handle C.uintptr_t, guess *C.char) {
	guesses := cgo.Handle(handle).Value().(*[]string)
	*guesses = append(*guesses, C.GoString(guess))
}

func copyFileToClipboard(path string) bool {
	return application.InvokeSyncWithResult(func() bool {
		text := C.CString(path)
		defer C.free(unsafe.Pointer(text))
		return bool(C.wailscordCopyFile(text))
	})
}

func (s *AppService) EditorClipboardKind() string {
	return application.InvokeSyncWithResult(func() string {
		return C.GoString(C.wailscordEditorClipboardKind())
	})
}
