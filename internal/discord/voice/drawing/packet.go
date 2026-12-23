package drawing

import (
	"encoding/binary"
	"encoding/hex"
	"math"
	"strings"
	"unicode"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	broadcast  = 1 << 63
	packetType = 2
	baseSize   = 66
	maxText    = 192
	maxSize    = baseSize + 1 + 4 + 1 + maxText

	stamp        = 3
	stampGrowing = 4
)

const (
	flagEnd byte = 1 << iota
	flagWhite
	flagEmoji
	flagCustom
	flagAnimated
)

type Key struct {
	Guild, Channel, Owner snowflake.ID
}

func (k Key) valid() bool {
	return k.Guild != 0 && k.Channel != 0 && k.Owner != 0
}

type Emoji struct {
	Unicode  string       `json:"unicode,omitempty"`
	ID       snowflake.ID `json:"id,omitempty"`
	Animated *bool        `json:"animated,omitempty"`
}

type Point struct {
	Kind         uint8   `json:"kind"`
	StrokeID     string  `json:"strokeId"`
	Sequence     uint32  `json:"sequence"`
	X            float64 `json:"x"`
	Y            float64 `json:"y"`
	Width        uint16  `json:"width"`
	Height       uint16  `json:"height"`
	Color        uint32  `json:"color"`
	End          bool    `json:"end"`
	OutlineWhite bool    `json:"outlineWhite,omitempty"`
	StampSize    uint8   `json:"stampSize,omitempty"`
	StampElapsed *uint32 `json:"stampElapsed,omitempty"`
	Emoji        *Emoji  `json:"emoji,omitempty"`
}

type Event struct {
	Point
	SenderID snowflake.ID `json:"senderId"`
}

type Outgoing struct {
	Key   Key
	Point Point
	Valid func() bool
}

func (p Point) Valid() bool {
	var stroke [8]byte
	return p.validFields() && p.decodeStroke(stroke[:])
}

func (p Point) decodeStroke(dst []byte) bool {
	if len(p.StrokeID) != 16 || strings.ContainsAny(p.StrokeID, "ABCDEF") {
		return false
	}
	_, err := hex.Decode(dst, []byte(p.StrokeID))
	return err == nil
}

func (p Point) validFields() bool {
	if !(p.X >= 0 && p.X <= 1 && p.Y >= 0 && p.Y <= 1) || p.Width == 0 || p.Height == 0 || p.Color > 0xffffff {
		return false
	}
	if p.Kind > stampGrowing || (p.Kind == stampGrowing) != (p.StampElapsed != nil) {
		return false
	}
	if p.Kind >= stamp {
		if p.StampSize < 16 || p.StampSize > 88 {
			return false
		}
	} else if p.StampSize != 0 {
		return false
	}
	return p.Emoji == nil || p.Emoji.valid()
}

func (e Emoji) valid() bool {
	if e.ID != 0 {
		return e.Unicode == "" && e.Animated != nil && e.ID >= 1e16 && e.ID < 1e19
	}
	s := e.Unicode
	if e.Animated != nil || len(s) == 0 || len(s) > maxText {
		return false
	}
	if c := s[0]; c == '#' || c == '*' || c >= '0' && c <= '9' {
		return s[1:] == "\u20e3" || s[1:] == "\ufe0f\u20e3"
	}
	units := 0
	for _, r := range s {
		switch {
		case r < utf8.RuneSelf || r == utf8.RuneError:
			return false
		case r == 0x200d || r == 0xfe0f || r >= 0xe0061 && r <= 0xe007a || r == 0xe007f:
			if units == 0 {
				return false
			}
		case r == 0x203c || r == 0x2049 || r == 0x2139 || r == 0x3030 || r == 0x303d:
		case !unicode.IsSymbol(r):
			return false
		}
		units += utf16.RuneLen(r)
	}
	return units <= 64
}

