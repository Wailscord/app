//go:build android || (!windows && !linux && (!darwin || ios || !cgo || server))

package app

import "github.com/wailsapp/wails/v3/pkg/application"

func (s *AppService) showAppIcon(*application.App, []byte) error { return nil }
