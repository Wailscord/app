package main

import (
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"github.com/Wailscord/app/internal/app"
	"github.com/Wailscord/app/internal/apprelease"
	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/catalog"
	"github.com/Wailscord/app/internal/discord/identity"
	"github.com/Wailscord/app/internal/extension"
	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/internal/updates"
	"github.com/Wailscord/app/internal/version"
)

const (
	windowWidth     = 1280
	windowHeight    = 720
	windowMinWidth  = 940
	windowMinHeight = 500
)

const appID = "io.github.wailscord"

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(logOutput(), "wailscord:", err)
		os.Exit(1)
	}
}

func run() error {
	if err := prepareHost(); err != nil {
		return err
	}
	dataDir, err := storage.DataDir()
	if err != nil {
		return err
	}
	logger := slog.New(slog.NewTextHandler(logOutput(), &slog.HandlerOptions{Level: logLevel()}))
	slog.SetDefault(logger)

	b := &bus.Bus{}
	sess, err := session.New(session.Options{DataDir: dataDir, Bus: b, Logger: logger})
	if err != nil {
		return err
	}
	checking := updates.Options{InstallID: installID(dataDir, logger), Logger: logger}
	switch host := sess.Identity().Host(); {
	case sess.Identity().Mobile():
		if checking.VersionCode, err = identity.Pinned.VersionCode(); err != nil {
			return err
		}
		checking.Platform, checking.SkipInstalled = "android", true
	case runtime.GOOS != "darwin":
		checking.Platform, checking.Arch, checking.PlatformVersion, checking.SkipInstalled = "osx", host.Arch, host.OSVersion, true
	}
	checker := updates.New(sess.HTTP(), pinnedTarget(), checking)

	var core *app.Core
	extDir := filepath.Join(dataDir, "extensions")
	reg, err := extension.NewRegistry(extension.Options{
		Bus:        b,
		Dir:        extDir,
		DataDir:    filepath.Join(dataDir, "extension-data"),
		CacheDir:   filepath.Join(dataDir, "extension-cache"),
		AppVersion: version.Version,
		Config:     storage.NewFile(filepath.Join(dataDir, "extensions.json")),
		Logger:     logger,
		Discord:    sess.ExtensionAccess(),
		Emit:       func(ext, event string, payload any) { core.EmitExtension(ext, event, payload) },
		Activity:   sess.SetExtensionActivity,
	})
	if err != nil {
		return err
	}
	for _, err := range reg.Load() {
		logger.Warn("extension skipped", "err", err)
	}

	windowColor := storage.NewFile(filepath.Join(dataDir, "window-color.json"))
	core = app.NewCore(app.Options{
		Bus:           b,
		Session:       sess,
		Updates:       checker,
		Extensions:    reg,
		Catalog:       catalog.New(storage.NewFile(filepath.Join(dataDir, "catalog.json"))),
		MediaCache:    filepath.Join(dataDir, "media-cache"),
		ExtensionsDir: extDir,
		Preferences:   storage.NewFile(filepath.Join(dataDir, "preferences.json")),
		WindowColor:   windowColor,
		SaveFolder:    storage.NewFile(filepath.Join(dataDir, "save-folder.json")),
		IgnoredUpdate: storage.NewFile(filepath.Join(dataDir, "ignored-update.json")),
		Releases:      apprelease.New(version.Version),
		Logger:        logger,
	})

	wapp := desktopApp(core, dataDir, app.SavedWindowColor(windowColor))
	serveHost(core, wapp)
	return core.Run(wapp)
}

func desktopApp(core *app.Core, dataDir string, background application.RGBA) *application.App {
	var launch windowLaunch
	activate := func() {
		launch.requested.Store(true)
		if launch.ready.Load() {
			core.ShowMainWindow()
		}
	}
	instance := &application.SingleInstanceOptions{
		UniqueID: appID,
		OnSecondInstanceLaunch: func(data application.SecondInstanceData) {
			core.QueueDesktopLink(data.Args...)
			activate()
		},
	}
	if !canShareInstance() {
		instance = nil
	}
	wapp := application.New(application.Options{
		Name:        "Wailscord",
		Description: "Discord client with extensions",
		Services:    core.Services(),
		Assets: application.AssetOptions{
			Handler:    application.AssetFileServerFS(assets),
			Middleware: core.Middleware(),
		},
		SingleInstance: instance,
		Linux:          application.LinuxOptions{ApplicationID: appID},
	})
	if core.QueueDesktopLink(os.Args[1:]...) {
		activate()
	}
	wapp.Event.OnApplicationEvent(events.Common.ApplicationLaunchedWithUrl, func(e *application.ApplicationEvent) {
		if core.QueueDesktopLink(e.Context().URL()) {
			activate()
		}
	})
	if runtime.GOOS == "darwin" {
		wapp.Menu.SetApplicationMenu(core.ApplicationMenu(wapp, os.Getenv("WAILSCORD_DEVTOOLS") != ""))
	}

	window := wapp.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:      app.MainWindow,
		Title:     "Wailscord",
		Hidden:    runtime.GOOS == "darwin" || core.StartsHidden(os.Args[1:]),
		Width:     windowWidth,
		Height:    windowHeight,
		MinWidth:  windowMinWidth,
		MinHeight: windowMinHeight,
		Mac: application.MacWindow{
			TitleBar: application.MacTitleBarHidden,
		},
		Frameless:        runtime.GOOS == "windows" || runtime.GOOS == "linux",
		BackgroundColour: background,
		URL:              "/",
	})
	if runtime.GOOS == "darwin" {
		bindMacWindow(wapp, window, storage.NewFile(filepath.Join(dataDir, "window.json")), &launch, core)
	} else {
		launch.ready.Store(true)
		bindTray(wapp, window, core)
	}
	return wapp
}

func pinnedTarget() updates.Target {
	p := identity.Pinned
	if runtime.GOOS == "android" {
		return updates.Target{HostVersion: p.HostVersion}
	}
	t := updates.Target{HostVersion: p.HostVersion}
	if runtime.GOOS != "darwin" || runtime.GOARCH == "arm64" {
		t.HostSHA256 = updates.PinnedHostSHA256
		t.Runtime = updates.RuntimeVersions{Electron: p.ElectronVersion, Chromium: p.ChromeVersion}
		t.Modules = updates.PinnedModules()
		t.Archives = updates.PinnedArchives()
	}
	if p.NativeBuildNumber != nil {
		t.NativeBuildNumber = *p.NativeBuildNumber
	}
	return t
}

func logLevel() slog.Level {
	if os.Getenv("WAILSCORD_DEBUG") != "" {
		return slog.LevelDebug
	}
	return slog.LevelInfo
}
