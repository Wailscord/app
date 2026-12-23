package session

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"mime"
	"net"
	"net/http"
	"net/url"
	"path/filepath"
	"slices"
	"strings"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/extension"
	"github.com/Wailscord/app/sdk"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/settingsproto"
	"github.com/Wailscord/app/sdk/snowflake"
)

func localDispatch(t string, data json.RawMessage) gateway.Dispatch {
	return gateway.Dispatch{Type: t, Data: data}
}

func (s *Session) LoginREST() (*rest.Client, *gateway.Conn) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn == nil {
		return nil, nil
	}
	return s.rest.WithHeader("Authorization", s.token), s.conn
}

func (s *Session) GatewaySend(ctx context.Context, op int, d any) error {
	if op == gateway.OpVoiceStateUpdate {
		return errors.New("voice state requires the active call")
	}
	c := s.Conn()
	if c == nil {
		return ErrNotLoggedIn
	}
	return c.Send(ctx, op, d)
}

func (s *Session) FetchMessages(ctx context.Context, id snowflake.ID, q rest.MessagesQuery) (json.RawMessage, error) {
	s.mu.Lock()
	st, token, login := s.st, s.token, s.runCtx
	connected := s.conn != nil
	s.mu.Unlock()
	if !connected || login.Err() != nil {
		return nil, ErrNotLoggedIn
	}
	store, err := st.BeginHistory(id)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stop := context.AfterFunc(login, cancel)
	defer stop()
	page, err := s.rest.WithHeader("Authorization", token).Messages(ctx, id, q)
	s.mu.Lock()
	current := s.st == st && s.runCtx == login && s.conn != nil
	s.mu.Unlock()
	if !current || login.Err() != nil {
		return nil, context.Canceled
	}
	if err != nil {
		return nil, err
	}
	if store != nil {
		if err := store(page); err != nil {
			return nil, err
		}
	}
	return page, nil
}

func (s *Session) postForLogin(ctx, login context.Context, token, path string, body json.RawMessage) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stop := context.AfterFunc(login, cancel)
	defer stop()
	if login.Err() != nil {
		return ErrNotLoggedIn
	}
	_, err := s.rest.WithHeader("Authorization", token).Do(ctx, http.MethodPost, path, nil, body)
	return err
}

func (s *Session) StopRinging(ctx context.Context, accountID, channelID, messageID snowflake.ID) error {
	s.mu.Lock()
	st, token, login := s.st, s.token, s.runCtx
	connected := s.conn != nil
	s.mu.Unlock()
	if !connected {
		return ErrNotLoggedIn
	}
	if current, ok := st.IncomingCall(accountID, channelID); !ok || current != messageID {
		return errors.New("call is no longer ringing")
	}
	return s.postForLogin(ctx, login, token, rest.Endpoints.CallStopRinging(channelID.String()), json.RawMessage(`{}`))
}

func (s *Session) ResendVerificationEmail(ctx context.Context, accountID snowflake.ID) error {
	s.mu.Lock()
	st, token, login := s.st, s.token, s.runCtx
	active := s.activeAccount(accountID)
	s.mu.Unlock()
	if !active || login.Err() != nil {
		return ErrNotLoggedIn
	}
	me, ok := st.Me()
	if !ok || me.ID != accountID || me.Email == nil || *me.Email == "" || me.Verified && !emailReverification(st) {
		return errors.New("no email awaiting verification")
	}
	return s.postForLogin(ctx, login, token, rest.Endpoints.VerifyResend(), nil)
}

func emailReverification(st *state.State) bool {
	raw, _ := st.ReadyField("required_action")
	var action string
	return json.Unmarshal(raw, &action) == nil && strings.HasPrefix(action, "REQUIRE_REVERIFIED_EMAIL")
}

func (s *Session) LogoutDevices(ctx context.Context, current string, hashes []string, proof *rest.MFAVerification, captcha *rest.Captcha) error {
	scope, err := s.captureRequestScope()
	if err != nil {
		return err
	}
	var hash string
	raw, ok := scope.st.ReadyField("auth_session_id_hash")
	if !ok || json.Unmarshal(raw, &hash) != nil || hash == "" || hash != current {
		return errors.New("device list is out of date")
	}
	if len(hashes) == 0 || slices.Contains(hashes, current) || slices.Contains(hashes, "") {
		return errors.New("invalid device selection")
	}
	body, err := json.Marshal(struct {
		Hashes []string `json:"session_id_hashes"`
	}{hashes})
	if err != nil {
		return err
	}
	_, _, err = s.requestForScope(ctx, scope, http.MethodPost, rest.Endpoints.AuthSessionsLogout(), nil, body, RequestOptions{MFA: proof, Captcha: captcha})
	return err
}

