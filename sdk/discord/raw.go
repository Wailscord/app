// Package discord has Go types for the objects of Discord's API.
package discord

import (
	"bytes"
	"encoding/json"
	"encoding/json/jsontext"
	jsonv2 "encoding/json/v2"
	"fmt"

	"github.com/Wailscord/app/sdk/snowflake"
)

// MergeRaw merges the top-level keys of patch into base and returns the
// merged object. Keys present in patch replace the keys in base, including
// keys whose patch value is null. Nested objects are replaced as a whole.
// A nil or empty base yields a copy of patch.
func MergeRaw(base, patch json.RawMessage) (json.RawMessage, error) {
	if len(bytes.TrimSpace(base)) == 0 || bytes.Equal(bytes.TrimSpace(base), []byte("null")) {
		return bytes.Clone(patch), nil
	}
	var b, p map[string]json.RawMessage
	if err := json.Unmarshal(base, &b); err != nil {
		return nil, fmt.Errorf("merge base: %w", err)
	}
	if err := json.Unmarshal(patch, &p); err != nil {
		return nil, fmt.Errorf("merge patch: %w", err)
	}
	if b == nil {
		b = make(map[string]json.RawMessage, len(p))
	}
	for k, v := range p {
		b[k] = v
	}
	return json.Marshal(b)
}

// SetRawKeys returns obj with the given keys set, or removed if the value is nil. It takes Go values, while [MergeRaw]
// merges JSON.
func SetRawKeys(obj json.RawMessage, kv map[string]any) (json.RawMessage, error) {
	m := map[string]json.RawMessage{}
	if len(obj) > 0 && !bytes.Equal(obj, []byte("null")) {
		if err := json.Unmarshal(obj, &m); err != nil {
			return nil, err
		}
	}
	for k, v := range kv {
		if v == nil {
			delete(m, k)
			continue
		}
		b, err := json.Marshal(v)
		if err != nil {
			return nil, fmt.Errorf("set %s: %w", k, err)
		}
		m[k] = b
	}
	return json.Marshal(m)
}

// AttachmentJSON selects a direct attachment and preserves unmodeled fields.
func AttachmentJSON(message []byte, channelID, messageID, attachmentID snowflake.ID) (json.RawMessage, bool) {
	var parent struct {
		ID          snowflake.ID     `json:"id"`
		ChannelID   snowflake.ID     `json:"channel_id"`
		Attachments []jsontext.Value `json:"attachments"`
	}
	if attachmentID == 0 || jsonv2.Unmarshal(message, &parent) != nil || parent.ID != messageID || parent.ChannelID != channelID {
		return nil, false
	}
	for _, raw := range parent.Attachments {
		var file struct {
			ID snowflake.ID `json:"id"`
		}
		if jsonv2.Unmarshal(raw, &file) == nil && file.ID == attachmentID {
			return json.RawMessage(raw), true
		}
	}
	return nil, false
}

// Decode decodes raw JSON into a fresh value of T.
func Decode[T any](raw json.RawMessage) (T, error) {
	var v T
	err := json.Unmarshal(raw, &v)
	return v, err
}
