package session

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"

	"github.com/Wailscord/app/internal/discord/voice"
	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/sdk/snowflake"
)

const secretVoiceKey = "voice-key:"

func (s *Session) UseVoiceKey(account snowflake.ID) (voice.SignedKey, error) {
	login, err := s.voiceLogin(account)
	if err != nil {
		return voice.SignedKey{}, err
	}
	key, err := loadVoiceKey(s.opts.Secrets, secretVoiceKey+login)
	if err != nil {
		s.setVoiceKey(account, nil)
		return voice.SignedKey{}, err
	}
	signed, err := voice.SignKey(key, login)
	if err != nil {
		return voice.SignedKey{}, err
	}
	if current, err := s.voiceLogin(account); err != nil || current != login {
		return voice.SignedKey{}, errVoiceLogin
	}
	s.setVoiceKey(account, key)
	return signed, nil
}

func (s *Session) ForgetVoiceKey(account snowflake.ID) error {
	if _, err := s.voiceLogin(account); err != nil {
		return err
	}
	s.setVoiceKey(account, nil)
	return nil
}

func (s *Session) setVoiceKey(account snowflake.ID, key *ecdsa.PrivateKey) {
	s.voiceMu.Lock()
	defer s.voiceMu.Unlock()
	s.voiceKeys = map[snowflake.ID]*ecdsa.PrivateKey{account: key}
}

var errVoiceLogin = errors.New("the signed-in account changed")

func (s *Session) voiceLogin(account snowflake.ID) (string, error) {
	st := s.State()
	if me, ok := st.Me(); !ok || me.ID != account {
		return "", errVoiceLogin
	}
	raw, _ := st.ReadyField("static_client_session_id")
	var login string
	if json.Unmarshal(raw, &login) != nil || login == "" {
		return "", errVoiceLogin
	}
	return login, nil
}

func loadVoiceKey(secrets storage.Secrets, name string) (*ecdsa.PrivateKey, error) {
	saved, err := secrets.Get(name)
	if err == nil {
		raw, err := base64.StdEncoding.DecodeString(saved)
		if err != nil {
			return nil, err
		}
		return ecdsa.ParseRawPrivateKey(elliptic.P256(), raw)
	}
	if !errors.Is(err, storage.ErrNoSecret) {
		return nil, err
	}
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	raw, err := key.Bytes()
	if err != nil {
		return nil, err
	}
	return key, secrets.Set(name, base64.StdEncoding.EncodeToString(raw))
}
