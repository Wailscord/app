package app

import (
	"context"
	"crypto/rand"
	"errors"
	"net/url"
	"path"
	"strings"
	"time"

	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

func privateGameRoute(route string) bool {
	if !strings.Contains(route, "/sessions/") && !strings.Contains(route, "%") && !strings.Contains(route, "applications") {
		return false
	}
	base, _, _ := strings.Cut(route, "?")
	base, _, _ = strings.Cut(base, "#")
	decoded, err := url.PathUnescape(base)
	if err != nil {
		return true
	}
	clean := path.Clean(decoded)
	if !strings.HasPrefix(clean, "/") {
		clean = path.Clean("/" + clean)
	}
	if _, guildApps := guildApplicationRoute(clean); guildApps || clean == "/applications" || clean == "/applications-with-assets" {
		return route != clean
	}
	return strings.Contains(clean, "/sessions/") && strings.Contains(clean, "/activities/") && !strings.HasSuffix(clean, "/metadata")
}

func (server *gameRPCServer) joinClientLocked(app snowflake.ID) *gameRPCClient {
	var match *gameRPCClient
	for c := range server.clients {
		if c.joinID == "" || !c.authenticatedForLocked(app) {
			continue
		}
		if match != nil {
			return nil
		}
		match = c
	}
	return match
}

func (s *AppService) GameJoinDestination(ctx context.Context, account snowflake.ID, session string, app snowflake.ID, document string) (string, error) {
	command, err := s.gameCommand(ctx, account, session, document)
	if err != nil {
		return "", err
	}
	defer command.cancel()
	server := s.c.gameRPC.Load()
	if server == nil || app == 0 {
		return "", nil
	}
	server.mu.Lock()
	defer server.mu.Unlock()
	if c := server.joinClientLocked(app); c != nil && !c.joining {
		return c.joinID, nil
	}
	return "", nil
}

type gameJoinReservation struct {
	client *gameRPCClient
	id     string
	token  string
}

func (server *gameRPCServer) reserveJoin(app snowflake.ID, destination string) *gameJoinReservation {
	server.mu.Lock()
	defer server.mu.Unlock()
	c := server.joinClientLocked(app)
	if c == nil || c.joinID != destination || c.joining {
		return nil
	}
	c.joining, c.joinID = true, rand.Text()
	return &gameJoinReservation{client: c, id: c.joinID, token: c.token}
}

func (r *gameJoinReservation) release() {
	c := r.client
	c.server.mu.Lock()
	if c.joinID == r.id {
		c.joining = false
	}
	c.server.mu.Unlock()
	c.server.core.emit("app:game-applications", nil)
}

func (r *gameJoinReservation) currentLocked() bool {
	c := r.client
	return c.joining && c.joinID == r.id && c.server.joinClientLocked(c.applicationID) == c
}

func (r *gameJoinReservation) verify(ctx context.Context) bool {
	c := r.client
	_, _, err := c.verifyCredential(ctx, r.token)
	c.server.mu.Lock()
	defer c.server.mu.Unlock()
	if err != nil {
		if c.joinID == r.id && ctx.Err() == nil {
			c.clearAuthenticationLocked()
		}
		return false
	}
	return r.currentLocked()
}

func (r *gameJoinReservation) dispatch(secret string) error {
	c := r.client
	c.server.mu.Lock()
	defer c.server.mu.Unlock()
	if !r.currentLocked() {
		return context.Canceled
	}
	c.joining = false
	return c.write(1, map[string]any{"cmd": "DISPATCH", "evt": "ACTIVITY_JOIN", "nonce": nil, "data": map[string]any{
		"application_id": c.applicationID, "applicationId": c.applicationID, "secret": secret,
	}})
}

type GameJoinRequest struct {
	Target      state.GameJoinTarget `json:"target"`
	Destination string               `json:"destination"`
	ChannelID   snowflake.ID         `json:"channelId,omitempty"`
	MessageID   snowflake.ID         `json:"messageId,omitempty"`
}

func (s *AppService) JoinGameElsewhere(ctx context.Context, account snowflake.ID, session string, req GameJoinRequest, document string) (APIResponse, error) {
	command, err := s.gameCommand(ctx, account, session, document)
	if err != nil {
		return APIResponse{}, err
	}
	defer command.cancel()
	target := req.Target
	if !s.c.sess.State().GameJoinAccess(account, session, target, req.ChannelID, req.MessageID, time.Now()) {
		return APIResponse{}, errors.New("game invitation no longer available")
	}
	_, err = command.rest.GameJoinSecret(command.ctx, target.UserID, target.ApplicationID, target.ActivitySessionID, req.ChannelID, req.MessageID)
	return response(nil, err)
}

func (s *AppService) JoinGame(ctx context.Context, account snowflake.ID, session string, req GameJoinRequest, document string) (APIResponse, error) {
	command, err := s.gameCommand(ctx, account, session, document)
	if err != nil {
		return APIResponse{}, err
	}
	defer command.cancel()
	unavailable := errors.New("game invitation no longer available")
	server := s.c.gameRPC.Load()
	st := s.c.sess.State()
	target := req.Target
	eligible := func() bool {
		return st.GameJoinAccess(account, session, target, req.ChannelID, req.MessageID, time.Now())
	}
	if server == nil || !eligible() {
		return APIResponse{}, unavailable
	}
	reservation := server.reserveJoin(target.ApplicationID, req.Destination)
	if reservation == nil {
		return APIResponse{}, unavailable
	}
	defer reservation.release()
	stop := context.AfterFunc(reservation.client.ctx, command.cancel)
	defer stop()
	if !reservation.verify(command.ctx) || command.valid() != nil || !eligible() {
		return APIResponse{}, unavailable
	}
	secret, err := command.rest.GameJoinSecret(command.ctx, target.UserID, target.ApplicationID, target.ActivitySessionID, req.ChannelID, req.MessageID)
	if command.valid() != nil {
		return APIResponse{}, unavailable
	}
	if err != nil {
		return response(nil, err)
	}
	err = command.commit(func() error {
		if !eligible() {
			return context.Canceled
		}
		return reservation.dispatch(secret)
	})
	if err != nil {
		return APIResponse{}, unavailable
	}
	return response(nil, nil)
}
