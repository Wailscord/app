//go:build linux && !android

package app

import (
	"image/color"

	"github.com/godbus/dbus/v5"
	"github.com/wailsapp/wails/v3/pkg/application"
)

const trayPersistent = true

var trayColor = color.NRGBA{R: 0x9b, G: 0x9c, B: 0xa3}

func trayVisible() bool {
	bus, err := dbus.SessionBus()
	if err != nil {
		return false
	}
	var registered bool
	err = bus.Object("org.kde.StatusNotifierWatcher", "/StatusNotifierWatcher").
		StoreProperty("org.kde.StatusNotifierWatcher.IsStatusNotifierHostRegistered", &registered)
	return err == nil && registered
}

func setTrayIcon(item *application.SystemTray, icon []byte, mask bool, badge int) {
	item.SetLabel(appName)
	if mask {
		icon = tint(icon, trayColor)
	}
	item.SetIcon(badged(icon, badge))
}
