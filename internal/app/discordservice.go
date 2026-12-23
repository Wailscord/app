package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/voice"
	"github.com/Wailscord/app/internal/extension"
	"github.com/Wailscord/app/internal/session"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/settingsproto"
	"github.com/Wailscord/app/sdk/snowflake"
)

type APIResponse struct {
	Status   int             `json:"status"`
	Body     json.RawMessage `json:"body"`
	MFAError bool            `json:"mfaError,omitempty"`
}

type MessageQuery struct {
	Before string `json:"before,omitempty"`
	After  string `json:"after,omitempty"`
	Around string `json:"around,omitempty"`
	Limit  int    `json:"limit,omitempty"`
}

type SendMessageInput struct {
	Content          string                 `json:"content"`
	Nonce            string                 `json:"nonce,omitempty"`
	TTS              bool                   `json:"tts,omitempty"`
	Flags            int                    `json:"flags,omitempty"`
	MessageReference *rest.MessageReference `json:"message_reference,omitempty"`
	AllowedMentions  *rest.AllowedMentions  `json:"allowed_mentions,omitempty"`
	StickerIDs       []snowflake.ID         `json:"sticker_ids,omitempty"`
	Attachments      []rest.Attachment      `json:"attachments,omitempty"`
	SharedTheme      *types.SharedTheme     `json:"shared_client_theme,omitempty"`
	AccountID        string                 `json:"account_id,omitempty"`
	Location         string                 `json:"location,omitempty"`
}

type UploadFile struct {
	Name        string `json:"name"`
	Path        string `json:"path,omitempty"`
	Data        string `json:"data,omitempty"`
	ContentType string `json:"contentType,omitempty"`
	Spoiler     bool   `json:"spoiler,omitempty"`
	Description string `json:"description,omitempty"`
}

type DiscordService struct{ c *Core }

func response(raw json.RawMessage, err error) (APIResponse, error) {
	return statusResponse(raw, http.StatusOK, err)
}

func statusResponse(raw json.RawMessage, status int, err error) (APIResponse, error) {
	if err == nil {
		if len(raw) == 0 {
			raw = json.RawMessage("null")
		}
		return APIResponse{Status: status, Body: raw}, nil
	}
	_, mfaError := errors.AsType[*session.MFAError](err)
	if pending, ok := errors.AsType[*rest.IndexingError](err); ok {
		body, marshalErr := json.Marshal(map[string]float64{"retry_after": pending.RetryAfter.Seconds()})
		return APIResponse{Status: http.StatusAccepted, Body: body, MFAError: mfaError}, marshalErr
	}
	if apiErr, ok := errors.AsType[*httpx.APIError](err); ok {
		if mfaError && apiErr.IsCaptcha() {
			return APIResponse{Status: apiErr.Status, Body: apiErr.CaptchaBody(), MFAError: true}, nil
		}
		body := json.RawMessage(apiErr.Body)
		if apiErr.Status == http.StatusTooManyRequests && apiErr.RetryAfter > 0 {
			var fields map[string]json.RawMessage
			var marshalErr error
			if json.Unmarshal(body, &fields) == nil && fields != nil {
				fields["retry_after"] = strconv.AppendFloat(nil, apiErr.RetryAfter.Seconds(), 'f', -1, 64)
				body, marshalErr = json.Marshal(fields)
			} else {
				body, marshalErr = json.Marshal(map[string]any{
					"message": apiErr.Error(), "code": apiErr.Code, "retry_after": apiErr.RetryAfter.Seconds(),
				})
			}
			return APIResponse{Status: apiErr.Status, Body: body, MFAError: mfaError}, marshalErr
		}
		if !json.Valid(body) {
			body, _ = json.Marshal(map[string]any{"message": apiErr.Error(), "code": apiErr.Code})
		}
		return APIResponse{Status: apiErr.Status, Body: body, MFAError: mfaError}, nil
	}
	if errors.Is(err, context.Canceled) {
		return APIResponse{}, err
	}
	body, _ := json.Marshal(map[string]string{"message": err.Error()})
	return APIResponse{Status: 0, Body: body, MFAError: mfaError}, nil
}

