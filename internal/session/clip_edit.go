package session

import (
	"context"

	"github.com/Wailscord/app/internal/clips"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *Session) ReadClipRevision(ctx context.Context, account snowflake.ID, sessionID, id string, revision uint32) (clips.LocalClip, []byte, error) {
	a, err := s.clipAccess(ctx, account, sessionID, false)
	if err != nil {
		return clips.LocalClip{}, nil, err
	}
	return a.read(ctx, id, revision)
}

func (s *Session) CheckClipRevision(ctx context.Context, account snowflake.ID, sessionID, id string, revision uint32) error {
	a, err := s.clipAccess(ctx, account, sessionID, false)
	if err != nil {
		return err
	}
	return a.checkRevision(ctx, id, revision)
}

func (a *clipAccess) checkRevision(ctx context.Context, id string, revision uint32) error {
	return a.gallery(ctx, func(store *clips.Store) error {
		if err := store.CheckRevision(id, revision); err != nil {
			return err
		}
		return a.check(ctx)
	})
}

func (s *Session) ReadClipSource(ctx context.Context, account snowflake.ID, sessionID, id string, revision uint32) (clips.ClipSource, error) {
	a, err := s.clipAccess(ctx, account, sessionID, false)
	if err != nil {
		return clips.ClipSource{}, err
	}
	var source clips.ClipSource
	if err := a.gallery(ctx, func(store *clips.Store) error {
		var readErr error
		source, readErr = store.ReadSource(id, revision)
		return readErr
	}); err != nil {
		return clips.ClipSource{}, err
	}
	if err := a.check(ctx); err != nil {
		return clips.ClipSource{}, err
	}
	return source, nil
}

func (s *Session) EditLocalClip(ctx context.Context, account snowflake.ID, sessionID, id string, change clips.LocalClipEdit) (clips.LocalClip, error) {
	a, err := s.clipAccess(ctx, account, sessionID, false)
	if err != nil {
		return clips.LocalClip{}, err
	}
	var clip clips.LocalClip
	if err := a.gallery(ctx, func(store *clips.Store) error {
		var editErr error
		clip, editErr = store.Edit(id, change, func() error { return a.check(ctx) })
		return editErr
	}); err != nil {
		return clips.LocalClip{}, err
	}
	if err := a.check(ctx); err != nil {
		return clips.LocalClip{}, err
	}
	return clip, nil
}
