package discord

import "strconv"

// SharedTheme carries the palette in a message. Colors omit the leading #.
type SharedTheme struct {
	Colors        []string `json:"colors"`
	GradientAngle int      `json:"gradient_angle"`
	BaseMix       int      `json:"base_mix"`
	BaseTheme     int      `json:"base_theme"`
}

// Valid reports whether the theme has 1 to 5 colors of 6 hex digits and all numbers are in Discord's range.
func (theme SharedTheme) Valid() bool {
	if len(theme.Colors) < 1 || len(theme.Colors) > 5 || theme.GradientAngle < 0 || theme.GradientAngle > 360 ||
		theme.BaseMix < 0 || theme.BaseMix > 100 || theme.BaseTheme < 0 || theme.BaseTheme > 4 {
		return false
	}
	for _, color := range theme.Colors {
		if len(color) != 6 {
			return false
		}
		if _, err := strconv.ParseUint(color, 16, 24); err != nil {
			return false
		}
	}
	return true
}