func (s *DiscordService) Request(ctx context.Context, method, path string, query map[string][]string, body json.RawMessage) (APIResponse, error) {
	return s.RequestWithOptions(ctx, method, path, query, body, session.RequestOptions{})
}

func (s *DiscordService) RequestWithOptions(ctx context.Context, method, path string, query map[string][]string, body json.RawMessage, o session.RequestOptions) (APIResponse, error) {
	if privateGameRoute(path) || method != http.MethodGet && (path == rest.Endpoints.Applications() && o.Creator == nil || path == rest.Endpoints.ApplicationsWithAssets()) {
		return APIResponse{}, errors.New("activity actions require the native game service")
	}
	if string(body) == "null" {
		body = nil
	}
	if path == rest.Endpoints.SettingsConsent() && o.GameInvite == nil {
		return response(s.c.sess.Consent(ctx, method, body))
	}
	raw, status, err := s.c.sess.Request(ctx, method, path, url.Values(query), body, o)
	if err == nil && method == http.MethodGet {
		switch path {
		case rest.Endpoints.Applications():
			raw, err = developerApplicationIDs(raw)
		case rest.Endpoints.ApplicationsWithAssets():
			raw, err = developerActivityShelf(raw)
		default:
			if guild, ok := guildApplicationRoute(path); ok && o.Creator == nil {
				raw, err = storeChannelApplications(raw, guild)
			}
		}
	}
	return statusResponse(raw, status, err)
}

func guildApplicationRoute(route string) (string, bool) {
	rest, ok := strings.CutPrefix(route, "/guilds/")
	if !ok {
		return "", false
	}
	id, suffix, ok := strings.Cut(rest, "/")
	return id, ok && suffix == "applications"
}

func storeChannelApplications(raw json.RawMessage, guild string) (json.RawMessage, error) {
	var apps []struct {
		ID    snowflake.ID `json:"id"`
		Name  string       `json:"name"`
		Guild string       `json:"guild_id,omitempty"`
	}
	if json.Unmarshal(raw, &apps) != nil || apps == nil {
		return nil, errors.New("invalid store channel applications")
	}
	for _, app := range apps {
		if app.ID == 0 || app.Name == "" || app.Guild != "" && app.Guild != guild {
			return nil, errors.New("invalid store channel application")
		}
	}
	return json.Marshal(apps)
}

func developerApplicationIDs(raw json.RawMessage) (json.RawMessage, error) {
	var apps []struct {
		ID snowflake.ID `json:"id"`
	}
	if err := json.Unmarshal(raw, &apps); err != nil || apps == nil {
		return nil, errors.New("invalid developer application list")
	}
	for _, app := range apps {
		if app.ID == 0 {
			return nil, errors.New("missing developer application ID")
		}
	}
	return json.Marshal(apps)
}

func parseID(s string) (snowflake.ID, error) {
	if s == "" {
		return 0, nil
	}
	return snowflake.Parse(s)
}

func (s *DiscordService) FetchMessages(ctx context.Context, channelID string, q MessageQuery) (APIResponse, error) {
	cid, err := snowflake.Parse(channelID)
	if err != nil {
		return APIResponse{}, fmt.Errorf("channel id: %w", err)
	}
	var mq rest.MessagesQuery
	if mq.Before, err = parseID(q.Before); err != nil {
		return APIResponse{}, err
	}
	if mq.After, err = parseID(q.After); err != nil {
		return APIResponse{}, err
	}
	if mq.Around, err = parseID(q.Around); err != nil {
		return APIResponse{}, err
	}
	mq.Limit = q.Limit
	return response(s.c.sess.FetchMessages(ctx, cid, mq))
}

