package session

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	types "github.com/Wailscord/app/sdk/discord"
)

type RequestOptions struct {
	Context        json.RawMessage       `json:"context,omitempty"`
	AuditLogReason string                `json:"auditLogReason,omitempty"`
	Captcha        *rest.Captcha         `json:"captcha,omitempty"`
	MFA            *rest.MFAVerification `json:"mfa,omitempty"`
	Creator        *CreatorScope         `json:"creator,omitempty"`
	GameInvite     *GameInviteScope      `json:"gameInvite,omitempty"`
}

type MFAError struct{ Err error }

func (e *MFAError) Error() string { return e.Err.Error() }
func (e *MFAError) Unwrap() error { return e.Err }

type accountRemovalConfirmation struct {
	scope  requestScope
	action string
}

type requestScope struct {
	st          *state.State
	conn        *gateway.Conn
	login       context.Context
	token       string
	userID      string
	authSession json.RawMessage
	generation  uint64
}

func (s *Session) captureRequestScope() (requestScope, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn == nil || s.runCtx.Err() != nil {
		return requestScope{}, ErrNotLoggedIn
	}
	authSession, _ := s.st.ReadyField("auth_session_id_hash")
	return requestScope{s.st, s.conn, s.runCtx, s.token, s.userID, authSession, s.loginGeneration}, nil
}

func (s *Session) requestCurrentLocked(scope requestScope) bool {
	if s.st != scope.st || s.conn != scope.conn || s.runCtx != scope.login || s.token != scope.token || s.userID != scope.userID || scope.login.Err() != nil {
		return false
	}
	authSession, _ := scope.st.ReadyField("auth_session_id_hash")
	return bytes.Equal(authSession, scope.authSession)
}

func (s *Session) requestCurrent(scope requestScope) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.requestCurrentLocked(scope)
}

func (s *Session) Request(ctx context.Context, method, path string, query url.Values, body json.RawMessage, options RequestOptions) (json.RawMessage, int, error) {
	if soundboardEchoRoute(path) {
		return nil, 0, errEchoRequiresEffect
	}
	scope, err := s.captureRequestScope()
	if err != nil {
		return nil, 0, err
	}
	if options.Creator != nil {
		if options.GameInvite != nil {
			return nil, 0, errActivityUnavailable
		}
		return s.creatorRequest(ctx, scope, method, path, query, body, options)
	}
	return s.requestForScope(ctx, scope, method, path, query, body, options)
}

