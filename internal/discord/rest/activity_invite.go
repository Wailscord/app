package rest

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"time"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type ActivityInviteOptions struct {
	MaxAge    int  `json:"max_age"`
	MaxUses   int  `json:"max_uses"`
	Temporary bool `json:"temporary"`
}

var activityInviteCode = regexp.MustCompile(`^[\w-]{1,128}$`)

func (c *Client) CreateActivityInvite(ctx context.Context, application, guild, channel snowflake.ID, opts ActivityInviteOptions) (string, error) {
	return c.createActivityInvite(ctx, application, guild, channel, &opts, "")
}

const (
	friendInviteLocation = "RPC_ACTIVITY_INVITE_USER"
	roomInviteLocation   = "Context Menu"
	activityInviteURL    = "https://discord.gg/"
)

func (c *Client) CreateActivityRoomLink(ctx context.Context, application, guild, channel snowflake.ID, opts ActivityInviteOptions) (string, error) {
	return c.createActivityInvite(ctx, application, guild, channel, &opts, roomInviteLocation)
}

func (c *Client) ShareActivityRoomLink(ctx context.Context, account, application, guild, channel, destination snowflake.ID, check func() error) error {
	if account == 0 || application == 0 || guild == 0 || channel == 0 || destination == 0 || check == nil {
		return errors.New("invalid activity invitation")
	}
	if err := check(); err != nil {
		return err
	}
	code, err := c.createActivityInvite(ctx, application, guild, channel, nil, roomInviteLocation)
	if err != nil {
		return err
	}
	return c.sendActivityShare(ctx, account, destination, activityInviteURL+code, nil, roomInviteLocation, check)
}

func (c *Client) createActivityInvite(ctx context.Context, application, guild, channel snowflake.ID, opts *ActivityInviteOptions, location string) (string, error) {
	if opts != nil && (application == 0 || guild == 0 || channel == 0 || opts.MaxAge < 0 || opts.MaxAge > 604800 || opts.MaxUses < 0 || opts.MaxUses > 100) {
		return "", errors.New("invalid activity invitation")
	}
	body := struct {
		*ActivityInviteOptions
		TargetType        int          `json:"target_type"`
		TargetApplication snowflake.ID `json:"target_application_id"`
	}{opts, 2, application}
	cl := call{method: http.MethodPost, path: Endpoints.InstantInvites(channel.String()), body: body, omitTrace: true}
	if location != "" {
		cl.context = Location(location)
	}
	raw, err := c.raw(ctx, cl)
	if err != nil {
		return "", errors.New("could not create the activity invitation")
	}
	var result struct {
		Code       string                    `json:"code"`
		Type       int                       `json:"type"`
		TargetType int                       `json:"target_type"`
		GuildID    snowflake.ID              `json:"guild_id"`
		Guild      struct{ ID snowflake.ID } `json:"guild"`
		Channel    struct {
			ID      snowflake.ID
			Type    int
			GuildID snowflake.ID `json:"guild_id"`
		} `json:"channel"`
		Target  struct{ ID snowflake.ID } `json:"target_application"`
		Expires *time.Time                `json:"expires_at"`
	}
	if json.Unmarshal(raw, &result) != nil || result.TargetType != 2 || result.Target.ID != application ||
		result.Channel.ID != channel || result.Channel.GuildID != 0 && result.Channel.GuildID != guild ||
		guild == 0 && (result.Type != 1 || result.Channel.Type != types.ChannelGroupDM) ||
		guild != 0 && (result.Type != 0 || result.GuildID == 0 && result.Guild.ID == 0) ||
		result.GuildID != 0 && result.GuildID != guild || result.Guild.ID != 0 && result.Guild.ID != guild ||
		result.Expires != nil && !time.Now().Before(*result.Expires) || !activityInviteCode.MatchString(result.Code) {
		return "", errors.New("unexpected activity invitation from Discord")
	}
	return result.Code, nil
}

func (c *Client) InviteActivityFriend(ctx context.Context, account, application, guild, channel, friend snowflake.ID, prefix string, check func(*types.Channel) error) error {
	if account == 0 || application == 0 || channel == 0 || friend == 0 || friend == account {
		return errors.New("invalid activity invitation")
	}
	if err := check(nil); err != nil {
		return err
	}
	code, err := c.createActivityInvite(ctx, application, guild, channel, nil, friendInviteLocation)
	if err != nil {
		return err
	}
	if err := check(nil); err != nil {
		return err
	}
	raw, err := c.createDM(ctx, []snowflake.ID{friend}, call{omitTrace: true})
	var dm types.Channel
	if err != nil || json.Unmarshal(raw, &dm) != nil || dm.ID == 0 || dm.ID == channel || dm.Type != types.ChannelDM {
		return errors.New("could not confirm friend conversation")
	}
	message := activityInviteURL + code
	if prefix != "" {
		message = prefix + "\n" + message
	}
	return c.sendActivityShare(ctx, account, dm.ID, message, nil, friendInviteLocation, func() error { return check(&dm) })
}
