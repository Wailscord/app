package app

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

type MainActivityConsent struct {
	ID          string             `json:"id"`
	Application consentApplication `json:"application"`
	UserInstall bool               `json:"userInstall"`
	Scopes      []string           `json:"scopes"`
	Disclosures []int              `json:"disclosures"`
}

type mainActivityDecision struct {
	id       string
	answer   chan bool
	answered bool
	kind     string
	mounted  time.Time
	invite   *mainActivityInvite
	share    *mainActivityShare
	image    *mainActivityImage
	purchase *mainActivityPurchase
	menu     *activityMenuChoice
	asset    *activityMenuImage
}

var mainActivityChallenge = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)

func activityOAuthQuery(raw json.RawMessage, id snowflake.ID, integration int) (url.Values, []string, error) {
	var request struct {
		ClientID  string   `json:"client_id"`
		Response  string   `json:"response_type"`
		Scope     []string `json:"scope"`
		State     string   `json:"state"`
		Prompt    string   `json:"prompt"`
		Challenge string   `json:"code_challenge"`
		Method    string   `json:"code_challenge_method"`
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&request) != nil || request.ClientID != id.String() || request.Response != "" && request.Response != "code" || request.Prompt != "" && request.Prompt != "none" || len(request.State) > 128 || !slices.Contains(request.Scope, "identify") {
		return nil, nil, errors.New("invalid activity authorization request")
	}
	for i, scope := range request.Scope {
		switch scope {
		case "identify", "rpc.activities.write", "guilds.members.read", "applications.commands", "guilds", relationshipScope, activityInviteScope:
		default:
			return nil, nil, errors.New("unsupported activity grant")
		}
		if slices.Contains(request.Scope[:i], scope) {
			return nil, nil, errors.New("duplicate activity grant")
		}
	}
	query := url.Values{"client_id": {id.String()}, "response_type": {"code"}, "scope": {strings.Join(request.Scope, " ")}, "integration_type": {strconv.Itoa(integration)}, "state": {rand.Text()}}
	if request.Challenge != "" || request.Method != "" {
		if request.Method != "S256" || !mainActivityChallenge.MatchString(request.Challenge) {
			return nil, nil, errors.New("invalid activity code challenge")
		}
		query.Set("code_challenge_method", request.Method)
		query.Set("code_challenge", request.Challenge)
	}
	return query, request.Scope, nil
}

func activityOAuthCode(location, state string) (string, error) {
	callback, err := url.Parse(location)
	if err != nil || callback.Scheme != "https" || callback.Host != "discord.com" || callback.User != nil || callback.EscapedPath() != "/oauth2/authorized" || callback.Fragment != "" {
		return "", errors.New("invalid activity callback")
	}
	values, err := url.ParseQuery(callback.RawQuery)
	code := values.Get("code")
	if err != nil || values.Has("error") || len(values["state"]) != 1 || state == "" || values.Get("state") != state || len(values["code"]) != 1 || code == "" || len(code) > 4096 {
		return "", errors.New("invalid activity authorization response")
	}
	return code, nil
}

func (h *mainActivityHost) authorize(args json.RawMessage) (string, error) {
	integration := 0
	if len(h.app.Integrations["1"]) != 0 && string(h.app.Integrations["1"]) != "null" {
		integration = 1
	}
	query, scopes, err := activityOAuthQuery(args, h.app.ID, integration)
	if err != nil {
		return "", err
	}
	if slices.Contains(scopes, activityInviteScope) && !h.location.joined() {
		return "", errors.New("activity invitations require a joined room")
	}
	if slices.Contains(scopes, relationshipScope) && !h.app.relationshipsAllowed() {
		return "", errors.New("relationship access is not available to this application")
	}
	ctx, cancel := context.WithTimeout(h.ctx, 2*time.Minute)
	defer cancel()
	raw, err := h.rest.GameRPCOAuth(ctx, http.MethodGet, query, nil)
	if err != nil {
		return "", err
	}
	application, err := readConsentApplication(raw, h.app.ID, h.account)
	if err != nil || !h.lease.valid() || !application.allowed(h.session.State(), h.account) {
		return "", errors.New("invalid activity consent identity")
	}
	path := "/applications/" + h.app.ID.String() + "/disclosures"
	raw, err = h.rest.Do(ctx, http.MethodGet, path, nil, nil)
	var disclosure struct {
		Disclosures []int `json:"disclosures"`
	}
	if err != nil || json.Unmarshal(raw, &disclosure) != nil || disclosure.Disclosures == nil || slices.ContainsFunc(disclosure.Disclosures, func(d int) bool { return d != 1 && d != 2 }) {
		return "", errors.New("invalid activity disclosures")
	}
	event := MainActivityEvent{Type: "authorize", Consent: &MainActivityConsent{
		ID: rand.Text(), Application: application, UserInstall: integration == 1, Scopes: scopes, Disclosures: disclosure.Disclosures,
	}}
	if !h.ask(ctx, event) || !h.lease.valid() || !application.allowed(h.session.State(), h.account) || paymentSDKDocumentValid(ctx, h.lease.document) != nil {
		return "", errors.New("activity authorization declined")
	}
	body, err := json.Marshal(struct {
		Permissions string          `json:"permissions"`
		Authorize   bool            `json:"authorize"`
		Integration int             `json:"integration_type"`
		Location    gameRPCLocation `json:"location_context"`
	}{"0", true, integration, gameRPCLocation{GuildID: "10000", ChannelID: "10000", ChannelType: 10000}})
	if err != nil {
		return "", err
	}
	raw, err = h.rest.GameRPCOAuth(ctx, http.MethodPost, query, body)
	var response struct {
		Location string `json:"location"`
	}
	if err != nil || json.Unmarshal(raw, &response) != nil || !h.lease.valid() {
		return "", errors.New("activity authorization failed")
	}
	code, err := activityOAuthCode(response.Location, query.Get("state"))
	if err != nil {
		return "", err
	}
	ack, err := json.Marshal(disclosure)
	if err != nil {
		return "", err
	}
	if _, err := h.rest.Do(ctx, http.MethodPost, path, nil, ack); err != nil || !h.lease.valid() {
		return "", errors.New("activity disclosure acknowledgement failed")
	}
	return code, nil
}

