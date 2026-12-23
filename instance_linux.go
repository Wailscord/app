//go:build linux && !android

package main

import "github.com/godbus/dbus/v5"

func canShareInstance() bool {
	_, err := dbus.SessionBus()
	return err == nil
}
