package app

import (
	"context"
	"encoding/json/v2"
	"errors"
	"slices"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/Wailscord/app/internal/clips"
	"github.com/Wailscord/app/internal/discord/httpx"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

var errClipShare = errors.New("could not share clips")

type ClipSelection struct {
	ID       string  `json:"id"`
	Revision *uint32 `json:"revision"`
	Title    string  `json:"title"`
}

type ClipMessage struct {
	Account  snowflake.ID             `json:"account_id"`
	Session  string                   `json:"session_id"`
	Audience state.GameInviteAudience `json:"clip_audience"`
	Clips    []ClipSelection          `json:"local_clips,omitempty"`
	Draft    *rest.ClipDraft          `json:"clip_draft,omitempty"`
	Nonce    string                   `json:"nonce"`
	Flags    int                      `json:"flags"`
	Content  string                   `json:"content"`
	source   *attachmentInput
}

func (m *ClipMessage) UnmarshalJSON(data []byte) error {
	type input ClipMessage
	var decoded input
	if len(data) > 2<<20 || json.Unmarshal(data, &decoded, json.RejectUnknownMembers(true)) != nil {
		return errClipShare
	}
	*m = ClipMessage(decoded)
	return nil
}

type clipGallery interface {
	State() *state.State
	LocalClips(context.Context, snowflake.ID, string) ([]clips.LocalClip, error)
	ReadClipRevision(context.Context, snowflake.ID, string, string, uint32) (clips.LocalClip, []byte, error)
	CheckClipRevision(context.Context, snowflake.ID, string, string, uint32) error
}

func (s *AppService) SendClips(ctx context.Context, channel snowflake.ID, in ClipMessage, document string) (APIResponse, error) {
	command, err := s.gameCommandWithTimeout(ctx, in.Account, in.Session, document, time.Hour)
	if err != nil {
		return APIResponse{}, err
	}
	defer command.cancel()
	stop := context.AfterFunc(command.document.lifetime, command.cancel)
	defer stop()
	if d := in.Draft; d != nil && d.Input != "" {
		_, total, ok := rest.AttachmentSizes(d.Files, true)
		if !ok {
			return APIResponse{}, errClipShare
		}
		source := s.inputs.claim(d.Input, uploadScope{in.Account, in.Session, channel, document}, total, command.cancel)
		if source == nil {
			return APIResponse{}, errClipShare
		}
		defer source.cancel()
		stopInput := context.AfterFunc(command.ctx, source.cancel)
		defer stopInput()
		in.source = source
	}
	return command.sendClips(s.c.sess, channel, in)
}

func (command *gameCommand) shareDM(st *state.State, channel snowflake.ID, audience state.GameInviteAudience) (*types.Channel, error) {
	if audience.Type != types.ChannelDM || audience.GuildID != 0 || len(audience.RecipientIDs) != 1 || channel == 0 {
		return nil, nil
	}
	if _, known := st.Channel(channel); known {
		return nil, nil
	}
	return command.rest.ShareDM(command.ctx, channel)
}

const guildOfficial = 1 << 19

func (in ClipMessage) requirements() (state.ClipShareAccess, time.Time, error) {
	access := state.ClipShareAccess{Official: in.Flags&guildOfficial != 0}
	var scheduled time.Time
	nonce, err := snowflake.Parse(in.Nonce)
	if err != nil || nonce == 0 || nonce.String() != in.Nonce || in.Account == 0 || in.Session == "" ||
		in.Flags&^(guildOfficial|rest.FlagSuppressNotifications|rest.FlagSuppressEmbeds) != 0 || len(in.Clips) > 10 {
		return access, scheduled, errClipShare
	}
	for _, r := range in.Content {
		access.ContentUnits += utf16.RuneLen(r)
		if access.ContentUnits > 4000 {
			return access, scheduled, errClipShare
		}
	}
	draft := in.Draft
	if draft == nil {
		if in.Clips == nil && strings.TrimSpace(in.Content) == "" || in.Clips != nil && (len(in.Clips) == 0 || in.Content != "") {
			return access, scheduled, errClipShare
		}
		return access, scheduled, nil
	}
	if !draft.Valid(len(in.Clips)) {
		return access, scheduled, errClipShare
	}
	access.ReplyID, access.TTS = draft.ReplyID, draft.TTS
	for _, file := range draft.Files {
		size := max(file.Size, len(file.Data))
		access.Largest = max(access.Largest, size)
		access.Total += int64(size)
	}
	if stamp := draft.ScheduledTimestamp; stamp != "" {
		const layout = "2006-01-02T15:04:05.000Z07:00"
		scheduled, err = time.Parse(layout, stamp)
		now := time.Now().Truncate(time.Millisecond)
		if err != nil || scheduled.Before(now.Add(10*time.Minute)) || scheduled.After(now.Add(8*24*time.Hour)) {
			return access, scheduled, errClipShare
		}
		if stamp[19] != '.' || len(stamp) > 24 && (stamp[24:26] > "23" || stamp[27:] > "59") {
			return access, scheduled, errClipShare
		}
	}
	return access, scheduled, nil
}

func (command *gameCommand) sendClips(gallery clipGallery, channel snowflake.ID, in ClipMessage) (APIResponse, error) {
	access, scheduled, err := in.requirements()
	if err != nil || channel == 0 {
		return APIResponse{}, errClipShare
	}
	st := gallery.State()
	if access.ContentUnits > 2000 && !st.ClipsAvailable() {
		return APIResponse{}, errClipShare
	}
	files, err := in.prepareClips(command.ctx, gallery, &access)
	if err != nil || command.valid() != nil {
		return APIResponse{}, errClipShare
	}
	var opened *types.Channel
	if in.Draft == nil {
		opened, err = command.shareDM(st, channel, in.Audience)
		if err != nil {
			return APIResponse{}, errClipShare
		}
	}
	check := func() error {
		for _, file := range files {
			if gallery.CheckClipRevision(command.ctx, in.Account, in.Session, file.ID, file.Revision) != nil {
				return errClipShare
			}
		}
		if opened != nil {
			if _, arrived := st.Channel(channel); arrived {
				opened = nil
			}
		}
		if command.valid() != nil || !scheduled.IsZero() && !scheduled.After(time.Now()) ||
			!st.CanShareClips(in.Account, in.Session, channel, in.Audience, opened, access) {
			return errClipShare
		}
		return nil
	}
	read := func(file clips.LocalClip) ([]byte, error) {
		current, data, err := gallery.ReadClipRevision(command.ctx, in.Account, in.Session, file.ID, file.Revision)
		if current.Title == "" {
			current.Title = file.Title
		}
		if err != nil || current != file {
			return nil, errClipShare
		}
		return data, nil
	}
	message := rest.ClipDelivery{
		Account: in.Account, Channel: channel, GuildID: in.Audience.GuildID, Nonce: in.Nonce,
		Content: in.Content, Flags: in.Flags, Files: files, Draft: in.Draft,
	}
	if in.source != nil {
		in.source.check = check
		message.Source = in.source
	}
	raw, err := command.rest.SendClips(command.ctx, message, read, check)
	if check() != nil {
		return APIResponse{}, context.Canceled
	}
	if _, ok := errors.AsType[*httpx.APIError](err); ok {
		return gameInviteResponse(nil, err)
	}
	if err != nil {
		return APIResponse{}, errClipShare
	}
	return response(raw, nil)
}

func (in ClipMessage) prepareClips(ctx context.Context, gallery clipGallery, access *state.ClipShareAccess) ([]clips.LocalClip, error) {
	if in.Clips == nil {
		return nil, nil
	}
	available, err := gallery.LocalClips(ctx, in.Account, in.Session)
	if err != nil {
		return nil, errClipShare
	}
	files := make([]clips.LocalClip, 0, len(in.Clips))
	for _, item := range in.Clips {
		index := slices.IndexFunc(available, func(c clips.LocalClip) bool { return c.ID == item.ID })
		if index < 0 || item.Revision == nil || !clips.ValidTitle(item.Title) || slices.ContainsFunc(files, func(c clips.LocalClip) bool { return c.ID == item.ID }) {
			return nil, errClipShare
		}
		file := available[index]
		app := clips.LocalClipInput{ApplicationID: file.ApplicationID, ApplicationName: file.ApplicationName}
		if file.ID == "" || file.Revision != *item.Revision || file.Size <= 0 || file.Size > 24<<20 || file.DurationMS <= 0 || file.DurationMS > 30000 ||
			file.CreatedAt <= 0 || time.UnixMilli(file.CreatedAt).UTC().Year() > 9999 || !app.ValidApplication() ||
			file.Title != "" && file.Title != item.Title || file.Title == "" && strings.TrimSpace(item.Title) == "" {
			return nil, errClipShare
		}
		file.Title = item.Title
		files = append(files, file)
		access.Largest = max(access.Largest, file.Size)
		access.Total += int64(file.Size)
	}
	return files, nil
}
