package app

import (
	"context"

	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *DiscordService) StartProductFile(ctx context.Context, account snowflake.ID, sessionID string, guild snowflake.ID, name, mime string, size int64) (string, error) {
	actor := session.CreatorScope{Account: account, Session: sessionID, Guild: guild}
	return s.c.sess.StartProductFile(ctx, actor, name, mime, size)
}

func (s *DiscordService) WriteProductFile(ctx context.Context, id string, offset int64, data string) (string, error) {
	return s.c.sess.WriteProductFile(ctx, id, offset, data)
}

func (s *DiscordService) CancelProductFile(id string) {
	s.c.sess.CancelProductFile(id)
}
