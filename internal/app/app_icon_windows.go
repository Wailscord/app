package app

import (
	"errors"
	"fmt"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/w32"
)

const appIconResource = 3

var customIcons []w32.HICON

func (s *AppService) showAppIcon(a *application.App, icon []byte) error {
	window, ok := a.Window.GetByName(MainWindow)
	if !ok {
		return errors.New("the main window is closed")
	}
	return application.InvokeSyncWithError(func() error {
		large, small, err := loadAppIcons(icon)
		if err != nil {
			return fmt.Errorf("load app icon: %w", err)
		}
		previous := customIcons
		customIcons = nil
		if len(icon) != 0 {
			customIcons = []w32.HICON{large, small}
		}
		hwnd := w32.HWND(window.NativeWindow())
		w32.SendMessage(hwnd, w32.WM_SETICON, w32.ICON_BIG, large)
		w32.SendMessage(hwnd, w32.WM_SETICON, w32.ICON_SMALL, small)
		for _, handle := range previous {
			w32.DestroyIcon(handle)
		}
		return nil
	})
}

func loadAppIcons(icon []byte) (large, small w32.HICON, err error) {
	if len(icon) == 0 {
		large, err = application.NewIconFromResource(w32.GetModuleHandle(""), appIconResource)
		return large, 0, err
	}
	if large, err = w32.CreateLargeHIconFromImage(icon); err != nil {
		return 0, 0, err
	}
	if small, err = w32.CreateSmallHIconFromImage(icon); err != nil {
		w32.DestroyIcon(large)
		return 0, 0, err
	}
	return large, small, nil
}
