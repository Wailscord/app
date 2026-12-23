//go:build !android

package main

import (
	"io"
	"os"

	"github.com/Wailscord/app/internal/app"
)

func prepareHost() error { return nil }

func serveHost(*app.Core) {}

func logOutput() io.Writer { return os.Stderr }
