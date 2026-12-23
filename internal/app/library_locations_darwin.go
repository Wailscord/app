//go:build darwin && !ios

package app

import (
	"context"
	"errors"
	"time"

	"github.com/Wailscord/app/internal/games"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *AppService) LibraryLocations(ctx context.Context, account snowflake.ID, sessionID, document string, edit *games.LocationEdit) (games.InstallLocations, error) {
	command, err := s.gameCommandWithTimeout(ctx, account, sessionID, document, 5*time.Minute)
	if err != nil {
		return games.InstallLocations{}, err
	}
	defer command.cancel()
	library, err := s.c.sess.GameLibrary(account)
	if err != nil {
		return games.InstallLocations{}, errors.New("game library unavailable")
	}
	return library.Locations(edit, func() (string, error) {
		return s.c.app.Load().Dialog.OpenFile().AttachToWindow(command.document.window).
			CanChooseFiles(false).CanChooseDirectories(true).CanCreateDirectories(false).
			ResolvesAliases(true).PromptForSingleSelection()
	}, command.valid)
}
