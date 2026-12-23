package app

import (
	"context"

	"github.com/wailsapp/wails/v3/pkg/application"
)

const EventOpenSettings = "app:open-settings"

const appName = "Wailscord"

func (c *Core) ApplicationMenu(a *application.App, devtools bool) *application.Menu {
	m := a.Menu.New()

	app := m.AddSubmenu(appName)
	app.Add("About " + appName).SetRole(application.About)
	app.Add("Check for Updates...").OnClick(func(*application.Context) {
		st := c.checkUpdates(context.Background())
		c.emit(EventOpenSettings, map[string]any{"section": "wailscord-updates", "update": st})
	})
	app.Add("Acknowledgements").OnClick(func(*application.Context) {
		if err := openURL(a, "https://discord.com/acknowledgements"); err != nil {
			c.log.Warn("open acknowledgements", "err", err)
		}
	})
	app.AddSeparator()
	app.Add("Preferences").SetAccelerator("CmdOrCtrl+,").OnClick(func(*application.Context) {
		c.emit(EventOpenSettings, map[string]any{"section": ""})
	})
	app.AddSeparator()
	app.AddRole(application.ServicesMenu)
	app.AddSeparator()
	app.AddRole(application.Hide).FindByRole(application.Hide).SetLabel("Hide " + appName)
	app.AddRole(application.HideOthers)
	app.AddRole(application.ShowAll)
	app.AddSeparator()
	app.AddRole(application.Quit).FindByRole(application.Quit).SetLabel("Quit " + appName)

	edit := m.AddSubmenu("Edit")
	edit.AddRole(application.Undo)
	edit.AddRole(application.Redo)
	edit.AddSeparator()
	edit.AddRole(application.Cut)
	edit.AddRole(application.Copy)
	edit.AddRole(application.Paste)
	edit.AddRole(application.SelectAll)

	view := m.AddSubmenu("View")
	view.AddRole(application.ForceReload).FindByRole(application.ForceReload).SetLabel("Reload").SetAccelerator("CmdOrCtrl+R")
	if devtools {
		view.AddSeparator()
		view.AddSubmenu("Developer").AddRole(application.OpenDevTools)
	}

	win := m.AddSubmenu("Window")
	win.AddRole(application.Minimise)
	win.AddRole(application.CloseWindow)

	help := m.AddSubmenu("Help")
	help.Add("Discord Help").OnClick(func(*application.Context) {
		if err := openURL(a, "https://support.discord.com"); err != nil {
			c.log.Warn("open help", "err", err)
		}
	})
	return m
}