func (s *DiscordService) SendMessage(ctx context.Context, channelID string, in SendMessageInput) (APIResponse, error) {
	cid, err := snowflake.Parse(channelID)
	if err != nil {
		return APIResponse{}, fmt.Errorf("channel id: %w", err)
	}
	rc, conn := s.c.sess.LoginREST()
	if rc == nil {
		return APIResponse{}, session.ErrNotLoggedIn
	}
	if in.SharedTheme != nil || in.Location == "send_wave" {
		me, ok := s.c.sess.State().Me()
		if !ok || me.ID.String() != in.AccountID || !s.c.sess.MatchesLogin(in.AccountID) || s.c.sess.Conn() != conn {
			return APIResponse{}, session.ErrNotLoggedIn
		}
		if in.SharedTheme != nil && me.PremiumType != 2 {
			return APIResponse{}, errors.New("sharing a custom theme requires Nitro")
		}
	}
	return response(rc.SendMessage(ctx, cid, rest.SendMessageParams{
		Content:          in.Content,
		Nonce:            in.Nonce,
		TTS:              in.TTS,
		Flags:            in.Flags,
		MessageReference: in.MessageReference,
		AllowedMentions:  in.AllowedMentions,
		StickerIDs:       in.StickerIDs,
		Attachments:      in.Attachments,
		SharedTheme:      in.SharedTheme,
		Location:         in.Location,
	}))
}

func (s *DiscordService) Nonce() string { return s.c.sess.REST().Nonce() }

func (s *DiscordService) JoinVoice(ctx context.Context, accountID, channelID snowflake.ID, intent string, referenceID snowflake.ID, muted, deafened bool) (string, error) {
	return s.c.sess.JoinVoice(ctx, accountID, channelID, intent, referenceID, muted, deafened)
}

func (s *DiscordService) ExchangeVoice(ctx context.Context, id string, muted, deafened bool, input string, packets [][]byte, video *voice.VideoInput) (session.VoiceUpdate, error) {
	return s.c.sess.ExchangeVoice(ctx, id, muted, deafened, input, packets, video)
}

func (s *DiscordService) ExchangeScreen(ctx context.Context, id string, input session.ScreenInput) (session.ScreenUpdate, error) {
	return s.c.sess.ExchangeScreen(ctx, id, input)
}

func (s *DiscordService) StopSharing(id string, share uint32) error {
	return s.c.sess.StopSharing(id, share)
}

func (s *DiscordService) ExchangeStream(ctx context.Context, id string, input session.StreamInput) (session.StreamUpdate, error) {
	return s.c.sess.ExchangeStream(ctx, id, input)
}

func (s *DiscordService) StopWatching(id string, watch uint32) error {
	return s.c.sess.StopWatching(id, watch)
}

func (s *DiscordService) VoicePrivacyCode(id, verificationID string) (string, error) {
	return s.c.sess.VoicePrivacyCode(id, verificationID)
}

func (s *DiscordService) VoicePeers(id string) (map[snowflake.ID]session.VoicePeer, error) {
	return s.c.sess.VoicePeers(id)
}

func (s *DiscordService) VoicePeerCode(id string, peer snowflake.ID, key []byte) (string, error) {
	return s.c.sess.VoicePeerCode(id, peer, key)
}

func (s *DiscordService) UseVoiceKey(account snowflake.ID) (voice.SignedKey, error) {
	return s.c.sess.UseVoiceKey(account)
}

func (s *DiscordService) ForgetVoiceKey(account snowflake.ID) error {
	return s.c.sess.ForgetVoiceKey(account)
}

func (s *DiscordService) StreamPrivacyCode(id string, owner snowflake.ID) (string, error) {
	return s.c.sess.StreamPrivacyCode(id, owner)
}

func (s *DiscordService) SendVoiceSound(ctx context.Context, id string, sound session.VoiceSound) error {
	return s.c.sess.SendVoiceSound(ctx, id, sound)
}

func (s *DiscordService) SendSoundboardEcho(ctx context.Context, id, sourceGuildID, soundID string) error {
	return s.c.sess.SendSoundboardEcho(ctx, id, sourceGuildID, soundID)
}

func (s *DiscordService) PlayEntranceSound(ctx context.Context, id, sourceGuildID, soundID string) error {
	return s.c.sess.PlayEntranceSound(ctx, id, sourceGuildID, soundID)
}

func (s *DiscordService) LeaveVoice(id string) error {
	return s.c.sess.LeaveVoice(id)
}

