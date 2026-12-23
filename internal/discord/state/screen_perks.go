package state

import (
	"encoding/json"
	"strconv"

	types "github.com/Wailscord/app/sdk/discord"
)

type ScreenPerks uint8

const (
	Screen60FPS ScreenPerks = 1 << iota
	ScreenHD
	ScreenSource

	AllScreenPerks = Screen60FPS | ScreenHD | ScreenSource
)

func (p ScreenPerks) Allows(resolution, fps int) bool {
	if fps == 5 {
		return resolution == 0
	}
	if fps != 15 && fps != 30 && fps != 60 {
		return false
	}
	switch resolution {
	case 0:
		return p&ScreenSource != 0
	case 720:
		return fps != 60 || p&Screen60FPS != 0
	case 1080, 1440:
		return p&ScreenHD != 0
	}
	return false
}

func accountScreenPerks(user *types.User) ScreenPerks {
	var grants ScreenPerks
	switch user.PremiumType {
	case 1:
		grants = Screen60FPS | ScreenHD
	case 2:
		grants = Screen60FPS | ScreenHD | ScreenSource
	default:
		return 0
	}
	mask, present := activePerks(user)
	if !present {
		return grants
	}
	if mask&(1<<9) == 0 {
		grants &^= Screen60FPS | ScreenHD
	}
	if mask&(1<<10) == 0 {
		grants &^= ScreenSource
	}
	return grants
}

func activePerks(user *types.User) (mask uint64, present bool) {
	var raw struct {
		Perks *struct {
			Mask [1]json.Number `json:"active_perks_bitmask"`
		} `json:"perks"`
	}
	if err := json.Unmarshal(user.Raw, &raw); err != nil {
		return 0, true
	}
	if raw.Perks == nil {
		return 0, false
	}
	mask, err := strconv.ParseUint(string(raw.Perks.Mask[0]), 10, 64)
	if err != nil {
		return 0, true
	}
	return mask, true
}
