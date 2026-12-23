// Package settingsproto holds the protobuf user settings messages of the Discord web client.
package settingsproto

//go:generate protoc --proto_path=proto --go_out=. --go_opt=paths=source_relative versions.proto preloaded_user_settings.proto frecency_user_settings.proto

import (
	"encoding/base64"
	"fmt"

	"google.golang.org/protobuf/proto"
)

// Settings type values used by GET/PATCH /users/@me/settings-proto/{type}
// and the USER_SETTINGS_PROTO_UPDATE dispatch.
const (
	TypePreloadedUserSettings = 1
	TypeFrecencyUserSettings  = 2
	TypeTestSettings          = 3
)

// DecodePreloaded decodes the base64 PreloadedUserSettings blob that READY
// carries in user_settings_proto.
func DecodePreloaded(b64 string) (*PreloadedUserSettings, error) {
	m := &PreloadedUserSettings{}
	if err := decode(b64, m); err != nil {
		return nil, fmt.Errorf("decode preloaded user settings: %w", err)
	}
	return m, nil
}

// DecodeFrecency decodes a base64 FrecencyUserSettings blob.
func DecodeFrecency(b64 string) (*FrecencyUserSettings, error) {
	m := &FrecencyUserSettings{}
	if err := decode(b64, m); err != nil {
		return nil, fmt.Errorf("decode frecency user settings: %w", err)
	}
	return m, nil
}

// Encode serializes a settings message to the base64 form the API accepts.
// Map fields are written in key order so equal messages encode equally.
func Encode(m proto.Message) (string, error) {
	b, err := proto.MarshalOptions{Deterministic: true}.Marshal(m)
	if err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(b), nil
}

func decode(b64 string, m proto.Message) error {
	b, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		return err
	}
	return proto.Unmarshal(b, m)
}
