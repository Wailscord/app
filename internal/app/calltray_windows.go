package app

import (
	"image/color"

	"github.com/wailsapp/wails/v3/pkg/application"
)

const trayPersistent = true

func trayVisible() bool { return true }

func setTrayIcon(item *application.SystemTray, icon []byte, mask bool, badge int) {
	dark := icon
	if mask {
		dark = tint(icon, color.NRGBA{R: 0xff, G: 0xff, B: 0xff})
	}
	item.SetIcon(badged(icon, badge))
	item.SetDarkModeIcon(badged(dark, badge))
}
