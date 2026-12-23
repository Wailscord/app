package app

import (
	"github.com/Wailscord/app/internal/games"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *AppService) GameCandidates(account snowflake.ID) ([]games.Candidate, error) {
	library, err := s.c.sess.GameLibrary(account)
	if err != nil {
		return nil, err
	}
	return library.Candidates()
}

func (s *AppService) RegisteredGames(account snowflake.ID, edit *games.Edit) (games.Snapshot, error) {
	library, err := s.c.sess.GameLibrary(account)
	if err != nil {
		return games.Snapshot{}, err
	}
	return library.Registered(edit)
}

func (s *AppService) RecognizedGames(account snowflake.ID) ([]games.Recognized, error) {
	library, err := s.c.sess.GameLibrary(account)
	if err != nil {
		return nil, err
	}
	return library.Recognized()
}
