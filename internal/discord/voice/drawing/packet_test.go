package drawing

import (
	"bytes"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"math"
	"reflect"
	"strings"
	"testing"

	"github.com/Wailscord/app/sdk/snowflake"
)

const (
	senderID snowflake.ID = 0x0102030405060708
	peerID   snowflake.ID = 0x1122334455667788
	customID snowflake.ID = 0x4142434445464748
)

var share = Key{Guild: 0x1112131415161718, Channel: 0x2122232425262728, Owner: 0x3132333435363738}

func growingStamp() Point {
	return Point{
		Kind: 4, StrokeID: "0001223344556677", Sequence: 0xfedcba98,
		X: 0.5, Y: 0.25, Width: 1920, Height: 1080, Color: 0xab00ff,
		End: true, OutlineWhite: true, StampSize: 88, StampElapsed: new(uint32(0)),
		Emoji: &Emoji{ID: customID, Animated: new(true)},
	}
}

func stampPacket(t testing.TB) []byte {
	t.Helper()
	packet, err := hex.DecodeString("8000000000000000" + "0102030405060708" + "02041f" +
		"fedcba98" + "80004000" + "07800438" + "ab00ff" + "0001223344556677" +
		"1112131415161718" + "2122232425262728" + "3132333435363738" +
		"5800000000" + "4142434445464748")
	if err != nil {
		t.Fatal(err)
	}
	return packet
}

func TestStampPacket(t *testing.T) {
	packet := stampPacket(t)
	p := growingStamp()
	if got := encode(new([maxSize]byte), senderID, share, p); !bytes.Equal(got, packet) {
		t.Fatalf("encoded stamp = %x, want %x", got, packet)
	}
	p.X, p.Y = 32768.0/65535, 16384.0/65535
	for _, destination := range []uint64{broadcast, uint64(peerID)} {
		binary.BigEndian.PutUint64(packet, destination)
		key, event, ok := decode(packet, peerID)
		if !ok || key != share || event.SenderID != senderID || !reflect.DeepEqual(event.Point, p) {
			t.Fatalf("decoded stamp for %d = %+v, %+v, %t", destination, key, event, ok)
		}
	}
}

func TestDrawingKinds(t *testing.T) {
	var buf [maxSize]byte
	for _, tc := range []struct {
		kind  uint8
		emoji *Emoji
		size  int
	}{
		{4, &Emoji{Unicode: strings.Repeat("\u2764", 64)}, 264},
		{3, &Emoji{ID: customID, Animated: new(false)}, 75},
		{2, &Emoji{Unicode: "1\ufe0f\u20e3"}, 74},
		{1, &Emoji{Unicode: "\U0001f469\U0001f3fd\u200d\U0001f4bb"}, 82},
		{0, nil, 66},
	} {
		p := Point{Kind: tc.kind, StrokeID: "abcdef1234567890", Y: 1, Width: 1, Height: 65535, Emoji: tc.emoji}
		if tc.kind >= 3 {
			p.StampSize = 16
		}
		if tc.kind == 4 {
			p.StampElapsed = new(uint32(math.MaxUint32))
		}
		b := encode(&buf, senderID, share, p)
		_, event, ok := decode(b, peerID)
		if !p.Valid() || !ok || len(b) != tc.size || !reflect.DeepEqual(event.Point, p) {
			t.Errorf("kind %d: encoded %d bytes, decoded %+v, ok=%t", tc.kind, len(b), event, ok)
		}
	}
}

func TestRendererEmoji(t *testing.T) {
	for _, tc := range []struct {
		value Emoji
		wire  string
	}{
		{Emoji{Unicode: "\u2764"}, `{"unicode":"` + "\u2764" + `"}`},
		{Emoji{ID: customID, Animated: new(false)}, `{"id":"` + customID.String() + `","animated":false}`},
	} {
		b, err := json.Marshal(tc.value)
		if err != nil || string(b) != tc.wire {
			t.Errorf("renderer emoji = %s, %v; want %s", b, err, tc.wire)
		}
	}
}

