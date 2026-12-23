package main

import (
	"log/slog"
	"os"
	"sync/atomic"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"github.com/Wailscord/app/internal/app"
	"github.com/Wailscord/app/internal/storage"
)

type windowState struct {
	Bounds    application.Rect `json:"bounds"`
	Maximized bool             `json:"maximized"`
	Minimized bool             `json:"minimized"`
}

func loadWindowState(file *storage.File, screens []*application.Screen) windowState {
	var state windowState
	if err := file.Load(&state); err != nil {
		slog.Warn("load window state", "err", err)
		return windowState{}
	}
	b := state.Bounds
	if b.IsEmpty() {
		return windowState{}
	}
	b.Width = max(windowMinWidth, b.Width)
	b.Height = max(windowMinHeight, b.Height)
	var width, height int
	visible := false
	for _, screen := range screens {
		width += screen.Bounds.Width
		height += screen.Bounds.Height
		area := screen.WorkArea
		area.X += 32
		area.Y += 32
		area.Width -= 64
		area.Height -= 64
		if !b.Intersect(area).IsEmpty() {
			visible = true
		}
	}
	if !visible || b.Width > width || b.Height > height {
		return windowState{}
	}
	state.Bounds = b
	return state
}

type windowLaunch struct {
	requested atomic.Bool
	ready     atomic.Bool
}

func bindTray(a *application.App, w *application.WebviewWindow, core *app.Core) {
	w.RegisterHook(events.Common.WindowClosing, func(e *application.WindowEvent) {
		if a.Context().Err() == nil && core.ClosesToTray() {
			e.Cancel()
			w.Hide()
		}
	})
}

func bindMacWindow(a *application.App, w *application.WebviewWindow, file *storage.File, launch *windowLaunch, core *app.Core) {
	w.RegisterHook(events.Common.WindowClosing, func(e *application.WindowEvent) {
		if a.Context().Err() != nil {
			return
		}
		e.Cancel()
		application.InvokeAsync(func() {
			if w.IsFullscreen() {
				w.UnFullscreen()
			} else {
				a.Hide()
			}
		})
	})

	var state windowState
	var pendingZoom bool
	zoom := func() {
		if pendingZoom {
			pendingZoom = false
			if !w.IsMaximised() {
				w.Zoom()
			}
		}
	}
	w.RegisterHook(events.Mac.WebViewDidFinishNavigation, func(*application.WindowEvent) {
		application.InvokeSync(func() {
			if launch.ready.Load() || a.Context().Err() != nil {
				return
			}
			state = loadWindowState(file, a.Screen.GetAll())
			if b := state.Bounds; !b.IsEmpty() {
				w.SetSize(b.Width, b.Height)
				w.SetPosition(b.X, b.Y)
			}
			state.Bounds = w.Bounds()
			pendingZoom = state.Maximized
			launch.ready.Store(true)
			if core.StartsHidden(os.Args[1:]) && !launch.requested.Load() {
				w.OnWindowEvent(events.Mac.WindowDidBecomeKey, func(*application.WindowEvent) { application.InvokeAsync(zoom) })
				return
			}
			w.Show()
			if state.Minimized && !launch.requested.Load() {
				w.Minimise()
			} else {
				zoom()
			}
		})
	})
	w.OnWindowEvent(events.Mac.WindowDidDeminiaturize, func(*application.WindowEvent) {
		application.InvokeAsync(zoom)
	})
	remember := func() {
		if !launch.ready.Load() || w.IsFullscreen() {
			return
		}
		state.Minimized = w.IsMinimised()
		state.Maximized = pendingZoom || w.IsMaximised()
		if !state.Minimized && !state.Maximized {
			state.Bounds = w.Bounds()
		}
	}
	for _, event := range []events.WindowEventType{events.Mac.WindowDidMove, events.Mac.WindowDidResize} {
		w.RegisterHook(event, func(*application.WindowEvent) { application.InvokeAsync(remember) })
	}
	a.OnShutdown(func() {
		if launch.ready.Load() {
			remember()
			if err := file.Save(state); err != nil {
				slog.Warn("save window state", "err", err)
			}
		}
	})
}
