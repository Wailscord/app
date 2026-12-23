package identity

import (
	"unsafe"

	"golang.org/x/sys/windows"
)

var defaultTimeZone = windows.NewLazySystemDLL("icu.dll").NewProc("ucal_getDefaultTimeZone")

func systemLanguages() []string {
	languages, err := windows.GetUserPreferredUILanguages(windows.MUI_LANGUAGE_NAME)
	if err != nil {
		return nil
	}
	return languages
}

func systemTimezone() string {
	if defaultTimeZone.Find() != nil {
		return ""
	}
	var zone [128]uint16
	var status int32
	_, _, _ = defaultTimeZone.Call(uintptr(unsafe.Pointer(&zone[0])), uintptr(len(zone)), uintptr(unsafe.Pointer(&status)))
	if status > 0 {
		return ""
	}
	return windows.UTF16ToString(zone[:])
}
