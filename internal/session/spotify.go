package session

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/spotify"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

const connectionRevoked = 40012

type spotifyLink struct {
	id     string
	show   bool
	player *spotify.Player
	cancel context.CancelFunc
}

type linkedSpotify struct {
	Type         string `json:"type"`
	ID           string `json:"id"`
	Verified     bool   `json:"verified"`
	Revoked      bool   `json:"revoked"`
	ShowActivity bool   `json:"show_activity"`
}

func (s *Session) SetSpotifyNotifier(notify func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.spotifyChanged = notify
}

func (s *Session) watchSpotify(ctx context.Context) {
	changed, presence := make(chan struct{}, 1), make(chan struct{}, 1)
	refresh := func(bus.Event) { signalPresence(changed) }
	stops := []func(){
		s.bus.Subscribe(TopicDispatchPrefix+"READY", refresh),
		s.bus.Subscribe(TopicDispatchPrefix+"USER_CONNECTIONS_UPDATE", refresh),
		s.bus.Subscribe(TopicDispatchPrefix+"PRESENCE_UPDATE", func(e bus.Event) {
			if d, ok := e.Payload.(gateway.Dispatch); ok && s.concernsHost(d.Data) {
				signalPresence(presence)
			}
		}),
	}
	defer func() {
		for _, stop := range stops {
			stop()
		}
		s.dropSpotify("")
	}()
	s.linkSpotify(ctx)
	for {
		select {
		case <-ctx.Done():
			return
		case <-changed:
			s.linkSpotify(ctx)
		case <-presence:
			s.followSpotifyHost(ctx)
		}
	}
}

func (s *Session) linkSpotify(ctx context.Context) {
	scope, err := s.captureRequestScope()
	if err != nil {
		return
	}
	raw, _, err := s.requestForScope(ctx, scope, http.MethodGet, "/users/@me/connections", nil, nil, RequestOptions{})
	var connections []linkedSpotify
	if err != nil || json.Unmarshal(raw, &connections) != nil {
		return
	}
	var linked *linkedSpotify
	for i := range connections {
		if c := &connections[i]; c.Type == "spotify" && c.ID != "" && c.Verified && !c.Revoked {
			linked = c
			break
		}
	}
	s.mu.Lock()
	if link := s.spotify; link != nil && linked != nil && link.id == linked.ID {
		link.show = linked.ShowActivity
		s.mu.Unlock()
		s.spotifyUpdated()
		return
	}
	s.mu.Unlock()
	s.dropSpotify("")
	if linked == nil || ctx.Err() != nil {
		return
	}
	run, cancel := context.WithCancel(ctx)
	link := &spotifyLink{id: linked.ID, show: linked.ShowActivity, cancel: cancel}
	link.player = spotify.New(spotify.Config{Account: scope.userID, Changed: s.spotifyUpdated, Log: s.log,
		Token: func(ctx context.Context) (string, error) { return s.spotifyToken(ctx, link.id) }})
	s.mu.Lock()
	if !s.requestCurrentLocked(scope) {
		s.mu.Unlock()
		cancel()
		return
	}
	s.spotify = link
	s.mu.Unlock()
	go func() {
		link.player.Run(run)
		s.dropSpotify(link.id)
	}()
}

func (s *Session) dropSpotify(id string) {
	s.mu.Lock()
	link := s.spotify
	if link == nil || id != "" && link.id != id {
		s.mu.Unlock()
		return
	}
	s.spotify = nil
	s.mu.Unlock()
	link.cancel()
	s.spotifyUpdated()
}

func (s *Session) spotifyUpdated() {
	s.mu.Lock()
	notify := s.spotifyChanged
	s.mu.Unlock()
	s.bus.Publish(localActivityTopic, nil)
	if notify != nil {
		notify()
	}
}

func (s *Session) spotifyToken(ctx context.Context, id string) (string, error) {
	scope, err := s.captureRequestScope()
	if err != nil {
		return "", err
	}
	raw, _, err := s.requestForScope(ctx, scope, http.MethodGet, rest.Endpoints.ConnectionAccessToken("spotify", url.PathEscape(id)), nil, nil, RequestOptions{})
	if api, ok := errors.AsType[*httpx.APIError](err); ok && api.Code == connectionRevoked {
		return "", spotify.ErrRevoked
	}
	var answer struct {
		Token string `json:"access_token"`
	}
	if err != nil {
		return "", err
	}
	if json.Unmarshal(raw, &answer) != nil || answer.Token == "" {
		return "", errors.New("spotify: no access token")
	}
	return answer.Token, nil
}

func (s *Session) spotifyPlayer() *spotify.Player {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.spotify == nil {
		return nil
	}
	return s.spotify.player
}

