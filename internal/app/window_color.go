package app

import (
	"fmt"
	"strconv"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/Wailscord/app/internal/storage"
)

type windowColor struct {
	Background string `json:"background"`
}

func parseWindowColor(hex string) (application.RGBA, error) {
	if len(hex) != 7 || hex[0] != '#' {
		return application.RGBA{}, fmt.Errorf("invalid window color %q", hex)
	}
	rgb, err := strconv.ParseUint(hex[1:], 16, 24)
	if err != nil {
		return application.RGBA{}, fmt.Errorf("invalid window color %q", hex)
	}
	return application.NewRGB(uint8(rgb>>16), uint8(rgb>>8), uint8(rgb)), nil
}

func SavedWindowColor(file *storage.File) application.RGBA {
	var saved windowColor
	if err := file.Load(&saved); err == nil {
		if color, err := parseWindowColor(saved.Background); err == nil {
			return color
		}
	}
	return application.NewRGB(44, 45, 50)
}

func (s *AppService) SetWindowColor(hex string) error {
	color, err := parseWindowColor(hex)
	if err != nil {
		return err
	}
	if a := s.c.app.Load(); a != nil {
		if window, ok := a.Window.GetByName(MainWindow); ok {
			window.SetBackgroundColour(color)
		}
	}
	if s.c.opts.WindowColor == nil || SavedWindowColor(s.c.opts.WindowColor) == color {
		return nil
	}
	return s.c.opts.WindowColor.Save(windowColor{Background: hex})
}
