package app

import (
	"context"

	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *AppService) HasDMAffinity(ctx context.Context, account snowflake.ID, sessionID, document string, recipient snowflake.ID) (bool, error) {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return false, err
	}
	defer command.cancel()
	ok := s.c.sess.HasDMAffinity(account, sessionID, recipient)
	if err := command.valid(); err != nil {
		return false, err
	}
	return ok, nil
}

func (s *AppService) FriendsWidgetOrder(ctx context.Context, account snowflake.ID, sessionID, document string) (*state.FriendsWidgetOrder, error) {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return nil, err
	}
	defer command.cancel()
	order := s.c.sess.FriendsWidgetOrder(account, sessionID)
	if err := command.valid(); err != nil {
		return nil, err
	}
	if order.Friends == nil {
		return nil, nil
	}
	return &order, nil
}

func (s *AppService) ActivityInventory(ctx context.Context, account snowflake.ID, sessionID, document string) ([]session.ActivityInventoryEntry, error) {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return nil, err
	}
	defer command.cancel()
	entries := s.c.sess.ActivityInventory(account, sessionID)
	if err := command.valid(); err != nil {
		return nil, err
	}
	return entries, nil
}

func (s *AppService) MemberActivity(ctx context.Context, account snowflake.ID, sessionID, document string) ([]session.MemberActivityEntry, error) {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return nil, err
	}
	defer command.cancel()
	entries := s.c.sess.MemberActivity(account, sessionID)
	if err := command.valid(); err != nil {
		return nil, err
	}
	return entries, nil
}

func (s *AppService) SetMemberActivityHidden(ctx context.Context, account snowflake.ID, sessionID, document string, hidden bool) error {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return err
	}
	defer command.cancel()
	return command.commit(s.c.sess.MemberActivityVisibility(account, sessionID, hidden))
}