func (s *Session) ExtensionAccess() sdk.Discord { return access{s} }

type access struct{ s *Session }

func (a access) Connected() bool { return a.s.Connected() }

func (a access) CurrentLogin() sdk.Login {
	a.s.mu.Lock()
	defer a.s.mu.Unlock()
	if !a.s.ready.Load() || a.s.delegationBlockedLocked() {
		return sdk.Login{}
	}
	id, err := snowflake.Parse(a.s.userID)
	if err != nil || id == 0 {
		return sdk.Login{}
	}
	return sdk.Login{AccountID: id, Generation: a.s.loginGeneration}
}

func (s *Session) matchesExtensionLoginLocked(ctx context.Context) bool {
	return extension.MatchesLogin(ctx, s.userID, s.loginGeneration, s.ready.Load() && !s.delegationBlockedLocked())
}

func (a access) login(ctx context.Context) (*gateway.Conn, string, context.Context) {
	a.s.mu.Lock()
	defer a.s.mu.Unlock()
	if !a.s.matchesExtensionLoginLocked(ctx) {
		return nil, "", nil
	}
	return a.s.conn, a.s.token, a.s.runCtx
}

func (a access) Request(ctx context.Context, method, path string, query url.Values, body json.RawMessage) (json.RawMessage, error) {
	if soundboardEchoRoute(path) {
		return nil, errEchoRequiresEffect
	}
	if rest.IsPrivateUserRoute(path) {
		return nil, errors.New("connections, friend suggestions, channel topics, conversation history and smart search are unavailable to extensions")
	}
	if path == rest.Endpoints.SettingsConsent() {
		return a.s.Consent(ctx, method, body)
	}
	conn, _, _ := a.login(ctx)
	return send(a, ctx, func(ctx context.Context, rc *rest.Client) (json.RawMessage, error) {
		out, err := rc.Do(ctx, method, path, query, body)
		if current, _, _ := a.login(ctx); current != conn {
			return nil, sdk.ErrOffline
		}
		return out, err
	})
}

