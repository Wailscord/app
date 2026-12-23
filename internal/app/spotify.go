package app

import (
	"context"
	"errors"
	"time"

	"github.com/Wailscord/app/internal/games"
	"github.com/Wailscord/app/internal/spotify"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *AppService) SpotifyState(account snowflake.ID) spotify.State {
	state := s.c.sess.SpotifyState(account)
	if state.Linked && !state.Available {
		state.Available, _ = games.Find(spotifyApp)
	}
	return state
}

func (s *AppService) SpotifyCommand(ctx context.Context, account snowflake.ID, sessionID string, user snowflake.ID, track string, listen bool, document string) (string, error) {
	command, err := s.gameCommandWithTimeout(ctx, account, sessionID, document, time.Minute)
	if err != nil {
		return "", err
	}
	defer command.cancel()
	run := s.c.sess.PlaySpotify
	if listen {
		run = s.c.sess.ListenAlong
	}
	err = run(command.ctx, user, track, s.spotifyOnMac(command), command.valid)
	switch {
	case errors.Is(err, spotify.ErrNotPremium):
		return "premium", nil
	case errors.Is(err, spotify.ErrNoDevice):
		return "device", nil
	case err != nil:
		s.c.log.Warn("spotify command", "err", err)
		return "", errors.New("could not control Spotify")
	}
	return "", nil
}

func (s *AppService) spotifyOnMac(command *gameCommand) spotify.App {
	installed, running := games.Find(spotifyApp)
	return spotify.App{Installed: installed, Running: running, Open: func() error {
		a := s.c.app.Load()
		if a == nil {
			return context.Canceled
		}
		if err := command.valid(); err != nil {
			return err
		}
		return openURL(a, "spotify:")
	}}
}

func (s *AppService) StopSpotify(ctx context.Context, account snowflake.ID, automatic bool) {
	s.c.sess.StopSpotify(ctx, account, automatic)
}
