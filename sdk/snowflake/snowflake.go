// Package snowflake implements Discord's 64-bit snowflake IDs.
package snowflake

import (
	"strconv"
	"time"
)

// Epoch is the Discord epoch, the first millisecond of 2015, in Unix milliseconds.
const Epoch int64 = 1420070400000

// ID is a Discord snowflake. The zero value means "no ID".
// It marshals to a JSON string and unmarshals from a string or a number,
// since the ETF gateway encoding delivers some IDs as integers.
type ID uint64

// Parse parses a decimal snowflake.
func Parse(s string) (ID, error) {
	v, err := strconv.ParseUint(s, 10, 64)
	return ID(v), err
}

// MustParse parses a decimal snowflake and panics on error. Use only for constants.
func MustParse(s string) ID {
	id, err := Parse(s)
	if err != nil {
		panic(err)
	}
	return id
}

// FromTime returns the smallest snowflake created at t, for pagination.
func FromTime(t time.Time) ID {
	ms := t.UnixMilli() - Epoch
	if ms < 0 {
		return 0
	}
	return ID(uint64(ms) << 22)
}

// IsZero reports whether the ID is unset.
func (id ID) IsZero() bool { return id == 0 }

// String returns the decimal form.
func (id ID) String() string { return strconv.FormatUint(uint64(id), 10) }

// Timestamp returns the creation time encoded in the ID.
func (id ID) Timestamp() time.Time {
	return time.UnixMilli(int64(uint64(id)>>22) + Epoch).UTC()
}

// WorkerID returns the internal worker ID (bits 17-21).
func (id ID) WorkerID() uint8 { return uint8((uint64(id) & 0x3E0000) >> 17) }

// ProcessID returns the internal process ID (bits 12-16).
func (id ID) ProcessID() uint8 { return uint8((uint64(id) & 0x1F000) >> 12) }

// Increment returns the per-process increment (bits 0-11).
func (id ID) Increment() uint16 { return uint16(uint64(id) & 0xFFF) }

// MarshalText encodes the ID as a decimal string. A zero ID encodes as "0".
func (id ID) MarshalText() ([]byte, error) {
	return strconv.AppendUint(nil, uint64(id), 10), nil
}

// UnmarshalText decodes a decimal string.
func (id *ID) UnmarshalText(b []byte) error {
	if len(b) == 0 {
		*id = 0
		return nil
	}
	v, err := strconv.ParseUint(string(b), 10, 64)
	if err != nil {
		return err
	}
	*id = ID(v)
	return nil
}

// MarshalJSON encodes the ID as a JSON string, or null when zero.
func (id ID) MarshalJSON() ([]byte, error) {
	if id == 0 {
		return []byte("null"), nil
	}
	b := make([]byte, 0, 22)
	b = append(b, '"')
	b = strconv.AppendUint(b, uint64(id), 10)
	return append(b, '"'), nil
}

// UnmarshalJSON accepts a JSON string, number or null.
func (id *ID) UnmarshalJSON(b []byte) error {
	switch {
	case len(b) == 0 || string(b) == "null":
		*id = 0
		return nil
	case b[0] == '"':
		if len(b) < 2 || b[len(b)-1] != '"' {
			return strconv.ErrSyntax
		}
		return id.UnmarshalText(b[1 : len(b)-1])
	default:
		return id.UnmarshalText(b)
	}
}

// Info is the decoded form of a snowflake, as shown by the debug extension.
type Info struct {
	ID        ID        `json:"id"`
	Timestamp time.Time `json:"timestamp"`
	UnixMs    int64     `json:"unixMs"`
	WorkerID  uint8     `json:"workerId"`
	ProcessID uint8     `json:"processId"`
	Increment uint16    `json:"increment"`
	Binary    string    `json:"binary"`
}

// Decode returns every field encoded in the ID.
func (id ID) Decode() Info {
	ts := id.Timestamp()
	return Info{
		ID:        id,
		Timestamp: ts,
		UnixMs:    ts.UnixMilli(),
		WorkerID:  id.WorkerID(),
		ProcessID: id.ProcessID(),
		Increment: id.Increment(),
		Binary:    strconv.FormatUint(uint64(id), 2),
	}
}
