package main

import (
	"io"
	"os"

	"github.com/wailsapp/wails/v3/pkg/application"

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

func serveHost(core *app.Core) {
	core.ListenAndroid()
	androidhost.Serve(core.Middleware()(application.AssetFileServerFS(assets)))
}

func logOutput() io.Writer { return androidhost.LogWriter{} }
