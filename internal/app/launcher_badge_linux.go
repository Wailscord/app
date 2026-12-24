//go:build linux && !android

package app

import "github.com/godbus/dbus/v5"

func setLauncherBadge(count int) error {
	bus, err := dbus.SessionBus()
	if err != nil {
		return err
	}
	return bus.Emit("/io/github/wailscord", "com.canonical.Unity.LauncherEntry.Update", "application://io.github.wailscord.desktop", map[string]dbus.Variant{
		"count":         dbus.MakeVariant(int64(max(count, 0))),
		"count-visible": dbus.MakeVariant(count > 0),
	})
}
