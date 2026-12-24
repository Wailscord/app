//go:build !android

package main

import (
	"io"
	"os"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/Wailscord/app/internal/app"
)

func prepareHost() error { return nil }

func serveHost(*app.Core, *application.App) {}

func logOutput() io.Writer { return os.Stderr }