func (r *mainActivityRPC) reviewContext() (context.Context, context.CancelFunc) {
	deadline := time.Now().Add(5 * time.Minute)
	if r.expires.Before(deadline) {
		deadline = r.expires
	}
	return context.WithDeadline(r.host.ctx, deadline)
}

func (h *mainActivityHost) beginDecision(ctx context.Context, event MainActivityEvent) *mainActivityDecision {
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	if h.pending != nil || !h.bounds.Visible || h.bounds.PiP || !h.lease.valid() ||
		event.Type == "profile" && time.Now().Before(h.profileAfter) ||
		event.Type == "gameProfile" && time.Now().Before(h.gameProfileAfter) ||
		event.Type == "media" && time.Now().Before(h.mediaAfter) ||
		event.Menu != nil && time.Now().Before(h.menuAfter) ||
		(event.Type == "shareMoment" || event.Type == "shareContent") && time.Now().Before(h.momentAfter) ||
		h.view.layout(ctx, MainActivityBounds{PopOut: h.bounds.PopOut}) != nil {
		return nil
	}
	h.bounds.Visible = false
	h.clearToasts()
	id := event.RequestID
	if event.Consent != nil {
		id = event.Consent.ID
	}
	h.pending = &mainActivityDecision{id: id, kind: event.Type, answer: make(chan bool, 2)}
	if event.Type == "imageUpload" {
		h.pending.image = &mainActivityImage{ctx: ctx}
	}
	if event.Type == "menu" {
		h.pending.menu = &activityMenuChoice{selectable: event.Menu.selectable}
	} else if event.Menu != nil && event.Menu.image != nil {
		h.pending.asset = &activityMenuImage{url: event.Menu.image}
	}
	return h.pending
}

func (h *mainActivityHost) ask(ctx context.Context, event MainActivityEvent) bool {
	pending := h.beginDecision(ctx, event)
	return pending != nil && h.waitDecision(ctx, pending, event)
}

func (h *mainActivityHost) finishDecision() {
	h.layoutMu.Lock()
	switch h.pending.kind {
	case "shareMoment", "shareContent":
		h.momentAfter = time.Now().Add(time.Second)
	case "menu", "resourceMenu":
		h.menuAfter = time.Now().Add(time.Second)
	case "profile":
		if h.pending.mounted.IsZero() {
			h.profileAfter = time.Now().Add(time.Second)
		}
	case "media":
		if h.pending.mounted.IsZero() {
			h.mediaAfter = time.Now().Add(time.Second)
		}
	case "gameProfile":
		resolved := h.pending.mounted
		if resolved.IsZero() {
			resolved = time.Now()
		}
		h.gameProfileAfter = resolved.Add(time.Second)
	}
	h.pending = nil
	h.layoutMu.Unlock()
	if !h.notify("resume") {
		h.lease.revoke()
	}
}

func (h *mainActivityHost) waitDecision(ctx context.Context, pending *mainActivityDecision, event MainActivityEvent) bool {
	defer h.finishDecision()
	return h.present(ctx, pending, event)
}

func (h *mainActivityHost) present(ctx context.Context, pending *mainActivityDecision, event MainActivityEvent) bool {
	select {
	case h.events <- event:
	case <-ctx.Done():
		return false
	}
	select {
	case approved := <-pending.answer:
		return approved && ctx.Err() == nil
	case <-ctx.Done():
		return false
	}
}

func (d *mainActivityDecision) decide(id string, approved bool) error {
	if d == nil || d.id != id || d.answered || approved && (d.isViewer() || d.menu != nil || d.invite != nil ||
		d.image != nil || d.kind == "shareMoment" || d.kind == "purchase") {
		return errors.New("activity consent expired")
	}
	d.answered = true
	if d.invite != nil {
		d.invite.cancel()
	}
	if d.share != nil && d.share.cancel != nil {
		d.share.cancel()
	}
	if d.image != nil && d.image.cancel != nil {
		d.image.cancel()
	}
	if d.asset != nil && d.asset.cancel != nil {
		d.asset.cancel()
	}
	d.answer <- approved
	return nil
}

func (s *AppService) CompleteMainActivityConsent(ctx context.Context, id, requestID string, approved bool, document string) error {
	h, err := s.mainActivity(ctx, id, document)
	if err != nil {
		return err
	}
	h.layoutMu.Lock()
	defer h.layoutMu.Unlock()
	return h.pending.decide(requestID, approved)
}
