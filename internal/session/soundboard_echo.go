package session

import (
	"context"
	"encoding/json/jsontext"
	"encoding/json/v2"
	"errors"
	"net/url"
	"path"
	"slices"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/Wailscord/app/internal/discord/gateway"
	"github.com/Wailscord/app/internal/discord/rest"
	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	echoLifetime = 7500 * time.Millisecond
	echoLimit    = 64
)

var errEchoRequiresEffect = errors.New("soundboard echoes require a recent voice effect")

type echoSound struct {
	SoundID       string `json:"sound_id"`
	SourceGuildID string `json:"source_guild_id"`
}

type observedEcho struct {
	sound          echoSound
	player, author snowflake.ID
	session        string
	received       time.Time
}

func (v *voiceCall) namedEffect(data []byte) (observedEcho, bool) {
	var e struct {
		GuildID   uint64              `json:"guild_id,string"`
		ChannelID uint64              `json:"channel_id,string"`
		UserID    uint64              `json:"user_id,string"`
		AuthorID  *uint64             `json:"author_id,string"`
		Source    uint64              `json:"source_guild_id,string"`
		SoundID   jsontext.Value      `json:"sound_id"`
		Name      string              `json:"name"`
		Volume    callField[*float64] `json:"sound_volume"`
		IsEcho    bool                `json:"is_echo"`
	}
	if json.Unmarshal(data, &e) != nil || e.GuildID != uint64(v.guild) || e.ChannelID != uint64(v.channel) ||
		e.UserID == 0 || strings.TrimSpace(e.Name) == "" || len(e.Name) > 4*128 ||
		e.Volume.set && (e.Volume.value == nil || *e.Volume.value < 0 || *e.Volume.value > 1) {
		return observedEcho{}, false
	}
	units := 0
	for _, r := range e.Name {
		units += utf16.RuneLen(r)
	}
	var sound uint64
	quoted := e.SoundID.Kind() == '"'
	if units > 128 || json.Unmarshal(e.SoundID, &sound, json.StringifyNumbers(quoted)) != nil ||
		sound == 0 || !quoted && sound >= 1<<53 {
		return observedEcho{}, false
	}
	author := e.UserID
	if e.AuthorID != nil {
		author = *e.AuthorID
		if author == 0 {
			return observedEcho{}, false
		}
	}
	return observedEcho{
		sound:  echoSound{SoundID: snowflake.ID(sound).String(), SourceGuildID: snowflake.ID(e.Source).String()},
		player: snowflake.ID(e.UserID), author: snowflake.ID(author),
	}, true
}

func (v *voiceCall) echoSession(e *observedEcho) string {
	return v.st.SoundboardEchoSession(v.account, v.guild, v.channel, e.player, e.author, v.session)
}

func (s *Session) echoLoginLocked(v *voiceCall, e *observedEcho) (session, token string) {
	if !v.joined || v.guild == 0 || v.stageID != 0 || v.deafened || time.Since(v.last) > 5*time.Second || v.ctx.Err() != nil ||
		v.mediaCtx == nil || v.mediaCtx.Err() != nil || v.link == nil || !v.link.Connected() {
		return "", ""
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.st != v.st || !s.activeAccount(v.account) || s.token == "" || s.runCtx.Err() != nil ||
		s.loginGeneration != v.loginGeneration || s.conn.SessionID() != v.session {
		return "", ""
	}
	return v.echoSession(e), s.token
}

func (s *Session) observeEchoLocked(v *voiceCall, d gateway.Dispatch, received time.Time) {
	if d.Seq != 0 && d.Seq <= v.effectSeq {
		return
	}
	e, ok := v.namedEffect(d.Data)
	if !ok {
		return
	}
	e.session, _ = s.echoLoginLocked(v, &e)
	if e.session == "" {
		return
	}
	e.received = received
	v.expireEchoes(received)
	v.echoes = slices.DeleteFunc(v.echoes, func(old observedEcho) bool { return old.sound.SoundID == e.sound.SoundID })
	if len(v.echoes) == echoLimit {
		v.echoes = slices.Delete(v.echoes, 0, 1)
	}
	v.echoes = append(v.echoes, e)
}

func (v *voiceCall) expireEchoes(now time.Time) {
	n := 0
	for n < len(v.echoes) && now.Sub(v.echoes[n].received) >= echoLifetime {
		n++
	}
	v.echoes = slices.Delete(v.echoes, 0, n)
}

func (v *voiceCall) revokeEchoes(event string) {
	switch event {
	case "READY", "AUTH_SESSION_CHANGE":
		v.echoes = nil
	case "VOICE_STATE_UPDATE", "VOICE_STATE_UPDATE_BATCH", "RELATIONSHIP_ADD", "RELATIONSHIP_UPDATE", "GUILD_CREATE", "GUILD_MEMBER_REMOVE":
		v.echoes = slices.DeleteFunc(v.echoes, func(e observedEcho) bool { return v.echoSession(&e) != e.session })
	}
}

func (s *Session) echoTarget(id string, sound echoSound) (context.Context, snowflake.ID, string) {
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	v := s.call
	if v == nil || id == "" || id != v.id {
		return nil, 0, ""
	}
	for i := range v.echoes {
		e := &v.echoes[i]
		if e.sound == sound {
			session, token := s.echoLoginLocked(v, e)
			if session == e.session && time.Since(e.received) < echoLifetime {
				return v.mediaCtx, v.channel, token
			}
			break
		}
	}
	return nil, 0, ""
}

func (s *Session) SendSoundboardEcho(ctx context.Context, id, sourceGuildID, soundID string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	sound := echoSound{SoundID: soundID, SourceGuildID: sourceGuildID}
	scope, channel, token := s.echoTarget(id, sound)
	if scope == nil {
		return errors.New("soundboard echo unavailable")
	}
	body, err := json.Marshal(sound)
	if err != nil {
		return err
	}
	return s.postVoiceSound(ctx, scope, token, rest.Endpoints.SendSoundboardEcho(channel.String()), body)
}

func soundboardEchoRoute(route string) bool {
	if !strings.Contains(route, "send-soundboard-echo") && !strings.Contains(route, "%") {
		return false
	}
	base, _, _ := strings.Cut(route, "?")
	base, _, _ = strings.Cut(base, "#")
	decoded, err := url.PathUnescape(base)
	if err != nil {
		return true
	}
	clean := path.Clean("/" + strings.ReplaceAll(decoded, `\`, "/"))
	return strings.Contains(clean, "/channels/") && strings.HasSuffix(clean, "/send-soundboard-echo")
}