func TestRejectUnsafePoint(t *testing.T) {
	for name, change := range map[string]func(*Point){
		"bad kind":        func(p *Point) { p.Kind = 5 },
		"short stroke":    func(p *Point) { p.StrokeID = "ff" },
		"uppercase":       func(p *Point) { p.StrokeID = "ABCDEF1234567890" },
		"non-hex":         func(p *Point) { p.StrokeID = "abcdef123456789z" },
		"negative":        func(p *Point) { p.X = -0.01 },
		"past frame":      func(p *Point) { p.Y = 1.01 },
		"nan":             func(p *Point) { p.Y = math.NaN() },
		"infinite":        func(p *Point) { p.X = math.Inf(1) },
		"width":           func(p *Point) { p.Width = 0 },
		"height":          func(p *Point) { p.Height = 0 },
		"alpha":           func(p *Point) { p.Color = 1 << 24 },
		"stamp too small": func(p *Point) { p.StampSize = 15 },
		"stamp too large": func(p *Point) { p.StampSize = 89 },
		"no elapsed":      func(p *Point) { p.StampElapsed = nil },
		"extra elapsed":   func(p *Point) { p.Kind = 3 },
		"extra size":      func(p *Point) { p.Kind, p.StampElapsed = 1, nil },
		"mixed emoji":     func(p *Point) { p.Emoji.Unicode = "\u2764" },
		"no animation":    func(p *Point) { p.Emoji.Animated = nil },
		"short emoji ID":  func(p *Point) { p.Emoji.ID = 9999999999999999 },
		"long emoji ID":   func(p *Point) { p.Emoji.ID = 1e19 },
	} {
		p := growingStamp()
		change(&p)
		if p.Valid() || encode(new([maxSize]byte), senderID, share, p) != nil {
			t.Errorf("accepted %s", name)
		}
	}
}

func TestRejectMalformedPacket(t *testing.T) {
	packet := stampPacket(t)
	for n := range len(packet) {
		if _, _, ok := decode(packet[:n], peerID); ok {
			t.Fatalf("accepted stamp truncated to %d bytes", n)
		}
	}
	for name, change := range map[string]func([]byte){
		"another recipient": func(b []byte) { binary.BigEndian.PutUint64(b, 23) },
		"local echo":        func(b []byte) { binary.BigEndian.PutUint64(b[8:], uint64(peerID)) },
		"no sender":         func(b []byte) { clear(b[8:16]) },
		"broadcast sender":  func(b []byte) { binary.BigEndian.PutUint64(b[8:], broadcast) },
		"input events":      func(b []byte) { b[16] = 0 },
		"ack":               func(b []byte) { b[16] = 1 },
		"unknown type":      func(b []byte) { b[16] = 3 },
		"unknown kind":      func(b []byte) { b[17] = 5 },
		"unknown flags":     func(b []byte) { b[18] |= 0x20 },
		"orphan ID":         func(b []byte) { b[18] = 8 },
		"orphan animation":  func(b []byte) { b[18] = 16 },
		"no width":          func(b []byte) { clear(b[27:29]) },
		"no height":         func(b []byte) { clear(b[29:31]) },
		"no guild":          func(b []byte) { clear(b[42:50]) },
		"no channel":        func(b []byte) { clear(b[50:58]) },
		"no owner":          func(b []byte) { clear(b[58:66]) },
		"oversized stamp":   func(b []byte) { b[66] = 89 },
		"no emoji ID":       func(b []byte) { clear(b[71:]) },
	} {
		b := bytes.Clone(packet)
		change(b)
		if _, _, ok := decode(b, peerID); ok {
			t.Errorf("accepted %s", name)
		}
	}
	if _, _, ok := decode(append(packet, 0), peerID); ok {
		t.Error("accepted trailing data")
	}
}

func TestRejectUnsafeEmoji(t *testing.T) {
	b := stampPacket(t)[:71]
	b[18] = 4
	for _, s := range []string{
		"", "\xff", "\u2764\x00", "\x7f", "\u202e", "\u200d", "<script>", "https://example.org", "data:image/svg+xml,...",
		strings.Repeat("\u2764", 65), strings.Repeat("\U0001f4bb", 33),
	} {
		p := growingStamp()
		p.Emoji = &Emoji{Unicode: s}
		packet := append(append(b, byte(len(s))), s...)
		if _, _, ok := decode(packet, peerID); ok || p.Valid() {
			t.Errorf("accepted symbol %q", s)
		}
	}
	for _, n := range []byte{0, 2, 4, 192, 255} {
		if _, _, ok := decode(append(append(b, n), "\u2764"...), peerID); ok {
			t.Errorf("accepted mismatched symbol length %d", n)
		}
	}
}
