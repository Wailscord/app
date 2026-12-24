package main

import (
	"io"
	"os"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"github.com/Wailscord/app/internal/androidhost"
	"github.com/Wailscord/app/internal/app"
)

func prepareHost() error {
	device, err := androidhost.ReadDevice()
	if err != nil {
		return err
	}
	return os.Setenv("TMPDIR", device.Cache)
}

func serveHost(core *app.Core, wapp *application.App) {
	core.ListenAndroid()
	page := core.Middleware()(application.AssetFileServerFS(assets))
	wapp.Event.OnApplicationEvent(events.Common.ApplicationStarted, func(*application.ApplicationEvent) { androidhost.Serve(page) })
}

func logOutput() io.Writer { return androidhost.LogWriter{} }
