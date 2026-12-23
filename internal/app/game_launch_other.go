//go:build (!linux || android) && (!darwin || ios || !cgo)

package app

import (
	"context"
	"errors"

	"github.com/Wailscord/app/sdk/snowflake"
)

func registeredGameLaunchTarget(snowflake.ID) (string, error) {
	return "", errors.New("native game launch resolution requires macOS with AppKit")
}

func withGameDocument(context.Context, *paymentSDKDocument, func() bool, func() error) error {
	return errors.New("native game document authority requires macOS with AppKit")
}

func dispatchGameURL(string) error {
	return errors.New("native game URL dispatch requires macOS with AppKit")
}
