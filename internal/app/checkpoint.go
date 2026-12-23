package app

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image/png"
	"time"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

var errCheckpoint = errors.New("Checkpoint is unavailable")

func (s *AppService) ReadCheckpoint(ctx context.Context, account snowflake.ID, sessionID, document string) (json.RawMessage, error) {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return nil, err
	}
	defer command.cancel()
	raw, err := command.rest.Checkpoint(command.ctx)
	if err != nil || command.valid() != nil {
		return nil, errCheckpoint
	}
	return raw, nil
}

func (s *AppService) CompleteCheckpoint(ctx context.Context, account snowflake.ID, sessionID string, character rest.CheckpointCharacter, document string) error {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return err
	}
	defer command.cancel()
	if command.rest.CompleteCheckpoint(command.ctx, character) != nil {
		return errCheckpoint
	}
	return command.valid()
}

type CheckpointMessage struct {
	Account  snowflake.ID             `json:"account_id"`
	Session  string                   `json:"session_id"`
	Audience state.GameInviteAudience `json:"checkpoint_audience"`
	Card     *uint8                   `json:"checkpoint_card_type"`
	Content  string                   `json:"content"`
	Nonce    string                   `json:"nonce"`
	Flags    int                      `json:"flags"`
}

func (s *AppService) SendCheckpoint(ctx context.Context, channel snowflake.ID, in CheckpointMessage, document string) (APIResponse, error) {
	command, err := s.gameCommandWithTimeout(ctx, in.Account, in.Session, document, time.Minute)
	if err != nil {
		return APIResponse{}, err
	}
	defer command.cancel()
	if in.Card == nil && in.Audience.Type != types.ChannelDM {
		return APIResponse{}, errCheckpoint
	}
	store := s.c.sess.State()
	opened, err := command.shareDM(store, channel, in.Audience)
	if err != nil || command.valid() != nil || !store.CanShareCheckpoint(in.Account, in.Session, channel, in.Audience, opened) {
		return APIResponse{}, errCheckpoint
	}
	raw, err := command.rest.SendCheckpoint(command.ctx, channel, in.Content, in.Nonce, in.Flags, in.Card)
	if command.valid() != nil {
		return APIResponse{}, context.Canceled
	}
	if err != nil {
		return gameInviteResponse(nil, err)
	}
	return response(raw, nil)
}

func (s *AppService) SaveCheckpointImage(ctx context.Context, account snowflake.ID, sessionID string, data []byte, document string) (bool, error) {
	command, err := s.gameCommandWithTimeout(ctx, account, sessionID, document, 5*time.Minute)
	if err != nil {
		return false, err
	}
	defer command.cancel()
	app := s.c.app.Load()
	if app == nil {
		return false, errNoApp
	}
	return saveCheckpointImage(command.ctx, data, command.valid, func() (string, error) {
		return saveDialog(app, "checkpoint.png", "Save image")
	})
}

func saveCheckpointImage(ctx context.Context, data []byte, valid func() error, prompt func() (string, error)) (bool, error) {
	if len(data) > 12<<20 {
		return false, errCheckpoint
	}
	config, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width != 1024 || config.Height > 2560 {
		return false, errCheckpoint
	}
	return saveFile(ctx, data, ".png", valid, prompt)
}