func (s *DiscordService) SetVoicePriority(enabled bool) {
	s.c.sess.SetVoicePriority(enabled)
}

func (s *DiscordService) UsageShared(account snowflake.ID) bool {
	return s.c.sess.UsageShared(account)
}

func (s *DiscordService) TrackSurvey(account snowflake.ID, event session.SurveyEvent) error {
	return s.c.sess.TrackSurvey(account, event)
}

func (s *DiscordService) StopRinging(ctx context.Context, accountID, channelID, messageID snowflake.ID) error {
	return s.c.sess.StopRinging(ctx, accountID, channelID, messageID)
}

func (s *DiscordService) ResendVerificationEmail(ctx context.Context, accountID snowflake.ID) (APIResponse, error) {
	return response(nil, s.c.sess.ResendVerificationEmail(ctx, accountID))
}

func (s *DiscordService) LogoutDevices(ctx context.Context, current string, hashes []string, proof *rest.MFAVerification, captcha *rest.Captcha) (APIResponse, error) {
	return response(nil, s.c.sess.LogoutDevices(ctx, current, hashes, proof, captcha))
}

func (s *DiscordService) GatewaySend(ctx context.Context, op int, d json.RawMessage) error {
	return s.c.sess.GatewaySend(ctx, op, d)
}

type UserSettingsFailure struct {
	Message string          `json:"message"`
	Status  int             `json:"status,omitempty"`
	Body    json.RawMessage `json:"body,omitempty"`
}

type UserSettingsResult struct {
	Settings json.RawMessage      `json:"settings,omitempty"`
	Error    *UserSettingsFailure `json:"error,omitempty"`
}

func (s *DiscordService) UpdateUserSettings(ctx context.Context, accountID snowflake.ID, patch json.RawMessage) (UserSettingsResult, error) {
	settings, err := s.c.sess.UpdateSettingsJSON(extension.WithAccount(ctx, accountID), settingsproto.TypePreloadedUserSettings, patch)
	result := UserSettingsResult{Settings: settings}
	if err == nil {
		return result, nil
	}
	if _, ok := errors.AsType[*httpx.APIError](err); ok {
		failure, _ := response(nil, err)
		result.Error = &UserSettingsFailure{Message: err.Error(), Status: failure.Status, Body: failure.Body}
		return result, nil
	}
	if len(settings) != 0 {
		result.Error = &UserSettingsFailure{Message: err.Error()}
		return result, nil
	}
	return UserSettingsResult{}, err
}

func (s *DiscordService) UpdateFrecencySettings(ctx context.Context, accountID snowflake.ID, patch json.RawMessage) error {
	return s.c.sess.UpdateSettings(extension.WithAccount(ctx, accountID), settingsproto.TypeFrecencyUserSettings, patch)
}

func (s *DiscordService) LoadFrecencySettings(ctx context.Context, accountID snowflake.ID) (json.RawMessage, error) {
	return s.c.sess.LoadFrecency(extension.WithAccount(ctx, accountID))
}

func (s *DiscordService) ResolveInvite(ctx context.Context, code, inputValue string, eventID *snowflake.ID) (APIResponse, error) {
	raw, err := s.c.sess.ResolveInvite(ctx, code, inputValue, eventID)
	if errors.Is(err, session.ErrNotLoggedIn) {
		return APIResponse{}, err
	}
	return response(raw, err)
}

func (s *DiscordService) AcceptInvite(ctx context.Context, code string, contextProps json.RawMessage, captcha *CaptchaSolution) (APIResponse, error) {
	rc, c := s.c.sess.LoginREST()
	if rc == nil {
		return APIResponse{}, session.ErrNotLoggedIn
	}
	if captcha != nil {
		rc = rc.WithCaptcha(rest.Captcha(*captcha))
	}
	return response(rc.AcceptInvite(ctx, code, rest.AcceptInviteParams{SessionID: c.SessionID()}, rest.ContextProperties(contextProps)))
}

func (s *DiscordService) SessionID() string {
	if c := s.c.sess.Conn(); c != nil {
		return c.SessionID()
	}
	return ""
}