func (s *Session) spotifyStatus() map[string]any {
	s.mu.Lock()
	link := s.spotify
	s.mu.Unlock()
	if link == nil || !link.show {
		return nil
	}
	return link.player.Activity()
}

func (s *Session) concernsHost(raw json.RawMessage) bool {
	player := s.spotifyPlayer()
	if player == nil {
		return false
	}
	host := player.Host()
	var update struct {
		User struct {
			ID string `json:"id"`
		} `json:"user"`
	}
	return host != "" && json.Unmarshal(raw, &update) == nil && update.User.ID == host
}

func (s *Session) followSpotifyHost(ctx context.Context) {
	player := s.spotifyPlayer()
	if player == nil {
		return
	}
	host := player.Host()
	id, err := strconv.ParseUint(host, 10, 64)
	if err != nil {
		return
	}
	session, _ := s.spotifySession(snowflake.ID(id), "")
	if err := player.Follow(ctx, host, session); err != nil && ctx.Err() == nil {
		s.log.Debug("follow spotify host", "err", err)
	}
}

func (s *Session) spotifySession(user snowflake.ID, track string) (*spotify.Session, *types.Activity) {
	presence, ok := s.State().Presence(user)
	if !ok {
		return nil, nil
	}
	for i := range presence.Activities {
		a := &presence.Activities[i]
		if a.Type != types.ActivityListening || a.Party == nil || !strings.HasPrefix(a.Party.ID, spotify.PartyPrefix) || track != "" && a.SyncID != track {
			continue
		}
		found := &spotify.Session{TrackID: a.SyncID, PartyID: a.Party.ID, Kind: spotifyMetadata(a.Metadata).Type}
		if a.Timestamps != nil {
			found.Start = int64(a.Timestamps.Start)
		}
		return found, a
	}
	return nil, nil
}

type spotifyMeta struct {
	Type    string `json:"type"`
	Context string `json:"context_uri"`
}

func spotifyMetadata(raw json.RawMessage) (meta spotifyMeta) {
	_ = json.Unmarshal(raw, &meta)
	return meta
}

func (s *Session) SpotifyState(account snowflake.ID) spotify.State {
	if player := s.spotifyPlayer(); player != nil && s.MatchesLogin(account.String()) {
		return player.State()
	}
	return spotify.State{}
}

func (s *Session) ListenAlong(ctx context.Context, user snowflake.ID, track string, app spotify.App, valid func() error) error {
	player := s.spotifyPlayer()
	if player == nil {
		return spotify.ErrNoDevice
	}
	if err := player.Ready(ctx, app); err != nil {
		return err
	}
	if err := player.Premium(ctx); err != nil {
		return err
	}
	if err := valid(); err != nil {
		return err
	}
	session, _ := s.spotifySession(user, track)
	if session == nil || s.State().BlockedOrIgnored(user) {
		return errors.New("spotify: the track is over")
	}
	if err := player.Listen(ctx, user.String(), *session); err != nil {
		player.Stop(ctx)
		return err
	}
	return nil
}

func (s *Session) PlaySpotify(ctx context.Context, user snowflake.ID, track string, app spotify.App, valid func() error) error {
	player := s.spotifyPlayer()
	if player == nil {
		return spotify.ErrNoDevice
	}
	if err := player.Ready(ctx, app); err != nil {
		return err
	}
	session, activity := s.spotifySession(user, track)
	if session == nil {
		return errors.New("spotify: the track is over")
	}
	meta := spotifyMetadata(activity.Metadata)
	if meta.Type == "" && activity.SessionID != "" {
		scope, err := s.captureRequestScope()
		if err != nil {
			return err
		}
		id := "0"
		if activity.ApplicationID != nil {
			id = activity.ApplicationID.String()
		}
		if raw, _, err := s.requestForScope(ctx, scope, http.MethodGet, rest.Endpoints.UserActivityMetadata(user.String(), activity.SessionID, id), nil, nil, RequestOptions{}); err == nil {
			meta = spotifyMetadata(raw)
		}
	}
	if err := valid(); err != nil {
		return err
	}
	if !strings.HasPrefix(meta.Context, spotify.PartyPrefix) {
		meta.Context = ""
	}
	return player.Play(ctx, session.TrackID, meta.Type, meta.Context)
}

func (s *Session) StopSpotify(ctx context.Context, account snowflake.ID, automatic bool) {
	player := s.spotifyPlayer()
	if player == nil || !s.MatchesLogin(account.String()) {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	if automatic {
		player.AutoPause(ctx)
	} else {
		player.Stop(ctx)
	}
}