func (options RequestOptions) withHeaders(rc *rest.Client) *rest.Client {
	if len(options.Context) > 0 && string(options.Context) != "null" {
		rc = rc.WithHeader("X-Context-Properties", base64.StdEncoding.EncodeToString(options.Context))
	}
	if options.AuditLogReason != "" {
		rc = rc.WithHeader("X-Audit-Log-Reason", url.PathEscape(options.AuditLogReason))
	}
	if options.Captcha != nil {
		rc = rc.WithCaptcha(*options.Captcha)
	}
	return rc
}
func (s *Session) requestForScope(ctx context.Context, scope requestScope, method, path string, query url.Values, body json.RawMessage, options RequestOptions) (json.RawMessage, int, error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stop := context.AfterFunc(scope.login, cancel)
	defer stop()
	if !s.requestCurrent(scope) {
		return nil, 0, context.Canceled
	}
	rc := s.rest.WithHeader("Authorization", scope.token)
	if options.GameInvite != nil {
		return s.gameForumRequest(ctx, scope, rc, method, path, query, body, options)
	}
	if strings.HasPrefix(path, "/quests/") {
		var err error
		path, query, body, err = s.questDelivery(scope.userID, method, path, query, body, &options)
		if err != nil {
			return nil, 0, err
		}
	}
	if options.MFA != nil {
		token, err := scope.finishMFA(ctx, rc, method, path, options.MFA)
		if err != nil {
			return nil, 0, err
		}
		rc = rc.WithMFA(token)
	}
	rc = options.withHeaders(rc)
	if !s.requestCurrent(scope) {
		return nil, 0, context.Canceled
	}
	if options.Creator != nil && !s.creatorAllowed(scope, *options.Creator, path != rest.Endpoints.GuildApplications(options.Creator.Guild.String())) {
		return nil, 0, context.Canceled
	}
	var links func(json.RawMessage)
	if path == rest.Endpoints.FamilyCenterLinkedUsers() || method == http.MethodGet && path == rest.Endpoints.FamilyCenterTeenActivityMe() {
		links = scope.st.BeginFamilyLinks(method != http.MethodGet)
	}
	applyUser := scope.beginAccountRequest(method, path)
	library := scope.beginLibraryRequest(method, path, query)
	quest := scope.beginQuestRequest(method, path, query)
	raw, status, err := rc.DoWithStatus(ctx, method, path, query, body)
	if library != nil {
		raw, err = s.libraryResponse(scope, library, raw, err)
		return raw, status, err
	}
	if !s.requestCurrent(scope) {
		if links != nil {
			links(nil)
		}
		return nil, 0, context.Canceled
	}
	if links != nil {
		links(familyLinkResponse(method, raw, err))
	}
	if err != nil {
		return raw, status, err
	}
	if quest != nil {
		quest(raw)
	}
	if method == http.MethodPost && (path == "/users/@me/disable" || path == "/users/@me/delete") {
		action := "disable"
		if path == "/users/@me/delete" {
			action = "delete"
		}
		s.mu.Lock()
		if s.requestCurrentLocked(scope) {
			s.completedRemoval = &accountRemovalConfirmation{scope, action}
		}
		s.mu.Unlock()
	}
	totpResponse := method == http.MethodPost && (path == "/users/@me/mfa/totp/enable" || path == "/users/@me/mfa/totp/disable")
	if applyUser != nil || totpResponse {
		raw, err = s.accountResponse(scope, raw, applyUser)
	}
	return raw, status, err
}

func (scope requestScope) finishMFA(ctx context.Context, rc *rest.Client, method, path string, proof *rest.MFAVerification) (string, error) {
	var factorsCurrent func() bool
	if method != http.MethodGet && (strings.HasPrefix(path, "/users/@me/mfa/") || path == rest.Endpoints.MFASendVerificationKey()) {
		factorsCurrent = scope.st.BeginFactorChange()
	}
	token, err := rc.FinishMFA(ctx, proof)
	if err != nil {
		return "", &MFAError{err}
	}
	if token == "" {
		return "", &MFAError{errors.New("the server did not return an MFA authorization")}
	}
	if factorsCurrent != nil && !factorsCurrent() {
		return "", context.Canceled
	}
	return token, nil
}

func (scope requestScope) beginAccountRequest(method, path string) func(json.RawMessage) (json.RawMessage, error) {
	if path == "/users/@me" && (method == http.MethodPatch || method == http.MethodGet) {
		return scope.st.BeginAccountUpdate()
	}
	return nil
}

func (scope requestScope) beginLibraryRequest(method, path string, query url.Values) func(json.RawMessage, error) bool {
	if method == http.MethodGet && path == rest.Endpoints.Library() {
		if len(query) != 0 {
			codes := query["country_code"]
			if len(query) != 1 || len(codes) != 1 || codes[0] == "" {
				return nil
			}
			raw, ok := scope.st.ReadyField("country_code")
			var country string
			if !ok || json.Unmarshal(raw, &country) != nil || country != codes[0] {
				return nil
			}
		}
		return scope.st.BeginLibraryFetch()
	}
	route, ok := strings.CutPrefix(path, rest.Endpoints.Library()+"/")
	if method != http.MethodPatch || !ok {
		return nil
	}
	app, branch, ok := strings.Cut(route, "/")
	if !ok || app == "" || branch == "" || strings.Contains(branch, "/") {
		return nil
	}
	return scope.st.BeginLibraryPatch(app, branch)
}

func (s *Session) libraryResponse(scope requestScope, apply func(json.RawMessage, error) bool, raw json.RawMessage, err error) (json.RawMessage, error) {
	s.mu.Lock()
	current := scope.generation == s.loginGeneration && s.requestCurrentLocked(scope)
	changed := current && apply(raw, err)
	s.mu.Unlock()
	if !current {
		return nil, context.Canceled
	}
	if changed {
		s.bus.Publish(localActivityTopic, nil)
	}
	return raw, err
}

