//go:build linux && !android

package desktopidle

import (
	"slices"
	"testing"

	"github.com/godbus/dbus/v5"
)

func TestForwardReportsEachChangeOnce(t *testing.T) {
	const properties = "org.freedesktop.DBus.Properties.PropertiesChanged"
	changed := func(hints map[string]dbus.Variant) *dbus.Signal {
		return &dbus.Signal{Name: properties, Body: []any{loginSession, hints, []string{}}}
	}
	sleep := func(on bool) *dbus.Signal {
		return &dbus.Signal{Name: loginManager + ".PrepareForSleep", Body: []any{on}}
	}
	signals := make(chan *dbus.Signal, 8)
	for _, signal := range []*dbus.Signal{
		changed(map[string]dbus.Variant{"IdleHint": dbus.MakeVariant(true)}),
		changed(map[string]dbus.Variant{"LockedHint": dbus.MakeVariant(true)}),
		changed(map[string]dbus.Variant{"LockedHint": dbus.MakeVariant(true)}),
		sleep(true),
		sleep(false),
		changed(map[string]dbus.Variant{"LockedHint": dbus.MakeVariant(false)}),
	} {
		signals <- signal
	}
	close(signals)
	var got [][2]bool
	forward(signals, func(locked, suspended bool) { got = append(got, [2]bool{locked, suspended}) })
	if want := [][2]bool{{true, false}, {true, true}, {true, false}, {false, false}}; !slices.Equal(got, want) {
		t.Fatalf("notifications = %v; want %v", got, want)
	}
}
