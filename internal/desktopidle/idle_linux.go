//go:build linux && !android

package desktopidle

import (
	"os"
	"sync"
	"time"

	"github.com/godbus/dbus/v5"
	"github.com/jezek/xgb"
	"github.com/jezek/xgb/screensaver"
	"github.com/jezek/xgb/xproto"
)

const (
	loginService = "org.freedesktop.login1"
	loginManager = "org.freedesktop.login1.Manager"
	loginSession = "org.freedesktop.login1.Session"
)

func SinceInput() time.Duration {
	if idle, ok := mutterIdle(); ok {
		return idle
	}
	if os.Getenv("WAYLAND_DISPLAY") == "" {
		if idle, ok := x11Idle(); ok {
			return idle
		}
	}
	return hintedIdle(time.Now())
}

func mutterIdle() (time.Duration, bool) {
	bus, err := dbus.SessionBus()
	if err != nil {
		return 0, false
	}
	var ms uint64
	err = bus.Object("org.gnome.Mutter.IdleMonitor", "/org/gnome/Mutter/IdleMonitor/Core").
		Call("org.gnome.Mutter.IdleMonitor.GetIdletime", dbus.FlagNoAutoStart).Store(&ms)
	return time.Duration(ms) * time.Millisecond, err == nil
}

func x11Idle() (time.Duration, bool) {
	if os.Getenv("DISPLAY") == "" {
		return 0, false
	}
	x, err := xgb.NewConn()
	if err != nil {
		return 0, false
	}
	defer x.Close()
	if screensaver.Init(x) != nil {
		return 0, false
	}
	info, err := screensaver.QueryInfo(x, xproto.Drawable(xproto.Setup(x).DefaultScreen(x).Root)).Reply()
	if err != nil {
		return 0, false
	}
	return time.Duration(info.MsSinceUserInput) * time.Millisecond, true
}

func hintedIdle(now time.Time) time.Duration {
	bus, err := dbus.SystemBus()
	if err != nil {
		return -1
	}
	session, err := graphicalSession(bus)
	if err != nil {
		return -1
	}
	var idle bool
	var since uint64
	if session.StoreProperty(loginSession+".IdleHint", &idle) != nil || !idle ||
		session.StoreProperty(loginSession+".IdleSinceHint", &since) != nil {
		return -1
	}
	return max(0, now.Sub(time.UnixMicro(int64(since))))
}

func graphicalSession(bus *dbus.Conn) (dbus.BusObject, error) {
	var path dbus.ObjectPath
	err := bus.Object(loginService, "/org/freedesktop/login1").Call(loginManager+".GetUser", 0, uint32(os.Getuid())).Store(&path)
	if err != nil {
		return nil, err
	}
	var display struct {
		ID   string
		Path dbus.ObjectPath
	}
	if err := bus.Object(loginService, path).StoreProperty("org.freedesktop.login1.User.Display", &display); err != nil {
		return nil, err
	}
	return bus.Object(loginService, display.Path), nil
}

func Observe(notify func(locked, suspended bool)) func() {
	bus, err := dbus.ConnectSystemBus()
	if err != nil {
		return func() {}
	}
	signals := make(chan *dbus.Signal, 16)
	bus.Signal(signals)
	err = bus.AddMatchSignal(dbus.WithMatchInterface(loginManager), dbus.WithMatchMember("PrepareForSleep"))
	if session, sessionErr := graphicalSession(bus); err == nil && sessionErr == nil {
		err = bus.AddMatchSignal(dbus.WithMatchObjectPath(session.Path()),
			dbus.WithMatchInterface("org.freedesktop.DBus.Properties"), dbus.WithMatchMember("PropertiesChanged"))
	}
	if err != nil {
		_ = bus.Close()
		return func() {}
	}
	var done sync.WaitGroup
	done.Go(func() { forward(signals, notify) })
	return sync.OnceFunc(func() {
		_ = bus.Close()
		done.Wait()
	})
}

func forward(signals <-chan *dbus.Signal, notify func(locked, suspended bool)) {
	var locked, suspended bool
	for signal := range signals {
		wasLocked, wasSuspended := locked, suspended
		switch signal.Name {
		case loginManager + ".PrepareForSleep":
			_ = dbus.Store(signal.Body, &suspended)
		case "org.freedesktop.DBus.Properties.PropertiesChanged":
			var name string
			var changed map[string]dbus.Variant
			var invalidated []string
			if dbus.Store(signal.Body, &name, &changed, &invalidated) == nil && name == loginSession {
				if hint, ok := changed["LockedHint"]; ok {
					_ = hint.Store(&locked)
				}
			}
		}
		if locked != wasLocked || suspended != wasSuspended {
			notify(locked, suspended)
		}
	}
}
