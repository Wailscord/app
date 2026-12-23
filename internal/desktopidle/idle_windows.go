package desktopidle

import (
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	lastInput = windows.NewLazySystemDLL("user32.dll").NewProc("GetLastInputInfo")
	tickCount = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetTickCount")
)

func SinceInput() time.Duration {
	info := struct{ size, tick uint32 }{size: 8}
	if ok, _, _ := lastInput.Call(uintptr(unsafe.Pointer(&info))); ok == 0 {
		return -1
	}
	now, _, _ := tickCount.Call()
	return time.Duration(uint32(now)-info.tick) * time.Millisecond
}

func Observe(func(locked, suspended bool)) func() { return func() {} }
