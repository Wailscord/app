package app

import (
	"bytes"
	"fmt"
	"image/png"
)

const appIconSize = 512

func (s *AppService) SetAppIcon(icon []byte) error {
	a := s.c.app.Load()
	if a == nil {
		return nil
	}
	if len(icon) != 0 {
		config, err := png.DecodeConfig(bytes.NewReader(icon))
		if err != nil {
			return fmt.Errorf("read app icon: %w", err)
		}
		if config.Width != appIconSize || config.Height != appIconSize {
			return fmt.Errorf("app icon is %dx%d", config.Width, config.Height)
		}
	}
	return s.showAppIcon(a, icon)
}
