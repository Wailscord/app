package app

import "github.com/wailsapp/wails/v3/pkg/application"

const trayPersistent = false

func trayVisible() bool { return false }

func setTrayIcon(item *application.SystemTray, icon []byte, _ bool, _ int) {
	item.SetTemplateIcon(icon)
}