func familyLinkResponse(method string, raw json.RawMessage, err error) json.RawMessage {
	if err != nil {
		return nil
	}
	if method == http.MethodPatch || method == http.MethodDelete {
		return raw
	}
	var response struct {
		Links json.RawMessage `json:"linked_users"`
	}
	if json.Unmarshal(raw, &response) != nil {
		return nil
	}
	return response.Links
}

func (s *Session) accountResponse(scope requestScope, raw json.RawMessage, applyUser func(json.RawMessage) (json.RawMessage, error)) (json.RawMessage, error) {
	var me types.User
	if applyUser != nil {
		if err := json.Unmarshal(raw, &me); err != nil {
			return nil, err
		}
	} else {
		var ok bool
		me, ok = scope.st.Me()
		if !ok {
			return nil, ErrNotLoggedIn
		}
	}
	var rotated string
	if bytes.Contains(raw, []byte(`"token"`)) || (applyUser != nil && bytes.Contains(raw, []byte(`"date_of_birth"`))) {
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(raw, &fields); err != nil {
			return nil, err
		}
		if token, ok := fields["token"]; ok {
			if err := json.Unmarshal(token, &rotated); err != nil {
				return nil, errors.New("the server returned an invalid account credential")
			}
			delete(fields, "token")
		}
		delete(fields, "date_of_birth")
		var err error
		raw, err = json.Marshal(fields)
		if err != nil {
			return nil, err
		}
	}
	if me.ID.String() != scope.userID {
		if rotated != "" {
			return nil, errAccountChanged
		}
		return raw, nil
	}
	var credentialErr error
	if rotated != "" {
		credentialErr = s.rotateAccountCredential(scope, me, rotated)
		if errors.Is(credentialErr, context.Canceled) {
			return nil, credentialErr
		}
		if rotated != scope.token {
			s.bus.Publish(TopicCredentialChanged, nil)
		}
	}
	if applyUser != nil {
		var err error
		raw, err = applyUser(raw)
		if err != nil {
			return nil, err
		}
		s.refreshDelegation()
		s.bus.Publish(localActivityTopic, nil)
	}
	return raw, credentialErr
}

func (s *Session) rotateAccountCredential(scope requestScope, me types.User, token string) error {
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	s.mu.Lock()
	if !s.requestCurrentLocked(scope) {
		s.mu.Unlock()
		return context.Canceled
	}
	previous := s.savedToken
	s.mu.Unlock()

	book, saveErr := s.readAccounts()
	if saveErr == nil {
		i := book.index(scope.userID)
		switch {
		case book.legacy == previous && book.legacy != "":
			book = accountBook{Selected: scope.userID, Users: []savedLogin{{SavedAccount: SavedAccount{
				ID: scope.userID, Username: me.Username, Discriminator: me.Discriminator, Avatar: me.Avatar,
			}, Token: token}}}
		case i >= 0 && book.Users[i].Token == previous:
			book.Users[i] = savedLogin{SavedAccount: SavedAccount{
				ID: scope.userID, Username: me.Username, Discriminator: me.Discriminator, Avatar: me.Avatar,
			}, Token: token}
		default:
			saveErr = errAccountChanged
		}
		if saveErr == nil {
			saveErr = s.writeAccounts(book)
		}
	}

	s.mu.Lock()
	if !s.requestCurrentLocked(scope) {
		s.mu.Unlock()
		return context.Canceled
	}
	if s.token != token {
		s.retireAuthorizationsLocked()
		s.token = token
	}
	if saveErr == nil {
		s.savedToken = token
	}
	s.id.SetAuthToken(token)
	s.http.SetToken(token)
	scope.conn.SetAuthToken(token)
	s.mu.Unlock()
	if saveErr != nil {
		return fmt.Errorf("your account changed, but the updated sign-in could not be saved: %w", saveErr)
	}
	return nil
}
