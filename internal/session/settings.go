package session

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"

	"google.golang.org/protobuf/encoding/protojson"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/extension"
	"github.com/Wailscord/app/sdk"
	"github.com/Wailscord/app/sdk/settingsproto"
)

var protoJSON = protojson.MarshalOptions{UseProtoNames: false, EmitUnpopulated: false}

func (s *Session) refreshLocale(st *state.State) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.st == st {
		s.id.SetLocale(st.InterfaceLocale())
	}
}

func (s *Session) SettingsJSON() (preloaded, frecency json.RawMessage, err error) {
	st := s.State()
	if m := st.SettingsProto(); m != nil {
		if preloaded, err = protoJSON.Marshal(m); err != nil {
			return nil, nil, err
		}
	}
	if m := st.FrecencySettings(); m != nil {
		if frecency, err = protoJSON.Marshal(m); err != nil {
			return nil, nil, err
		}
	}
	return preloaded, frecency, nil
}

func (s *Session) SettingsJSONOf(settingsType int) (json.RawMessage, error) {
	preloaded, frecency, err := s.SettingsJSON()
	if err != nil {
		return nil, err
	}
	if settingsType == settingsproto.TypeFrecencyUserSettings {
		return frecency, nil
	}
	return preloaded, nil
}

func (s *Session) settingsRequest(ctx context.Context, st *state.State, request func(context.Context, *rest.Client) (json.RawMessage, error)) (json.RawMessage, error) {
	s.mu.Lock()
	login, token, active := s.runCtx, s.token, s.conn != nil && s.st == st
	matches := s.matchesExtensionLoginLocked(ctx)
	s.mu.Unlock()
	if !active || login.Err() != nil {
		return nil, ErrNotLoggedIn
	}
	if !matches {
		return nil, sdk.ErrOffline
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stop := context.AfterFunc(login, cancel)
	defer stop()
	raw, err := request(ctx, s.rest.WithHeader("Authorization", token))
	s.mu.Lock()
	active = s.conn != nil && s.st == st && s.runCtx == login && s.token == token && s.matchesExtensionLoginLocked(ctx)
	s.mu.Unlock()
	if !active || login.Err() != nil {
		return nil, ErrNotLoggedIn
	}
	return raw, err
}

func (s *Session) Consent(ctx context.Context, method string, body json.RawMessage) (json.RawMessage, error) {
	if method != http.MethodGet && method != http.MethodPost {
		return nil, errors.New("invalid consent method")
	}
	var change struct {
		Grant  []string `json:"grant"`
		Revoke []string `json:"revoke"`
	}
	if method == http.MethodPost && len(body) != 0 {
		if err := json.Unmarshal(body, &change); err != nil {
			return nil, err
		}
	}
	revoking := slices.Contains(change.Revoke, "usage_statistics")
	s.mu.Lock()
	if s.conn == nil || !s.matchesExtensionLoginLocked(ctx) {
		s.mu.Unlock()
		return nil, sdk.ErrOffline
	}
	if revoking {
		s.consentRev++
		s.usageOptOut = true
		s.setTrackingLocked(s.analyticsToken, 0, false)
	}
	st, rev := s.st, s.consentRev
	s.mu.Unlock()

	s.consentMu.Lock()
	defer s.consentMu.Unlock()
	raw, err := s.settingsRequest(ctx, st, func(ctx context.Context, client *rest.Client) (json.RawMessage, error) {
		return client.Do(ctx, method, rest.Endpoints.SettingsConsent(), nil, body)
	})
	if err != nil {
		return nil, err
	}
	me, ok := st.Me()
	s.mu.Lock()
	defer s.mu.Unlock()
	if !ok || s.st != st || s.conn == nil || rev != s.consentRev || !s.matchesExtensionLoginLocked(ctx) {
		return nil, ErrNotLoggedIn
	}
	if err := st.Apply("UPDATE_CONSENTS", raw); err != nil {
		return nil, err
	}
	allowed := usageAllowed(raw)
	if allowed && !revoking && slices.Contains(change.Grant, "usage_statistics") {
		s.usageOptOut = false
	}
	s.setTrackingLocked(s.analyticsToken, me.ID, allowed)
	return raw, nil
}

func (s *Session) UpdateSettings(ctx context.Context, settingsType int, patch json.RawMessage) error {
	_, err := s.updateSettings(ctx, settingsType, patch, false)
	return err
}

func (s *Session) UpdateSettingsJSON(ctx context.Context, settingsType int, patch json.RawMessage) (json.RawMessage, error) {
	return s.updateSettings(ctx, settingsType, patch, true)
}

type settingsWrite struct {
	state    *state.State
	login    context.Context
	token    string
	kind     int
	readback bool
}

func (w settingsWrite) currentLocked(s *Session) bool {
	return s.st == w.state && s.runCtx == w.login && s.token == w.token && s.conn != nil && w.login.Err() == nil
}

func (s *Session) updateSettings(ctx context.Context, settingsType int, patch json.RawMessage, readback bool) (json.RawMessage, error) {
	s.mu.Lock()
	write := settingsWrite{state: s.st, login: s.runCtx, token: s.token, kind: settingsType, readback: readback}
	writer, active := s.settingsWriter, s.conn != nil
	s.mu.Unlock()
	if !active {
		return nil, ErrNotLoggedIn
	}
	if settingsType == settingsproto.TypePreloadedUserSettings {
		select {
		case writer <- struct{}{}:
			defer func() { <-writer }()
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-write.login.Done():
			return nil, ErrNotLoggedIn
		}
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	version, err := extension.CheckSettingsAccess(ctx)
	if err != nil {
		return nil, err
	}
	encoded, err := write.state.SettingsPatch(settingsType, patch)
	if err != nil {
		return nil, err
	}
	if encoded == "" {
		return nil, errors.New("no settings section to save")
	}
	var rejected error
	raw, err := s.settingsRequest(ctx, write.state, func(ctx context.Context, client *rest.Client) (json.RawMessage, error) {
		s.mu.Lock()
		current := write.currentLocked(s) && s.matchesExtensionLoginLocked(ctx)
		s.mu.Unlock()
		if !current {
			return nil, ErrNotLoggedIn
		}
		raw, err := client.UpdateSettingsProto(ctx, settingsType, encoded, version)
		if failure, ok := errors.AsType[*httpx.APIError](err); ok && failure.Status == http.StatusBadRequest && failure.Code == 50105 {
			rejected = err
			s.mu.Lock()
			current = write.currentLocked(s) && s.matchesExtensionLoginLocked(ctx)
			s.mu.Unlock()
			if !current {
				return nil, ErrNotLoggedIn
			}
			return client.SettingsProto(ctx, settingsType)
		}
		return raw, err
	})
	if err != nil {
		return nil, errors.Join(rejected, err)
	}
	return s.applySettingsResponse(ctx, write, raw, rejected)
}

func (s *Session) applySettingsResponse(ctx context.Context, write settingsWrite, raw json.RawMessage, rejected error) (json.RawMessage, error) {
	var resp struct {
		Settings  string `json:"settings"`
		OutOfDate bool   `json:"out_of_date"`
	}
	if err := json.Unmarshal(raw, &resp); err != nil {
		return nil, errors.Join(rejected, fmt.Errorf("decode settings response: %w", err))
	}
	if resp.Settings == "" {
		return nil, errors.Join(rejected, errors.New("settings response has no settings"))
	}
	update, err := json.Marshal(map[string]any{
		"settings": map[string]any{"type": write.kind, "proto": resp.Settings},
		"partial":  false,
	})
	if err != nil {
		return nil, errors.Join(rejected, err)
	}
	s.mu.Lock()
	if !write.currentLocked(s) || !s.matchesExtensionLoginLocked(ctx) {
		s.mu.Unlock()
		return nil, errors.Join(rejected, ErrNotLoggedIn)
	}
	err = write.state.Apply("USER_SETTINGS_PROTO_UPDATE", update)
	if err == nil && write.kind == settingsproto.TypePreloadedUserSettings {
		s.id.SetLocale(write.state.InterfaceLocale())
	}
	var accepted json.RawMessage
	if err == nil && write.readback {
		if write.kind == settingsproto.TypeFrecencyUserSettings {
			accepted, err = protoJSON.Marshal(write.state.FrecencySettings())
		} else {
			accepted, err = protoJSON.Marshal(write.state.SettingsProto())
		}
	}
	s.mu.Unlock()
	if err != nil {
		return nil, errors.Join(rejected, err)
	}
	s.bus.Publish(TopicDispatchPrefix+"USER_SETTINGS_PROTO_UPDATE", localDispatch("USER_SETTINGS_PROTO_UPDATE", update))
	if rejected != nil {
		return accepted, rejected
	}
	if resp.OutOfDate {
		return accepted, errors.New("settings changed on another device, please try again")
	}
	return accepted, nil
}

func (s *Session) LoadFrecency(ctx context.Context) (json.RawMessage, error) {
	st := s.State()
	raw, err := s.settingsRequest(ctx, st, func(ctx context.Context, client *rest.Client) (json.RawMessage, error) {
		return client.SettingsProto(ctx, settingsproto.TypeFrecencyUserSettings)
	})
	if err != nil {
		return nil, err
	}
	var resp struct {
		Settings string `json:"settings"`
	}
	if err := json.Unmarshal(raw, &resp); err != nil {
		return nil, err
	}
	m, err := settingsproto.DecodeFrecency(resp.Settings)
	if err != nil {
		return nil, err
	}
	st.SetFrecencySettings(m)
	return protoJSON.Marshal(m)
}
