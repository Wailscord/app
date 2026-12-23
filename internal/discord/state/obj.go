package state

import (
	"bytes"
	"encoding/json"
	"fmt"

	types "github.com/Wailscord/app/sdk/discord"
	"github.com/Wailscord/app/sdk/snowflake"
)

type obj map[string]json.RawMessage

func parseObj(raw json.RawMessage) (obj, error) {
	var o obj
	if err := json.Unmarshal(raw, &o); err != nil {
		return nil, err
	}
	if o == nil {
		o = obj{}
	}
	return o, nil
}

func isNull(raw json.RawMessage) bool {
	t := bytes.TrimSpace(raw)
	return len(t) == 0 || bytes.Equal(t, []byte("null"))
}

func (o obj) has(k string) bool {
	v, ok := o[k]
	return ok && !isNull(v)
}

func (o obj) id(k string) snowflake.ID {
	var id snowflake.ID
	if v, ok := o[k]; ok {
		_ = json.Unmarshal(v, &id)
	}
	return id
}

func (o obj) str(k string) string {
	var s string
	if v, ok := o[k]; ok {
		_ = json.Unmarshal(v, &s)
	}
	return s
}

func (o obj) boolean(k string) bool {
	var b bool
	if v, ok := o[k]; ok {
		_ = json.Unmarshal(v, &b)
	}
	return b
}

func (o obj) integer(k string) int64 {
	var n types.FlexInt
	if v, ok := o[k]; ok {
		_ = json.Unmarshal(v, &n)
	}
	return int64(n)
}

func (o obj) list(k string) ([]json.RawMessage, error) {
	v, ok := o[k]
	if !ok || isNull(v) {
		return nil, nil
	}
	var l []json.RawMessage
	if err := json.Unmarshal(v, &l); err != nil {
		return nil, fmt.Errorf("%s: %w", k, err)
	}
	return l, nil
}

func (o obj) child(k string) (obj, error) {
	v, ok := o[k]
	if !ok || isNull(v) {
		return nil, nil
	}
	return parseObj(v)
}

func (o obj) set(k string, v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return fmt.Errorf("set %s: %w", k, err)
	}
	o[k] = b
	return nil
}

func (o obj) raw() json.RawMessage {
	b, err := json.Marshal(map[string]json.RawMessage(o))
	if err != nil {
		panic(err)
	}
	return b
}

func idList(raws []json.RawMessage) []snowflake.ID {
	ids := make([]snowflake.ID, 0, len(raws))
	for _, r := range raws {
		var id snowflake.ID
		if json.Unmarshal(r, &id) == nil {
			ids = append(ids, id)
		}
	}
	return ids
}
