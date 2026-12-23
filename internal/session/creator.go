package session

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

type CreatorScope struct {
	Account snowflake.ID `json:"account"`
	Guild   snowflake.ID `json:"guild"`
	Session string       `json:"session"`
}

var errCreator = errors.New("server monetization unavailable")

func (s *Session) creatorAllowed(scope requestScope, actor CreatorScope, owner bool) bool {
	s.mu.Lock()
	live := s.requestCurrentLocked(scope) && s.activeActivitySessionLocked(actor.Account, actor.Session)
	s.mu.Unlock()
	return live && scope.st.CreatorAccess(actor.Guild, actor.Account, owner)
}

type creatorTeam struct {
	ID     snowflake.ID `json:"id"`
	Name   string       `json:"name"`
	Owner  snowflake.ID `json:"owner_user_id,omitempty"`
	Payout *int         `json:"payout_account_status"`
}

type creatorApplication struct {
	ID    snowflake.ID `json:"id"`
	Guild snowflake.ID `json:"guild_id"`
	Type  int          `json:"type"`
	Team  *creatorTeam `json:"team,omitempty"`
}

func creatorApplications(raw json.RawMessage, guild snowflake.ID) ([]creatorApplication, error) {
	var apps []creatorApplication
	if json.Unmarshal(raw, &apps) != nil || apps == nil || len(apps) > 1 {
		return nil, errCreator
	}
	for _, app := range apps {
		if app.ID == 0 || app.Guild != guild || app.Type != 4 || app.Team != nil && app.Team.ID == 0 {
			return nil, errCreator
		}
	}
	return apps, nil
}

func creatorTeams(raw json.RawMessage) (json.RawMessage, error) {
	var teams []struct {
		creatorTeam
		Members []struct {
			Role string `json:"role"`
			User struct {
				ID snowflake.ID `json:"id"`
			} `json:"user"`
		} `json:"members"`
	}
	if json.Unmarshal(raw, &teams) != nil || teams == nil {
		return nil, errCreator
	}
	return json.Marshal(teams)
}

func (s *Session) checkCreatorApplication(ctx context.Context, scope requestScope, actor CreatorScope, method, path string, query url.Values) error {
	apps := rest.Endpoints.GuildApplications(actor.Guild.String())
	raw, _, err := s.requestForScope(ctx, scope, http.MethodGet, apps, query, nil, RequestOptions{Creator: &actor})
	if err != nil {
		return err
	}
	list, err := creatorApplications(raw, actor.Guild)
	if err != nil || len(list) != 1 {
		return errCreator
	}
	id := list[0].ID.String()
	if method == http.MethodGet && path != rest.Endpoints.PaymentPayoutGroups(id) || method == http.MethodPost && path != rest.Endpoints.ApplicationOwnerTransfer(id) {
		return errCreator
	}
	return nil
}

func (s *Session) creatorRequest(ctx context.Context, scope requestScope, method, path string, query url.Values, body json.RawMessage, options RequestOptions) (json.RawMessage, int, error) {
	actor := *options.Creator
	gid := actor.Guild.String()
	apps := rest.Endpoints.GuildApplications(gid)
	owner := path != apps
	if !s.creatorAllowed(scope, actor, owner) {
		return nil, 0, errCreator
	}
	appsQuery := url.Values{"type": {"4"}, "include_team": {"true"}}
	requiresApp := false
	switch method {
	case http.MethodGet:
		if len(body) != 0 {
			return nil, 0, errCreator
		}
		switch path {
		case apps:
			query = appsQuery
		case rest.Endpoints.Teams():
			query = url.Values{"include_payout_account_status": {"true"}}
		default:
			requiresApp = true
			group := query.Get("grouping_type")
			if group != "guild_product" && group != "server_role_subscription" || !strings.HasSuffix(path, "/payment-payout-groups") {
				return nil, 0, errCreator
			}
			query = url.Values{"grouping_type": {group}}
		}
	case http.MethodPost:
		var input struct {
			Team  snowflake.ID `json:"team_id,omitempty"`
			Guild snowflake.ID `json:"guild_id,omitempty"`
			Type  int          `json:"type,omitempty"`
			Name  string       `json:"name,omitempty"`
		}
		if len(query) != 0 || json.Unmarshal(body, &input) != nil || input.Team == 0 && path != rest.Endpoints.CreatorMonetizationOwnershipTransferOnboard(gid) {
			return nil, 0, errCreator
		}
		if path != rest.Endpoints.Applications() && (input.Guild != 0 || input.Name != "" || input.Type != 0) {
			return nil, 0, errCreator
		}
		switch path {
		case rest.Endpoints.Applications():
			if input.Guild != actor.Guild || input.Name != "guildcr"+gid || input.Type != 4 {
				return nil, 0, errCreator
			}
			body, _ = json.Marshal(input)
		case rest.Endpoints.CreatorMonetizationOwnershipTransferOnboard(gid):
			g, _ := scope.st.Guild(actor.Guild)
			if !slices.Contains(g.Features, "CREATOR_MONETIZABLE_PENDING_NEW_OWNER_ONBOARDING") || input.Team == 0 && slices.Contains(g.Features, "ROLE_SUBSCRIPTIONS_ENABLED") {
				return nil, 0, errCreator
			}
			body, _ = json.Marshal(input)
		default:
			requiresApp = true
			if !strings.HasSuffix(path, "/transfer") {
				return nil, 0, errCreator
			}
			body, _ = json.Marshal(input)
		}
	default:
		return nil, 0, errCreator
	}
	if requiresApp {
		if err := s.checkCreatorApplication(ctx, scope, actor, method, path, appsQuery); err != nil {
			return nil, 0, err
		}
	}
	raw, status, err := s.requestForScope(ctx, scope, method, path, query, body, options)
	if err != nil || method == http.MethodPost {
		return nil, status, err
	}
	if !s.creatorAllowed(scope, actor, owner) {
		return nil, 0, context.Canceled
	}
	raw, err = creatorResponse(actor.Guild, path, raw)
	return raw, status, err
}

func creatorResponse(guild snowflake.ID, path string, raw json.RawMessage) (json.RawMessage, error) {
	switch path {
	case rest.Endpoints.GuildApplications(guild.String()):
		list, err := creatorApplications(raw, guild)
		if err != nil {
			return nil, err
		}
		return json.Marshal(list)
	case rest.Endpoints.Teams():
		return creatorTeams(raw)
	default:
		return raw, nil
	}
}