func encode(buf *[maxSize]byte, sender snowflake.ID, key Key, p Point) []byte {
	if sender == 0 || sender == broadcast || !key.valid() || !p.validFields() || !p.decodeStroke(buf[34:42]) {
		return nil
	}
	b := buf[:baseSize]
	be := binary.BigEndian
	be.PutUint64(b, broadcast)
	be.PutUint64(b[8:], uint64(sender))
	b[16], b[17], b[18] = packetType, p.Kind, 0
	if p.End {
		b[18] |= flagEnd
	}
	if p.OutlineWhite {
		b[18] |= flagWhite
	}
	be.PutUint32(b[19:], p.Sequence)
	be.PutUint16(b[23:], uint16(math.Round(65535*p.X)))
	be.PutUint16(b[25:], uint16(math.Round(65535*p.Y)))
	be.PutUint16(b[27:], p.Width)
	be.PutUint16(b[29:], p.Height)
	b[31] = byte(p.Color >> 16)
	be.PutUint16(b[32:], uint16(p.Color))
	be.PutUint64(b[42:], uint64(key.Guild))
	be.PutUint64(b[50:], uint64(key.Channel))
	be.PutUint64(b[58:], uint64(key.Owner))
	if p.Kind >= stamp {
		b = append(b, p.StampSize)
	}
	if p.StampElapsed != nil {
		b = be.AppendUint32(b, *p.StampElapsed)
	}
	if e := p.Emoji; e != nil {
		b[18] |= flagEmoji
		if e.ID != 0 {
			b[18] |= flagCustom
			if *e.Animated {
				b[18] |= flagAnimated
			}
			b = be.AppendUint64(b, uint64(e.ID))
		} else {
			b = append(b, byte(len(e.Unicode)))
			b = append(b, e.Unicode...)
		}
	}
	return b
}

func decode(b []byte, local snowflake.ID) (Key, Event, bool) {
	if len(b) < baseSize || len(b) > maxSize || b[16] != packetType || b[17] > stampGrowing {
		return Key{}, Event{}, false
	}
	be := binary.BigEndian
	dst, sender := snowflake.ID(be.Uint64(b)), snowflake.ID(be.Uint64(b[8:]))
	if dst != broadcast && dst != local || sender == 0 || sender == broadcast || sender == local {
		return Key{}, Event{}, false
	}
	key := Key{
		Guild:   snowflake.ID(be.Uint64(b[42:])),
		Channel: snowflake.ID(be.Uint64(b[50:])),
		Owner:   snowflake.ID(be.Uint64(b[58:])),
	}
	if !key.valid() {
		return Key{}, Event{}, false
	}
	flags := b[18]
	p := Point{
		Kind:         b[17],
		End:          flags&flagEnd != 0,
		OutlineWhite: flags&flagWhite != 0,
		Sequence:     be.Uint32(b[19:]),
		X:            float64(be.Uint16(b[23:])) / 65535,
		Y:            float64(be.Uint16(b[25:])) / 65535,
		Width:        be.Uint16(b[27:]),
		Height:       be.Uint16(b[29:]),
		Color:        uint32(b[31])<<16 | uint32(be.Uint16(b[32:])),
	}
	if !p.decodeSuffix(b[baseSize:], flags) || !p.validFields() {
		return Key{}, Event{}, false
	}
	p.StrokeID = hex.EncodeToString(b[34:42])
	return key, Event{Point: p, SenderID: sender}, true
}

func (p *Point) decodeSuffix(b []byte, flags byte) bool {
	if p.Kind >= stamp {
		if len(b) < 1 {
			return false
		}
		p.StampSize, b = b[0], b[1:]
	}
	if p.Kind == stampGrowing {
		if len(b) < 4 {
			return false
		}
		p.StampElapsed, b = new(binary.BigEndian.Uint32(b)), b[4:]
	}
	switch flags &^ (flagEnd | flagWhite) {
	case 0:
		return len(b) == 0
	case flagEmoji:
		if len(b) < 2 || int(b[0]) != len(b)-1 {
			return false
		}
		p.Emoji = &Emoji{Unicode: string(b[1:])}
	case flagEmoji | flagCustom, flagEmoji | flagCustom | flagAnimated:
		if len(b) != 8 {
			return false
		}
		p.Emoji = &Emoji{ID: snowflake.ID(binary.BigEndian.Uint64(b)), Animated: new(flags&flagAnimated != 0)}
	default:
		return false
	}
	return true
}
