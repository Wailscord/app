package clips

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json/jsontext"
	"math"
	"unicode"
	"unicode/utf16"
	"unicode/utf8"
)

type ClipSource struct {
	Data       string `json:"data"`
	DurationMS int    `json:"durationMs"`
	Edits      string `json:"edits"`
}

type LocalClipEdit struct {
	Revision   uint32 `json:"revision"`
	Title      string `json:"title"`
	Edits      string `json:"edits,omitempty"`
	Data       string `json:"data,omitempty"`
	DurationMS int    `json:"durationMs,omitempty"`
	Reset      bool   `json:"reset,omitempty"`
}

func ValidTitle(title string) bool {
	if len(title) > 200*utf8.UTFMax || !utf8.ValidString(title) {
		return false
	}
	units := 0
	for _, r := range title {
		units += utf16.RuneLen(r)
		if units > 200 || unicode.IsControl(r) {
			return false
		}
	}
	return true
}

func validEdits(data jsontext.Value) bool {
	return data.Kind() == '{' && data.IsValid()
}

func (s *Store) ReadSource(id string, revision uint32) (ClipSource, error) {
	c, err := s.load(id, &revision, sourceOnly)
	if err != nil {
		return ClipSource{}, err
	}
	data, duration := c.current, c.DurationMS
	if c.Source != nil {
		data, duration = c.original, c.Source.DurationMS
	}
	return ClipSource{Data: base64.StdEncoding.EncodeToString(data), DurationMS: duration, Edits: string(c.edits)}, nil
}

func (s *Store) Edit(id string, change LocalClipEdit, check func() error) (LocalClip, error) {
	if change.Revision == math.MaxUint32 || !ValidTitle(change.Title) || len(change.Edits) > maxEdits ||
		change.Data == "" && (change.Edits != "" || change.DurationMS != 0) || change.Data != "" && change.Reset {
		return LocalClip{}, errInput
	}
	c, err := s.load(id, &change.Revision, allParts)
	if err != nil {
		return LocalClip{}, err
	}
	switch {
	case change.Data != "":
		if c.Source == nil {
			c.Source = &sourceRecord{Size: c.Size, DurationMS: c.DurationMS, Digest: c.Digest}
			c.original = c.current
		}
		c.edits = []byte(change.Edits)
		if !validEdits(c.edits) || change.DurationMS > c.Source.DurationMS {
			return LocalClip{}, errInput
		}
		data, err := decodeMovie(change.Data, change.DurationMS)
		if err != nil {
			return LocalClip{}, err
		}
		c.Source.EditsSize, c.Source.EditsDigest = len(c.edits), sha256.Sum256(c.edits)
		c.current, c.Size, c.DurationMS, c.Digest = data, len(data), change.DurationMS, sha256.Sum256(data)
	case change.Reset && c.Source != nil:
		c.current, c.Size, c.DurationMS, c.Digest = c.original, c.Source.Size, c.Source.DurationMS, c.Source.Digest
		c.Source, c.original, c.edits = nil, nil, nil
	}
	c.Title = change.Title
	c.Revision++
	return s.write(&c, check)
}
