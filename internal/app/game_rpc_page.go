package app

import (
	"context"
	"errors"

	"github.com/Wailscord/app/sdk/snowflake"
)

var errNoGameRPC = errors.New("game RPC is unavailable")

func (s *AppService) gameRPCCommand(ctx context.Context, account snowflake.ID, sessionID, document string) (*gameCommand, *gameRPCServer, error) {
	command, err := s.gameCommand(ctx, account, sessionID, document)
	if err != nil {
		return nil, nil, err
	}
	server := s.c.gameRPC.Load()
	if server == nil {
		command.cancel()
		return nil, nil, errNoGameRPC
	}
	return command, server, nil
}

func (s *AppService) withGameRPC(ctx context.Context, account snowflake.ID, sessionID, document string, fn func(*gameRPCServer, *gameCommand)) error {
	command, server, err := s.gameRPCCommand(ctx, account, sessionID, document)
	if errors.Is(err, errNoGameRPC) {
		return nil
	}
	if err != nil {
		return err
	}
	defer command.cancel()
	server.mu.Lock()
	defer server.mu.Unlock()
	fn(server, command)
	return nil
}

type rpcPage struct {
	document   *paymentSDKDocument
	generation uint64
}

func (p *rpcPage) belongsTo(command *gameCommand) bool {
	return p.document == command.document && p.generation == command.documentGeneration
}

func (p *rpcPage) claim(command *gameCommand) bool {
	if p.document != nil && !p.belongsTo(command) {
		return false
	}
	p.document, p.generation = command.document, command.documentGeneration
	return true
}
