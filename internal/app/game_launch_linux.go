//go:build linux && !android

package app

import (
	"context"
	"errors"
	"net/url"
	"os"
	"path/filepath"

	"github.com/Wailscord/app/internal/xdg"
	"github.com/Wailscord/app/sdk/snowflake"
)

func registeredGameLaunchTarget(id snowflake.ID) (string, error) {
	config, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return resolveRegisteredGame(id, filepath.Join(config, "discord", "games"), func(target string) bool {
		u, err := url.Parse(target)
		return err == nil && u.Scheme != "file" && xdg.SchemeHandler(u.Scheme) != ""
	})
}

func withGameDocument(ctx context.Context, document *paymentSDKDocument, current func() bool, action func() error) error {
	if err := paymentSDKDocumentValid(ctx, document); err != nil {
		return err
	}
	if !current() {
		return errors.New("game command session or document changed")
	}
	return action()
}

func dispatchGameURL(target string) error { return xdg.Open(target) }
