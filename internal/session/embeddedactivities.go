package session

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/sdk/snowflake"
)

const whiteboardApplicationID snowflake.ID = 1070087967294631976

var ErrActivityApplicationMismatch = errors.New("activity application does not match")

func (s *Session) VerifyEmbeddedActivityToken(ctx context.Context, accountID snowflake.ID, leaseID, token string, testMode bool) (json.RawMessage, error) {
	if token == "" || len(token) > 8192 || strings.ContainsAny(token, "\r\n") {
		return nil, errors.New("invalid activity credential")
	}
	request, err := s.activityRequest(ctx, accountID, leaseID)
	if err != nil {
		return nil, err
	}
	defer request.cancel()
	lease := request.lease
	s.mu.Lock()
	if !s.activityRequestCurrentLocked(request) || lease.stopOAuth != nil {
		s.mu.Unlock()
		return nil, context.Canceled
	}
	lease.stopOAuth = s.WatchOAuthToken(token, lease.cancel)
	s.mu.Unlock()

	var grant activityGrant
	raw, err := request.rest.EmbeddedActivityAuthorization(request.ctx, token)
	if err != nil {
		err = errors.New("activity credential could not be verified")
	} else {
		raw, grant, err = validateActivityAuthorization(raw, accountID, lease.applicationID, time.Now())
	}
	if err == nil && testMode && s.activityRequestCurrent(request) {
		err = verifyBoardDeveloper(request.ctx, request.rest)
		grant.testMode = err == nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.activityRequestCurrentLocked(request) || s.activityLeaseLocked(accountID, leaseID) != lease || err == nil && !time.Now().Before(grant.expires) {
		err = context.Canceled
	}
	if err != nil {
		lease.stopOAuth()
		lease.stopOAuth = nil
		return nil, err
	}
	lease.grant = grant
	return raw, nil
}

type activityGrant struct {
	name     string
	expires  time.Time
	testMode bool
}

func validateActivityAuthorization(raw json.RawMessage, accountID, applicationID snowflake.ID, now time.Time) (json.RawMessage, activityGrant, error) {
	var result struct {
		Application struct {
			ID          snowflake.ID `json:"id"`
			Name        string       `json:"name"`
			Description *string      `json:"description"`
			Icon        *string      `json:"icon,omitempty"`
			RPCOrigins  []string     `json:"rpc_origins,omitempty"`
		} `json:"application"`
		User struct {
			ID            snowflake.ID `json:"id"`
			Username      string       `json:"username"`
			Discriminator string       `json:"discriminator"`
			PublicFlags   *int         `json:"public_flags"`
			Avatar        *string      `json:"avatar,omitempty"`
			GlobalName    *string      `json:"global_name,omitempty"`
		} `json:"user"`
		Scopes  []string `json:"scopes"`
		Expires string   `json:"expires"`
	}
	if err := json.Unmarshal(raw, &result); err != nil {
		return nil, activityGrant{}, errors.New("invalid activity authorization response")
	}
	if result.Application.ID != applicationID {
		return nil, activityGrant{}, ErrActivityApplicationMismatch
	}
	if result.User.ID != accountID || accountID == 0 {
		return nil, activityGrant{}, errors.New("activity account does not match")
	}
	expires, err := time.Parse(time.RFC3339Nano, result.Expires)
	if err != nil || !expires.After(now) || result.User.Username == "" || result.User.Discriminator == "" || result.User.PublicFlags == nil || result.Application.Name == "" || result.Application.Description == nil {
		return nil, activityGrant{}, errors.New("invalid or expired activity authorization")
	}
	for _, scope := range []string{"identify", "rpc.activities.write", "guilds.members.read", "applications.commands", "guilds"} {
		if !slices.Contains(result.Scopes, scope) {
			return nil, activityGrant{}, errors.New("activity authorization is missing a required scope")
		}
	}
	public, err := json.Marshal(result)
	return public, activityGrant{name: result.Application.Name, expires: expires}, err
}

func (s *Session) EmbeddedActivityQuest(account snowflake.ID, leaseID string, quest snowflake.ID) (state.ActivityQuestInfo, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	lease := s.activityLeaseLocked(account, leaseID)
	if lease == nil || !time.Now().Before(lease.grant.expires) {
		return state.ActivityQuestInfo{}, ErrNotLoggedIn
	}
	return s.st.ActivityQuest(account, lease.applicationID, quest), nil
}

func (s *Session) SetEmbeddedActivity(ctx context.Context, accountID snowflake.ID, leaseID string, input json.RawMessage) (json.RawMessage, error) {
	request, err := s.activityRequest(ctx, accountID, leaseID)
	if err != nil {
		return nil, err
	}
	defer request.cancel()
	applicationID, lease := request.lease.applicationID, request.lease
	var activity map[string]any
	if len(input) > 16384 || json.Unmarshal(input, &activity) != nil {
		return nil, errors.New("invalid activity")
	}
	s.mu.Lock()
	if !s.activityRequestCurrentLocked(request) {
		s.mu.Unlock()
		return nil, context.Canceled
	}
	state := &s.embeddedActivities
	if activity == nil {
		if state.activities[applicationID].owner == lease {
			delete(state.activities, applicationID)
		}
		if state.revisions[applicationID].owner == lease {
			delete(state.revisions, applicationID)
		}
		s.mu.Unlock()
		s.bus.Publish(localActivityTopic, nil)
		return json.RawMessage("null"), nil
	}
	state.nextRevision++
	revision := state.nextRevision
	state.revisions[applicationID] = embeddedActivityRevision{owner: lease, revision: revision}
	s.mu.Unlock()
	appRaw, err := request.rest.Do(request.ctx, http.MethodGet, "/applications/"+applicationID.String()+"/public", nil, nil)
	if err != nil {
		return nil, err
	}
	var app struct {
		ID   snowflake.ID `json:"id"`
		Name string       `json:"name"`
	}
	if json.Unmarshal(appRaw, &app) != nil || app.ID != applicationID || app.Name == "" {
		return nil, errors.New("invalid activity application response")
	}
	activity["application_id"], activity["name"], activity["platform"] = applicationID.String(), app.Name, "embedded"
	if kind, ok := activity["type"].(float64); !ok || kind != 0 {
		return nil, errors.New("invalid activity type")
	}
	if assets, ok := activity["assets"].(map[string]any); ok {
		if err := resolveActivityAssets(request.ctx, request.rest, applicationID, assets); err != nil {
			return nil, err
		}
	}
	raw, err := json.Marshal(activity)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	state = &s.embeddedActivities
	if !s.activityRequestCurrentLocked(request) || state.revisions[applicationID] != (embeddedActivityRevision{owner: lease, revision: revision}) {
		s.mu.Unlock()
		return nil, context.Canceled
	}
	state.activities[applicationID] = embeddedActivityPublication{owner: lease, activity: activity}
	s.mu.Unlock()
	s.bus.Publish(localActivityTopic, nil)
	return raw, nil
}

func resolveActivityAssets(ctx context.Context, rc *rest.Client, applicationID snowflake.ID, assets map[string]any) error {
	raw, err := rc.Do(ctx, http.MethodGet, "/oauth2/applications/"+applicationID.String()+"/assets", nil, nil)
	if err != nil {
		return err
	}
	var available []struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	if err := json.Unmarshal(raw, &available); err != nil {
		return errors.New("invalid activity assets")
	}
	for _, field := range []string{"large_image", "small_image", "invite_cover_image"} {
		value, ok := assets[field].(string)
		if !ok {
			continue
		}
		found := false
		for _, asset := range available {
			if asset.ID == value || asset.Name == value {
				assets[field] = asset.ID
				found = true
				break
			}
		}
		if !found {
			delete(assets, field)
		}
	}
	return nil
}
