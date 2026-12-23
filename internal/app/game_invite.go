package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *AppService) SendGameInvite(ctx context.Context, account snowflake.ID, sessionID string, req state.GameInviteRequest, document string) (APIResponse, error) {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return APIResponse{}, err
	}
	defer command.cancel()
	err = s.c.sess.SendGameInvite(command.ctx, account, sessionID, req, command.valid)
	return gameInviteResponse(nil, err)
}

func (s *AppService) SendWatchInvite(ctx context.Context, account snowflake.ID, sessionID string, req state.WatchInviteRequest, document string) (APIResponse, error) {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return APIResponse{}, err
	}
	defer command.cancel()
	stop := context.AfterFunc(command.document.lifetime, command.cancel)
	defer stop()
	err = s.c.sess.SendWatchInvite(command.ctx, account, sessionID, req, command.valid)
	return gameInviteResponse(nil, err)
}

func (s *AppService) SendSpotifyInvite(ctx context.Context, account snowflake.ID, sessionID string, req state.SpotifyInviteRequest, document string) (APIResponse, error) {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return APIResponse{}, err
	}
	defer command.cancel()
	err = s.c.sess.SendSpotifyInvite(command.ctx, account, sessionID, req, command.valid)
	return gameInviteResponse(nil, err)
}

func (s *AppService) AskToJoinGame(ctx context.Context, account snowflake.ID, sessionID string, target state.GameJoinTarget, document string) (APIResponse, error) {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return APIResponse{}, err
	}
	defer command.cancel()
	return gameInviteResponse(s.c.sess.AskToJoinGame(command.ctx, account, sessionID, target, command.valid))
}

func (s *AppService) AskToStream(ctx context.Context, account snowflake.ID, sessionID, callID string, req state.StreamRequest, document string) (APIResponse, error) {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return APIResponse{}, err
	}
	defer command.cancel()
	stop := context.AfterFunc(command.document.lifetime, command.cancel)
	defer stop()
	return gameInviteResponse(s.c.sess.AskToStream(command.ctx, account, sessionID, callID, req, command.valid))
}

func gameInviteResponse(raw json.RawMessage, err error) (APIResponse, error) {
	if api, ok := errors.AsType[*httpx.APIError](err); ok {
		return APIResponse{Status: api.Status, Body: fmt.Appendf(nil, `{"code":%d}`, api.Code)}, nil
	}
	if err != nil {
		return APIResponse{}, errors.New("could not send the invitation")
	}
	return response(raw, nil)
}
