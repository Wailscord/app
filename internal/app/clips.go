package app

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"

	"github.com/Wailscord/app/internal/clips"
	"github.com/Wailscord/app/sdk/snowflake"
	"github.com/wailsapp/wails/v3/pkg/application"
)

func (s *DiscordService) SetClipCapture(ctx context.Context, account snowflake.ID, sessionID, callID string, share uint32, enabled bool) error {
	return s.c.sess.SetClipCapture(ctx, account, sessionID, callID, share, enabled)
}

func (s *DiscordService) SaveLocalClip(ctx context.Context, account snowflake.ID, sessionID, callID string, share uint32, input clips.LocalClipInput) (clips.LocalClip, error) {
	return s.c.sess.SaveLocalClip(ctx, account, sessionID, callID, share, input)
}

func (s *DiscordService) LocalClips(ctx context.Context, account snowflake.ID, sessionID string) ([]clips.LocalClip, error) {
	return s.c.sess.LocalClips(ctx, account, sessionID)
}

func (s *DiscordService) ClipLocation(ctx context.Context, account snowflake.ID, sessionID string) (clips.Location, error) {
	return s.c.sess.ClipLocation(ctx, account, sessionID)
}

func (s *DiscordService) ChooseClipFolder(ctx context.Context, account snowflake.ID, sessionID string) (*clips.Location, error) {
	app := s.c.app.Load()
	if app == nil {
		return nil, errors.New("folder dialog unavailable")
	}
	if _, err := s.c.sess.ClipLocation(ctx, account, sessionID); err != nil {
		return nil, err
	}
	folder, err := app.Dialog.OpenFile().CanChooseFiles(false).CanChooseDirectories(true).CanCreateDirectories(true).
		ResolvesAliases(true).PromptForSingleSelection()
	if err != nil {
		return nil, errors.New("could not open folder dialog")
	}
	if folder == "" {
		return nil, nil
	}
	location, err := s.c.sess.MoveClips(ctx, account, sessionID, folder)
	if err != nil {
		return nil, err
	}
	return &location, nil
}

func (s *DiscordService) ResetClipFolder(ctx context.Context, account snowflake.ID, sessionID string) (clips.Location, error) {
	return s.c.sess.MoveClips(ctx, account, sessionID, "")
}

func (s *DiscordService) ReadLocalClip(ctx context.Context, account snowflake.ID, sessionID, id string, revision uint32) (string, error) {
	return s.c.sess.ReadLocalClip(ctx, account, sessionID, id, revision)
}

func (s *DiscordService) ReadClipSource(ctx context.Context, account snowflake.ID, sessionID, id string, revision uint32) (clips.ClipSource, error) {
	return s.c.sess.ReadClipSource(ctx, account, sessionID, id, revision)
}

func (s *DiscordService) EditLocalClip(ctx context.Context, account snowflake.ID, sessionID, id string, change clips.LocalClipEdit) (clips.LocalClip, error) {
	return s.c.sess.EditLocalClip(ctx, account, sessionID, id, change)
}

func (s *DiscordService) DeleteLocalClip(ctx context.Context, account snowflake.ID, sessionID, id string, revision uint32) error {
	return s.c.sess.DeleteLocalClip(ctx, account, sessionID, id, revision)
}

func saveClip(ctx context.Context, app *application.App, name, title string, data []byte, check func() error) (bool, error) {
	dst, err := saveDialog(app, name, title)
	if err != nil {
		return false, errors.New("could not open save dialog")
	}
	if dst == "" {
		return false, nil
	}
	if err := writeDownload(ctx, dst, int64(len(data)), io.NopCloser(bytes.NewReader(data)), check); err != nil {
		return false, errors.New("could not export clip")
	}
	return true, nil
}

func (s *DiscordService) ExportLocalClip(ctx context.Context, account snowflake.ID, sessionID, id string, revision uint32) (bool, error) {
	app := s.c.app.Load()
	if app == nil {
		return false, errors.New("save dialog unavailable")
	}
	return s.c.sess.WithLocalClip(ctx, account, sessionID, id, revision, func(data []byte, check func() error) (bool, error) {
		return saveClip(ctx, app, "clip-"+id+".mp4", "Save clip", data, check)
	})
}

func (s *DiscordService) SaveClipAudio(ctx context.Context, account snowflake.ID, sessionID, id string, revision uint32, audio []byte) (bool, error) {
	if len(audio) > 64<<20 || !bytes.HasPrefix(audio, []byte("OggS")) {
		return false, errors.New("invalid clip audio")
	}
	app := s.c.app.Load()
	if app == nil {
		return false, errors.New("save dialog unavailable")
	}
	return s.c.sess.WithLocalClip(ctx, account, sessionID, id, revision, func(_ []byte, check func() error) (bool, error) {
		return saveClip(ctx, app, "clip-"+id+".ogg", "Save clip audio", audio, check)
	})
}

func (s *DiscordService) CopyLocalClip(ctx context.Context, account snowflake.ID, sessionID, id string, revision uint32) error {
	_, err := s.c.sess.WithLocalClip(ctx, account, sessionID, id, revision, func(data []byte, check func() error) (bool, error) {
		dir := filepath.Join(os.TempDir(), "wailscord-clipboard")
		if err := os.RemoveAll(dir); err != nil {
			return false, errors.New("could not copy clip")
		}
		if err := os.Mkdir(dir, 0o700); err != nil {
			return false, errors.New("could not copy clip")
		}
		path := filepath.Join(dir, "clip-"+id+".mp4")
		if err := os.WriteFile(path, data, 0o600); err != nil {
			return false, errors.New("could not copy clip")
		}
		if err := check(); err != nil {
			return false, err
		}
		if !copyFileToClipboard(path) {
			return false, errors.New("could not copy clip")
		}
		return true, nil
	})
	return err
}

func (s *DiscordService) UploadBoardClip(ctx context.Context, account snowflake.ID, sessionID, id string, revision uint32) (string, error) {
	return s.c.sess.UploadBoardClip(ctx, account, sessionID, id, revision)
}
