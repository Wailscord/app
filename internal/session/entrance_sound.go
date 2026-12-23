package session

import (
	"context"
	"encoding/json"
	"errors"
	"math/rand/v2"

	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

func (s *Session) PlayEntranceSound(ctx context.Context, id, sourceGuildID, soundID string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	source, err := snowflake.Parse(sourceGuildID)
	if err != nil || source.String() != sourceGuildID {
		return errors.New("invalid sound source")
	}
	sound, err := snowflake.Parse(soundID)
	if err != nil || sound == 0 || sound.String() != soundID {
		return errors.New("invalid entrance sound")
	}
	scope, channel, token := s.voiceSoundTarget(id, source, sound)
	if scope == nil {
		return errors.New("entrance sound unavailable")
	}
	body, err := json.Marshal(struct {
		Type int `json:"animation_type"`
		ID   int `json:"animation_id"`
	}{Type: 0, ID: 10 + rand.IntN(6)})
	if err != nil {
		return err
	}
	return s.postVoiceSound(ctx, scope, token, rest.Endpoints.CustomCallSounds(channel.String()), body)
}
