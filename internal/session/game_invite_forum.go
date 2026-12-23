package session

import (
	"context"
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"unicode/utf16"

	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type GameInviteScope struct {
	Account           string `json:"account"`
	Session           string `json:"session"`
	Guild             string `json:"guild"`
	Channel           string `json:"channel"`
	Game              string `json:"game"`
	ApplicationID     string `json:"applicationId"`
	PartyID           string `json:"partyId"`
	ActivitySessionID string `json:"activitySessionId"`
}

type gameForumFields struct {
	Name                string         `json:"name"`
	AutoArchiveDuration *int           `json:"auto_archive_duration,omitzero"`
	AppliedTags         []snowflake.ID `json:"applied_tags,omitzero"`
}

type gameForumText struct {
	Content string `json:"content"`
	Flags   *int   `json:"flags,omitzero"`
}

func gameForumID(value string) snowflake.ID {
	if value == "" || value[0] == '0' {
		return 0
	}
	id, err := snowflake.Parse(value)
	if err != nil {
		return 0
	}
	return id
}

func gameForumTextValid(text string, limit int) bool {
	if strings.TrimSpace(text) == "" {
		return false
	}
	for _, r := range text {
		limit -= utf16.RuneLen(r)
		if limit < 0 {
			return false
		}
	}
	return true
}

type gameForumPost struct {
	Fields  gameForumFields `json:",embed"`
	Message gameForumText   `json:"message"`
}

func (post *gameForumPost) decode(body json.RawMessage) bool {
	const silent = 1 << 13
	if jsonv2.Unmarshal(body, post, jsonv2.RejectUnknownMembers(true)) != nil ||
		!gameForumTextValid(post.Fields.Name, 100) || !gameForumTextValid(post.Message.Content, 120) ||
		post.Message.Flags != nil && *post.Message.Flags&^silent != 0 {
		return false
	}
	if post.Fields.AutoArchiveDuration == nil {
		return true
	}
	switch *post.Fields.AutoArchiveDuration {
	case 60, 1440, 4320, 10080:
		return true
	}
	return false
}

func (s *Session) gameForumRequest(ctx context.Context, scope requestScope, rc *rest.Client, method, path string, query url.Values, body json.RawMessage, options RequestOptions) (json.RawMessage, int, error) {
	invite := *options.GameInvite
	var post gameForumPost
	if method != http.MethodPost || path != rest.Endpoints.ChannelThreads(invite.Channel) ||
		len(query) != 1 || len(query["use_nested_fields"]) != 1 || query.Get("use_nested_fields") != "true" ||
		len(options.Context) != 0 || options.AuditLogReason != "" || options.Captcha != nil || !post.decode(body) {
		return nil, 0, errActivityUnavailable
	}
	account, guild, game := gameForumID(invite.Account), gameForumID(invite.Guild), gameForumID(invite.Game)
	req := state.GameInviteRequest{
		ChannelID: gameForumID(invite.Channel), ApplicationID: gameForumID(invite.ApplicationID),
		PartyID: invite.PartyID, ActivitySessionID: invite.ActivitySessionID,
	}
	resolve := func() (string, bool) {
		s.mu.Lock()
		live := s.requestCurrentLocked(scope) && s.activeActivitySessionLocked(account, invite.Session)
		s.mu.Unlock()
		if !live || ctx.Err() != nil {
			return "", false
		}
		return scope.st.GameForumInviteSession(account, invite.Session, guild, game, req, post.Fields.AppliedTags)
	}
	activitySession, ok := resolve()
	if !ok {
		return nil, 0, errActivityUnavailable
	}
	if options.MFA != nil {
		token, err := scope.finishMFA(ctx, rc, method, path, options.MFA)
		if err != nil {
			return gameForumFailure(err)
		}
		rc = rc.WithMFA(token)
		if activitySession, ok = resolve(); !ok {
			return nil, 0, errActivityUnavailable
		}
	}
	payload, err := post.withParty(req, activitySession)
	if err != nil {
		return nil, 0, errActivityUnavailable
	}
	rc.SetBus(nil)
	raw, status, err := rc.DoWithStatus(ctx, method, path+"?use_nested_fields=true", nil, payload)
	if !s.requestCurrent(scope) {
		return nil, 0, context.Canceled
	}
	if err != nil {
		return gameForumFailure(err)
	}
	type thread types.Channel
	var created thread
	if json.Unmarshal(raw, &created) != nil {
		return nil, status, errors.New("invalid game forum response")
	}
	created.ApplicationID, created.Recipients, created.IconEmoji, created.SafetyWarnings = nil, nil, nil, nil
	if created.Member != nil {
		created.Member.MuteConfig = nil
	}
	raw, err = json.Marshal(created)
	return raw, status, err
}

func (post *gameForumPost) withParty(req state.GameInviteRequest, activitySession string) (json.RawMessage, error) {
	var out struct {
		Fields  gameForumFields `json:",embed"`
		Message struct {
			Text          gameForumText `json:",embed"`
			ApplicationID snowflake.ID  `json:"application_id"`
			Activity      struct {
				Type      int    `json:"type"`
				SessionID string `json:"session_id"`
				PartyID   string `json:"party_id"`
			} `json:"activity"`
		} `json:"message"`
	}
	out.Fields, out.Message.Text = post.Fields, post.Message
	out.Message.ApplicationID = req.ApplicationID
	out.Message.Activity.Type = 1
	out.Message.Activity.SessionID = activitySession
	out.Message.Activity.PartyID = req.PartyID
	return jsonv2.Marshal(out)
}

func gameForumFailure(err error) (json.RawMessage, int, error) {
	_, stepUp := errors.AsType[*MFAError](err)
	api, ok := errors.AsType[*httpx.APIError](err)
	if !ok {
		if errors.Is(err, context.Canceled) {
			return nil, 0, context.Canceled
		}
		if stepUp {
			return nil, 0, &MFAError{errActivityUnavailable}
		}
		return nil, 0, errActivityUnavailable
	}
	var safe struct {
		Code       int     `json:"code"`
		RetryAfter float64 `json:"retry_after,omitempty"`
		MFA        *struct {
			Ticket  string `json:"ticket"`
			Methods []struct {
				Type      string `json:"type"`
				Challenge string `json:"challenge,omitempty"`
			} `json:"methods"`
		} `json:"mfa,omitempty"`
	}
	if api.Code == 60003 && json.Unmarshal(api.Body, &safe) != nil {
		safe.MFA = nil
	}
	safe.Code, safe.RetryAfter = api.Code, api.RetryAfter.Seconds()
	body, _ := json.Marshal(safe)
	clean := &httpx.APIError{Status: api.Status, Code: api.Code, RetryAfter: api.RetryAfter, Body: body}
	if stepUp {
		if api.IsCaptcha() {
			*clean = *api
			clean.Message, clean.Errors, clean.Body = "", nil, api.CaptchaBody()
		}
		return nil, api.Status, &MFAError{clean}
	}
	return nil, api.Status, clean
}
