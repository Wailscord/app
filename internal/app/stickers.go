package app

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/internal/discord/state"
	"github.com/Wailscord/app/internal/session"
	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type UploadStickerInput struct {
	Name        string      `json:"name"`
	Tags        string      `json:"tags"`
	Description string      `json:"description"`
	File        StickerFile `json:"file"`
	OriginalMD5 string      `json:"originalMD5,omitempty"`
}

type StickerFile struct {
	Name        string `json:"name"`
	ContentType string `json:"contentType"`
	Data        string `json:"data"`
}

func (f StickerFile) decode(limit int) (rest.MultipartFile, error) {
	if len(f.Data) > base64.StdEncoding.EncodedLen(limit) {
		return rest.MultipartFile{}, fmt.Errorf("sticker exceeds %d KiB", limit>>10)
	}
	data, err := base64.StdEncoding.Strict().DecodeString(f.Data)
	if err != nil {
		return rest.MultipartFile{}, fmt.Errorf("decode sticker file: %w", err)
	}
	if len(data) == 0 || len(data) > limit {
		return rest.MultipartFile{}, fmt.Errorf("sticker file must be between 1 byte and %d KiB", limit>>10)
	}
	return rest.MultipartFile{Filename: f.Name, ContentType: f.ContentType, Data: data}, nil
}

func stickerUploadLimit(st *state.State, accountID, guildID snowflake.ID, contentType string) (int, error) {
	me, ok := st.Me()
	if !ok || accountID == 0 || me.ID != accountID {
		return 0, session.ErrNotLoggedIn
	}
	if id, permissions := st.ExpressionPermissions(guildID); id != accountID || !permissions.Has(types.PermCreateGuildExpressions) {
		return 0, errors.New("missing permission to create guild expressions")
	}
	if contentType == "application/json" {
		guild, ok := st.Guild(guildID)
		if !ok || !(guild.HasFeature("VERIFIED") || guild.HasFeature("PARTNERED")) {
			return 0, errors.New("JSON stickers require a verified or partnered guild")
		}
	}
	const staff = 1 << 0
	if me.Flags&staff != 0 {
		return rest.MaxStaffStickerBytes, nil
	}
	return rest.MaxStickerBytes, nil
}

func (s *DiscordService) UploadSticker(ctx context.Context, accountID, guildID snowflake.ID, in UploadStickerInput) (APIResponse, error) {
	sess := s.c.sess
	rc, conn := sess.LoginREST()
	if rc == nil {
		return APIResponse{}, session.ErrNotLoggedIn
	}
	limit, err := stickerUploadLimit(sess.State(), accountID, guildID, in.File.ContentType)
	if err != nil {
		return APIResponse{}, err
	}
	file, err := in.File.decode(limit)
	if err != nil {
		return APIResponse{}, err
	}
	if !sess.Connected() || sess.Conn() != conn {
		return APIResponse{}, session.ErrNotLoggedIn
	}
	return response(rc.UploadSticker(ctx, guildID, rest.UploadStickerParams{
		Name:        in.Name,
		Tags:        in.Tags,
		Description: in.Description,
		File:        file,
		OriginalMD5: in.OriginalMD5,
	}))
}
