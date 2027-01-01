package app

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/session"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type MemberActivityReply struct {
	Account         snowflake.ID          `json:"account_id"`
	Session         string                `json:"session_id"`
	Source          snowflake.ID          `json:"source_channel_id"`
	Content         string                `json:"content"`
	Nonce           string                `json:"nonce"`
	Flags           int                   `json:"flags"`
	AllowedMentions *rest.AllowedMentions `json:"allowed_mentions,omitempty"`
	Card            struct {
		Entry session.MemberActivityEntry `json:"unverified_content"`
	} `json:"content_inventory_entry"`
}

func (s *AppService) SendMemberActivity(ctx context.Context, channel snowflake.ID, in MemberActivityReply, document string) (APIResponse, error) {
	command, err := s.gameCommandWithTimeout(ctx, in.Account, in.Session, document, time.Minute)
	if err != nil {
		return APIResponse{}, err
	}
	defer command.cancel()
	entry := &in.Card.Entry
	available := func() bool {
		return command.valid() == nil && s.c.sess.CurrentMemberActivity(in.Account, in.Session, entry)
	}
	unavailable := errors.New("member activity is no longer available")
	if channel == 0 || strings.TrimSpace(in.Content) == "" || !available() {
		return APIResponse{}, unavailable
	}
	state := s.c.sess.State()
	var opened types.Channel
	if channel != in.Source {
		if _, ok := state.Channel(channel); !ok {
			raw, err := command.rest.Channel(command.ctx, channel)
			if err != nil || json.Unmarshal(raw, &opened) != nil || !available() {
				return APIResponse{}, unavailable
			}
		}
	}
	if !state.CanReplyToActivity(in.Account, entry.AuthorID, in.Source, channel, &opened) {
		return APIResponse{}, unavailable
	}
	card, err := json.Marshal(in.Card)
	if err != nil {
		return APIResponse{}, err
	}
	location := rest.LocationMemberList
	if in.Source == 0 {
		location = rest.LocationOverlay
	}
	raw, err := command.rest.SendActivityReply(command.ctx, channel, rest.SendMessageParams{
		Content: in.Content, Nonce: in.Nonce, Flags: in.Flags, AllowedMentions: in.AllowedMentions, Location: location,
	}, card)
	if command.valid() != nil {
		return APIResponse{}, context.Canceled
	}
	return gameInviteResponse(raw, err)
}
