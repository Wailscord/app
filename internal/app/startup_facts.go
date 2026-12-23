package app

import (
	"context"

	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *AppService) StartupFacts(ctx context.Context, account snowflake.ID, sessionID, document string) (session.StartupFacts, error) {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return session.StartupFacts{}, err
	}
	defer command.cancel()
	facts := s.c.sess.StartupFacts(account, sessionID)
	if err := command.valid(); err != nil {
		return session.StartupFacts{}, err
	}
	return facts, nil
}

func (s *AppService) StatusIncident(ctx context.Context) (*session.StatusIncident, error) {
	return s.c.sess.StatusIncident(ctx)
}
