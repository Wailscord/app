package session

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	activityPrimaryEntry  = 4
	activityAppHandler    = 1
	activityLaunchHandler = 2

	activityGuildContext   = 0
	activityBotDMContext   = 1
	activityPrivateContext = 2
	activityGuildInstall   = 0
	activityUserInstall    = 1
)

var errActivityCommand = errors.New("activity launch command unavailable")

func sendChannelActivity(ctx context.Context, rc *rest.Client, st *state.State, account snowflake.ID, sessionID string, application snowflake.ID, target ChannelActivityTarget, nonce string, valid func() bool) error {
	if account == 0 || sessionID == "" || application == 0 || target.ChannelID == 0 {
		return errActivityCommand
	}
	if target.InstanceID != "" {
		body, err := json.Marshal(struct {
			SessionID string       `json:"session_id"`
			GuildID   snowflake.ID `json:"guild_id,omitzero"`
		}{sessionID, target.GuildID})
		if err != nil {
			return errActivityCommand
		}
		path := rest.Endpoints.ActivityChannelLaunch(target.ChannelID.String(), application.String())
		if ctx.Err() != nil || !valid() {
			return context.Canceled
		}
		if _, err := rc.Do(ctx, http.MethodPost, path, nil, body); err != nil {
			return errors.New("could not join activity")
		}
		return nil
	}
	if nonce == "" {
		return errActivityCommand
	}
	cmd, err := channelActivityCommand(ctx, rc, st, account, application, target, valid)
	if err != nil {
		return err
	}
	data, err := json.Marshal(struct {
		activityCommandData
		Options [0]struct{} `json:"options"`
	}{activityCommandData: cmd.activityCommandData})
	if err != nil {
		return errActivityCommand
	}
	if ctx.Err() != nil || !valid() {
		return context.Canceled
	}
	_, err = rc.RunApplicationCommand(ctx, rest.ApplicationCommandParams{
		ApplicationID: application, GuildID: target.GuildID, ChannelID: target.ChannelID,
		SessionID: sessionID, Nonce: nonce, Data: data,
	})
	if err != nil {
		return errors.New("could not start activity")
	}
	return nil
}

type activityCommandData struct {
	Version snowflake.ID `json:"version"`
	ID      snowflake.ID `json:"id"`
	Name    string       `json:"name"`
	Type    int          `json:"type"`
	GuildID snowflake.ID `json:"guild_id,omitzero"`
}

type activityCommand struct {
	activityCommandData
	ApplicationID snowflake.ID              `json:"application_id"`
	Handler       int                       `json:"handler"`
	Contexts      []int                     `json:"contexts"`
	InstallTypes  []int                     `json:"integration_types"`
	DMAllowed     *bool                     `json:"dm_permission"`
	NSFW          bool                      `json:"nsfw"`
	Default       *string                   `json:"default_member_permissions"`
	Permissions   *activityCommandOverrides `json:"permissions"`
}

type activityCommandApp struct {
	ID    snowflake.ID `json:"id"`
	BotID snowflake.ID `json:"bot_id"`
	Bot   struct {
		ID snowflake.ID `json:"id"`
	} `json:"bot"`
	InstallTypes map[string]*struct{}      `json:"integration_types_config"`
	Permissions  *activityCommandOverrides `json:"permissions"`
}

type activityCommandOverrides struct {
	User     *bool                  `json:"user"`
	Roles    map[snowflake.ID]*bool `json:"roles"`
	Channels map[snowflake.ID]*bool `json:"channels"`
}

type activityCommandRecord struct {
	app *activityCommandApp
	cmd *activityCommand
}

func channelActivityCommand(ctx context.Context, rc *rest.Client, st *state.State, account, application snowflake.ID, target ChannelActivityTarget, valid func() bool) (*activityCommand, error) {
	load := func(scope rest.CommandIndexTarget) (activityCommandRecord, error) {
		if ctx.Err() != nil || !valid() {
			return activityCommandRecord{}, context.Canceled
		}
		raw, err := rc.ApplicationCommandIndex(ctx, scope)
		if err != nil {
			return activityCommandRecord{}, errActivityCommand
		}
		return activityPrimaryRecord(raw, application)
	}
	public, err := load(rest.CommandIndexTarget{ApplicationID: application})
	if err != nil {
		return nil, err
	}
	cmd := public.cmd
	if public.app == nil || cmd == nil || cmd.ID == 0 || cmd.Version == 0 || strings.TrimSpace(cmd.Name) == "" ||
		(cmd.Handler != activityAppHandler && cmd.Handler != activityLaunchHandler) {
		return nil, errActivityCommand
	}
	bot := cmp.Or(public.app.BotID, public.app.Bot.ID)
	location := activityCommandContext(st, account, target, bot)
	if location < 0 || !cmd.supports(location, target.GuildID) {
		return nil, errActivityCommand
	}
	guild := location != activityPrivateContext && (cmd.InstallTypes == nil || slices.Contains(cmd.InstallTypes, activityGuildInstall))
	user := cmd.GuildID == 0 && slices.Contains(cmd.InstallTypes, activityUserInstall)
	if !guild && !user || target.BotID != 0 && (!user || !slices.Contains(cmd.Contexts, activityBotDMContext)) {
		return nil, errActivityCommand
	}

	var local, personal activityCommandRecord
	if location != activityPrivateContext {
		scope := rest.CommandIndexTarget{GuildID: target.GuildID}
		if location == activityBotDMContext {
			scope.ChannelID = target.ChannelID
		}
		local, err = load(scope)
		if err != nil {
			return nil, err
		}
	}
	if user {
		personal, err = load(rest.CommandIndexTarget{})
		if err != nil {
			return nil, err
		}
	}
	if location != activityCommandContext(st, account, target, bot) {
		return nil, errActivityCommand
	}
	if local.app == nil && personal.app == nil {
		if !user || cmd.Handler != activityLaunchHandler || public.app.InstallTypes != nil && public.app.InstallTypes["1"] == nil {
			return nil, errActivityCommand
		}
	} else {
		guild = guild && local.matches(cmd, location, activityGuildInstall)
		user = user && personal.matches(cmd, location, activityUserInstall)
		if !guild && !user {
			return nil, errActivityCommand
		}
		if user {
			return cmd, nil
		}
	}
	if location == activityGuildContext && !activityGuildCommandAllowed(st, account, target, public, local) {
		return nil, errActivityCommand
	}
	return cmd, nil
}

