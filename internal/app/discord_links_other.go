//go:build !android && !windows && !linux && (!darwin || ios || !cgo || server)

package app

import "errors"

func claimDiscordLinks(claim bool) error {
	if claim {
		// myoo-ignore: go-error-string-format
		return errors.New("Wailscord can't open Discord links on this system.")
	}
	return nil
}