func send[T any](a access, ctx context.Context, fn func(ctx context.Context, rc *rest.Client) (T, error)) (T, error) {
	var none T
	conn, token, login := a.login(ctx)
	if conn == nil {
		return none, sdk.ErrOffline
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	defer context.AfterFunc(login, cancel)()
	out, err := fn(ctx, RequestOptions{AuditLogReason: sdk.ReasonOf(ctx)}.withHeaders(a.s.rest.WithHeader("Authorization", token)))
	if login.Err() != nil {
		return none, sdk.ErrOffline
	}
	return out, extensionError(err)
}

func extensionError(err error) error {
	if api, ok := errors.AsType[*httpx.APIError](err); ok {
		return &sdk.APIError{Status: api.Status, Code: api.Code, Message: api.Message, Errors: api.Errors, RetryAfter: api.RetryAfter,
			Captcha: len(api.CaptchaKey) > 0, Blocked: api.Cloudflare}
	}
	if _, ok := errors.AsType[net.Error](err); ok && !errors.Is(err, context.Canceled) {
		return &sdk.NetworkError{Message: err.Error()}
	}
	return err
}

func (a access) UpdateUserSettings(ctx context.Context, patch json.RawMessage) error {
	return extensionError(a.s.UpdateSettings(ctx, settingsproto.TypePreloadedUserSettings, patch))
}

func (a access) Upload(ctx context.Context, channelID snowflake.ID, name string, data []byte) (string, error) {
	return send(a, ctx, func(ctx context.Context, rc *rest.Client) (string, error) {
		slot, err := rc.CreateUpload(ctx, channelID, rest.UploadFile{Filename: name, FileSize: int64(len(data)),
			OriginalContentType: mime.TypeByExtension(filepath.Ext(name))})
		if err != nil {
			return "", err
		}
		return slot.UploadFilename, rc.PutUpload(ctx, slot.UploadURL, bytes.NewReader(data))
	})
}

func (a access) CreateSticker(ctx context.Context, guildID snowflake.ID, s sdk.Sticker) (json.RawMessage, error) {
	return send(a, ctx, func(ctx context.Context, rc *rest.Client) (json.RawMessage, error) {
		return rc.UploadSticker(ctx, guildID, rest.UploadStickerParams{Name: s.Name, Description: s.Description,
			Tags: s.Tags, File: rest.MultipartFile{Filename: s.Filename, ContentType: s.ContentType, Data: s.Data}})
	})
}

func (a access) SessionID() string {
	if conn := a.s.Conn(); conn != nil {
		return conn.SessionID()
	}
	return ""
}

func (a access) GatewaySend(ctx context.Context, op int, d any) error {
	if op == gateway.OpVoiceStateUpdate {
		return errors.New("voice state requires the active call")
	}
	conn, _, _ := a.login(ctx)
	if conn == nil {
		return sdk.ErrOffline
	}
	return conn.Send(ctx, op, d)
}

func (a access) State() sdk.State { return stateView{a.s} }

type stateView struct{ s *Session }

func raw[T interface{ MarshalJSON() ([]byte, error) }](v T) json.RawMessage {
	b, err := v.MarshalJSON()
	if err != nil {
		return nil
	}
	return b
}

func raws[T interface{ MarshalJSON() ([]byte, error) }](vs []T) []json.RawMessage {
	out := make([]json.RawMessage, 0, len(vs))
	for _, v := range vs {
		if b := raw(v); b != nil {
			out = append(out, b)
		}
	}
	return out
}

func (v stateView) me() snowflake.ID {
	if u, ok := v.s.State().Me(); ok {
		return u.ID
	}
	return 0
}

func (v stateView) Me() (json.RawMessage, bool) {
	u, ok := v.s.State().Me()
	if !ok {
		return nil, false
	}
	return raw(u), true
}

func (v stateView) Guilds() []json.RawMessage { return v.s.State().GuildsJSON() }

func (v stateView) CanViewGuild(id snowflake.ID) bool { return v.s.State().CanViewGuild(id) }

func (v stateView) Channels(guildID snowflake.ID) []json.RawMessage {
	st := v.s.State()
	return append(raws(st.Channels(guildID)), raws(st.Threads(guildID))...)
}

func (v stateView) ScheduledEvents(guildID snowflake.ID) []types.ScheduledEventSummary {
	return v.s.State().ScheduledEvents(guildID)
}

func (v stateView) VoiceStates(guildID snowflake.ID) []types.VoiceState {
	return v.s.State().VoiceStates(guildID)
}

func (v stateView) PrivateChannels() []json.RawMessage { return raws(v.s.State().PrivateChannels()) }

func (v stateView) currentLogin(st *state.State, account snowflake.ID) bool {
	v.s.mu.Lock()
	defer v.s.mu.Unlock()
	return v.s.st == st && v.s.activeAccount(account) && v.s.runCtx.Err() == nil
}

func (v stateView) Lookup(kind sdk.Entity, ids ...snowflake.ID) (json.RawMessage, bool) {
	st := v.s.State()
	if len(ids) == 0 {
		return nil, false
	}
	switch kind {
	case sdk.EntityUser:
		if u, ok := st.User(ids[0]); ok {
			return raw(u), true
		}
	case sdk.EntityGuild:
		if st.CanViewGuild(ids[0]) {
			return st.GuildJSON(ids[0])
		}
	case sdk.EntityChannel:
		if c, ok := st.Channel(ids[0]); ok {
			return raw(c), true
		}
	case sdk.EntityMessage:
		if len(ids) < 2 {
			return nil, false
		}
		return st.MessageJSON(ids[0], ids[1])
	case sdk.EntityAttachment:
		if len(ids) == 3 {
			if message, ok := st.MessageJSON(ids[0], ids[1]); ok {
				return types.AttachmentJSON(message, ids[0], ids[1], ids[2])
			}
		}
	case sdk.EntitySound, sdk.EntityStage:
		if len(ids) != 2 {
			return nil, false
		}
		lookup := st.SoundJSON
		if kind == sdk.EntityStage {
			lookup = st.StageJSON
		}
		if data, account := lookup(ids[0], ids[1]); account != 0 && v.currentLogin(st, account) {
			return data, true
		}
	case sdk.EntityEvent:
		if len(ids) == 2 {
			return st.ScheduledEventJSON(ids[0], ids[1])
		}
	case sdk.EntityMember:
		if len(ids) < 2 || !st.CanViewGuild(ids[0]) {
			return nil, false
		}
		if m, ok := st.Member(ids[0], ids[1]); ok {
			return raw(m), true
		}
	case sdk.EntityRole:
		if len(ids) < 2 || !st.CanViewGuild(ids[0]) {
			return nil, false
		}
		for _, r := range st.Roles(ids[0]) {
			if r.ID == ids[1] {
				return raw(r), true
			}
		}
	case sdk.EntityEmoji, sdk.EntitySticker:
		data, owner := v.GuildExpression(kind, ids[0])
		if data != nil && (len(ids) == 1 || len(ids) == 2 && ids[1] == owner) {
			return data, true
		}
	}
	return nil, false
}

func (v stateView) GuildExpressions(guildID snowflake.ID) []types.ExpressionSummary {
	return v.s.State().GuildExpressions(guildID)
}

func (v stateView) GuildSounds(guildID snowflake.ID) []types.ExpressionSummary {
	st := v.s.State()
	rows, account := st.GuildSounds(guildID)
	if account == 0 || !v.currentLogin(st, account) {
		return nil
	}
	return rows
}

func (v stateView) GuildExpression(kind sdk.Entity, id snowflake.ID) (json.RawMessage, snowflake.ID) {
	switch kind {
	case sdk.EntityEmoji:
		return v.s.State().EmojiJSON(id)
	case sdk.EntitySticker:
		return v.s.State().StickerJSON(id)
	}
	return nil, 0
}

func (v stateView) ChannelInfo(id snowflake.ID) (sdk.ChannelInfo, bool) {
	st := v.s.State()
	c, ok := st.ChannelScope(id)
	if !ok || c.StageID != 0 && !v.currentLogin(st, c.AccountID) {
		return sdk.ChannelInfo{}, false
	}
	return sdk.ChannelInfo{
		ID: id, GuildID: c.GuildID, ParentID: c.ParentID, StageID: c.StageID, ApplicationID: c.ApplicationID,
		Type: c.Type, Name: c.Name,
		DM: c.Type == types.ChannelDM, GroupDM: c.Type == types.ChannelGroupDM,
		Thread: types.IsThreadType(c.Type), Public: c.Public,
		BotDM: c.BotDM, SystemDM: c.SystemDM, PendingRequest: c.PendingRequest, Recipients: c.Recipients,
		ViewDenied: c.ViewDenied, HistoryDenied: c.HistoryDenied, DownloadsHidden: c.DownloadsHidden,
		ParticipationDenied: c.ParticipationDenied,
	}, true
}

func (v stateView) Permissions(channelID snowflake.ID) (uint64, bool) {
	st := v.s.State()
	c, ok := st.Channel(channelID)
	me := v.me()
	if !ok || me == 0 || c.GuildID == 0 {
		return 0, false
	}
	return uint64(st.Permissions(c.GuildID, channelID, me)), true
}

func (v stateView) GuildPermissions(guildID snowflake.ID) (uint64, bool) {
	st := v.s.State()
	me := v.me()
	if _, ok := st.Guild(guildID); !ok || me == 0 {
		return 0, false
	}
	return uint64(st.Permissions(guildID, 0, me)), true
}

func (v stateView) Messages(channelID snowflake.ID, limit int) []json.RawMessage {
	msgs := v.s.State().Messages(channelID, limit)
	slices.Reverse(msgs)
	return raws(msgs)
}

func (v stateView) Settings() (json.RawMessage, bool) {
	b, err := v.s.SettingsJSONOf(1)
	if err != nil || len(b) == 0 {
		return nil, false
	}
	return b, true
}

func (v stateView) SettingsRestrictions() types.SettingsRestrictions {
	return v.s.State().SettingsRestrictions()
}

func (v stateView) GuildSettings() []json.RawMessage {
	st := v.s.State()
	var out []json.RawMessage
	if gs, ok := st.UserGuildSettings(0); ok {
		out = append(out, raw(gs))
	}
	for _, g := range st.Guilds() {
		if gs, ok := st.UserGuildSettings(g.ID); ok {
			out = append(out, raw(gs))
		}
	}
	return out
}
