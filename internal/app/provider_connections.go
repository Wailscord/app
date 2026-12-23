package app

import (
	"context"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *AppService) StartProviderConnection(ctx context.Context, account snowflake.ID, sessionID, authHash, provider, handle, documentID string) error {
	window, err := s.paymentMainWindow(ctx)
	if err != nil {
		return err
	}
	document, generation, active := s.paymentSDK.authorizeDocument(window, documentID)
	if !active {
		return context.Canceled
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	return s.c.sess.OpenProviderConnection(ctx, account, sessionID, authHash, provider, handle, func(destination string) error {
		a := s.c.app.Load()
		current, version, ok := s.paymentSDK.authorizeDocument(window, documentID)
		if !ok || current != document || version != generation || a == nil || a.Context().Err() != nil || ctx.Err() != nil {
			return context.Canceled
		}
		return openURL(a, destination)
	})
}