func activityPrimaryRecord(raw json.RawMessage, application snowflake.ID) (activityCommandRecord, error) {
	var index struct {
		Apps     []activityCommandApp `json:"applications"`
		Commands []activityCommand    `json:"application_commands"`
	}
	if json.Unmarshal(raw, &index) != nil || index.Apps == nil || index.Commands == nil {
		return activityCommandRecord{}, errActivityCommand
	}
	var result activityCommandRecord
	for i := range index.Apps {
		if index.Apps[i].ID == application {
			if result.app != nil {
				return activityCommandRecord{}, errActivityCommand
			}
			result.app = &index.Apps[i]
		}
	}
	for i := range index.Commands {
		command := &index.Commands[i]
		if command.ApplicationID == application && command.Type == activityPrimaryEntry {
			if result.app == nil || result.cmd != nil {
				return activityCommandRecord{}, errActivityCommand
			}
			result.cmd = command
		}
	}
	return result, nil
}

func activityCommandContext(st *state.State, account snowflake.ID, target ChannelActivityTarget, bot snowflake.ID) int {
	ch, ok := st.ChannelScope(target.ChannelID)
	if !ok || ch.AccountID != account || ch.GuildID != target.GuildID || ch.ViewDenied || ch.PendingRequest || ch.ParticipationDenied {
		return -1
	}
	if ch.GuildID != 0 && target.BotID == 0 {
		switch ch.Type {
		case types.ChannelGuildText, types.ChannelGuildSpace, types.ChannelGuildVoice:
			return activityGuildContext
		}
	}
	if ch.GuildID == 0 && (ch.Type == types.ChannelDM || ch.Type == types.ChannelGroupDM) {
		if ch.BotDM && bot != 0 && slices.Contains(ch.Recipients, bot) && (target.BotID == 0 || target.BotID == bot) {
			return activityBotDMContext
		}
		if target.BotID == 0 {
			return activityPrivateContext
		}
	}
	return -1
}

func (cmd *activityCommand) supports(location int, guild snowflake.ID) bool {
	if cmd.NSFW || cmd.GuildID != 0 && cmd.GuildID != guild {
		return false
	}
	if cmd.Contexts != nil {
		return slices.Contains(cmd.Contexts, location)
	}
	return location == activityGuildContext || location == activityBotDMContext && (cmd.DMAllowed == nil || *cmd.DMAllowed)
}

func (r activityCommandRecord) matches(cmd *activityCommand, location, install int) bool {
	return r.cmd != nil && r.cmd.activityCommandData == cmd.activityCommandData && r.cmd.Handler == cmd.Handler &&
		r.cmd.supports(location, cmd.GuildID) && (install == activityGuildInstall && r.cmd.InstallTypes == nil || slices.Contains(r.cmd.InstallTypes, install))
}

func activityGuildCommandAllowed(st *state.State, account snowflake.ID, target ChannelActivityTarget, public, local activityCommandRecord) bool {
	grants := st.Permissions(target.GuildID, target.ChannelID, account)
	if grants.Has(types.PermAdministrator) {
		return true
	}
	if local.app != nil && !grants.Has(types.PermViewChannel|types.PermUseApplicationCommands|types.PermSendMessages) {
		return false
	}
	member, ok := st.Member(target.GuildID, account)
	if !ok || member.Pending {
		return false
	}
	var cmd, app *activityCommandOverrides
	required := public.cmd.Default
	if local.cmd != nil {
		cmd, app = local.cmd.Permissions, local.app.Permissions
		required = cmp.Or(local.cmd.Default, required)
	}
	channel := cmp.Or(cmd.channel(target), public.cmd.Permissions.channel(target), app.channel(target), public.app.Permissions.channel(target))
	if channel != nil && !*channel {
		return false
	}
	override := func(local, fallback *activityCommandOverrides) *bool {
		return cmp.Or(local.member(target.GuildID, member.Roles), fallback.member(target.GuildID, member.Roles))
	}
	if allow := override(cmd, public.cmd.Permissions); allow != nil {
		return *allow
	}
	if allow := override(app, public.app.Permissions); allow != nil && !*allow {
		return false
	}
	if required == nil {
		return true
	}
	mask, err := strconv.ParseUint(*required, 10, 64)
	return len(*required) <= 20 && err == nil && mask != 0 && grants.Has(types.Permissions(mask))
}

func (p *activityCommandOverrides) channel(target ChannelActivityTarget) *bool {
	if p == nil {
		return nil
	}
	return cmp.Or(p.Channels[target.ChannelID], p.Channels[target.GuildID-1])
}

func (p *activityCommandOverrides) member(guild snowflake.ID, roles []snowflake.ID) *bool {
	if p == nil {
		return nil
	}
	if p.User != nil {
		return p.User
	}
	fallback := p.Roles[guild]
	for _, id := range roles {
		if allow := p.Roles[id]; id != guild && allow != nil {
			if *allow {
				return allow
			}
			fallback = allow
		}
	}
	return fallback
}
