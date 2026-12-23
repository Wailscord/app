//go:build linux && !android && !server

package app

import (
	"net/url"
	"sync"
	"unsafe"

	"github.com/ebitengine/purego"
	"github.com/wailsapp/wails/v3/pkg/application"
)

type gtkClipboard struct {
	defaultDisplay func() uintptr
	clipboard      func(display uintptr) uintptr
	newBytes       func(data unsafe.Pointer, size uintptr) uintptr
	freeBytes      func(bytes uintptr)
	forBytes       func(mime string, bytes uintptr) uintptr
	union          func(providers unsafe.Pointer, count uintptr) uintptr
	setContent     func(clipboard, provider uintptr) int32
	unref          func(object uintptr)
}

var loadGTKClipboard = sync.OnceValues(func() (*gtkClipboard, error) {
	library, err := purego.Dlopen("libgtk-4.so.1", purego.RTLD_NOW|purego.RTLD_GLOBAL)
	if err != nil {
		return nil, err
	}
	var gtk gtkClipboard
	for name, function := range map[string]any{
		"gdk_display_get_default":            &gtk.defaultDisplay,
		"gdk_display_get_clipboard":          &gtk.clipboard,
		"g_bytes_new":                        &gtk.newBytes,
		"g_bytes_unref":                      &gtk.freeBytes,
		"gdk_content_provider_new_for_bytes": &gtk.forBytes,
		"gdk_content_provider_new_union":     &gtk.union,
		"gdk_clipboard_set_content":          &gtk.setContent,
		"g_object_unref":                     &gtk.unref,
	} {
		symbol, err := purego.Dlsym(library, name)
		if err != nil {
			return nil, err
		}
		purego.RegisterFunc(function, symbol)
	}
	return &gtk, nil
})

func (gtk *gtkClipboard) provider(mime, text string) uintptr {
	bytes := gtk.newBytes(unsafe.Pointer(unsafe.StringData(text)), uintptr(len(text)))
	defer gtk.freeBytes(bytes)
	return gtk.forBytes(mime, bytes)
}

func copyFileToClipboard(path string) bool {
	gtk, err := loadGTKClipboard()
	if err != nil {
		return false
	}
	target := (&url.URL{Scheme: "file", Path: path}).String()
	return application.InvokeSyncWithResult(func() bool {
		display := gtk.defaultDisplay()
		if display == 0 {
			return false
		}
		formats := [...]uintptr{
			gtk.provider("text/uri-list", target+"\r\n"),
			gtk.provider("x-special/gnome-copied-files", "copy\n"+target),
		}
		content := gtk.union(unsafe.Pointer(&formats[0]), uintptr(len(formats)))
		defer gtk.unref(content)
		return gtk.setContent(gtk.clipboard(display), content) != 0
	})
}
