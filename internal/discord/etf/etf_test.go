package etf

import (
	"bytes"
	"encoding/json"
	"math"
	"testing"
)

func cat(parts ...[]byte) []byte { return bytes.Join(parts, nil) }

func b(v ...byte) []byte { return v }

func bin(s string) []byte {
	n := len(s)
	return cat(b(109, byte(n>>24), byte(n>>16), byte(n>>8), byte(n)), []byte(s))
}

var (
	atomNil   = b(115, 3, 'n', 'i', 'l')
	atomTrue  = b(115, 4, 't', 'r', 'u', 'e')
	atomFalse = b(115, 5, 'f', 'a', 'l', 's', 'e')
)

func TestMarshal(t *testing.T) {
	tests := []struct {
		name string
		in   any
		want []byte
	}{
		{"nil", nil, cat(b(131), atomNil)},
		{"true", true, cat(b(131), atomTrue)},
		{"false", false, cat(b(131), atomFalse)},
		{"undefined", Undefined, cat(b(131, 115, 9), []byte("undefined"))},
		{"zero", 0, b(131, 97, 0)},
		{"negative zero", math.Copysign(0, -1), b(131, 97, 0)},
		{"255", 255, b(131, 97, 255)},
		{"256", 256, b(131, 98, 0, 0, 1, 0)},
		{"-1", -1, b(131, 98, 255, 255, 255, 255)},
		{"2^31-1", 1<<31 - 1, b(131, 98, 127, 255, 255, 255)},
		{"2^31", 1 << 31, b(131, 110, 4, 0, 0, 0, 0, 128)},
		{"-2^31", -(1 << 31), b(131, 110, 4, 1, 0, 0, 0, 128)},
		{"2^32", 1 << 32, b(131, 110, 5, 0, 0, 0, 0, 0, 1)},
		{"2^40", 1 << 40, b(131, 110, 6, 0, 0, 0, 0, 0, 0, 1)},
		{"max safe", int64(1<<53 - 1), b(131, 110, 7, 0, 255, 255, 255, 255, 255, 255, 31)},
		{"2^53 is a float", int64(1 << 53), b(131, 70, 0x43, 0x40, 0, 0, 0, 0, 0, 0)},
		{"integral float", 1767421.0, b(131, 98, 0, 0x1a, 0xf7, 0xfd)},
		{"1.5", 1.5, b(131, 70, 0x3f, 0xf8, 0, 0, 0, 0, 0, 0)},
		{"NaN", math.NaN(), b(131, 115, 'n', 'a', 'n')},
		{"Infinity", math.Inf(1), cat(b(131, 115), []byte("posi_ive_infinity"))},
		{"-Infinity", math.Inf(-1), cat(b(131, 115), []byte("nega_ive_infinity"))},
		{"string", "abc", cat(b(131), bin("abc"))},
		{"empty string", "", cat(b(131), bin(""))},
		{"utf8", "é", b(131, 109, 0, 0, 0, 2, 0xc3, 0xa9)},
		{"empty array", []any{}, b(131, 106)},
		{"array", []any{1, "a"}, cat(b(131, 108, 0, 0, 0, 2, 97, 1), bin("a"), b(106))},
		{"undefined element", []any{Undefined}, cat(b(131, 108, 0, 0, 0, 1), atomNil, b(106))},
		{"empty object", Object{}, b(131, 116, 0, 0, 0, 0)},
		{"object", Object{{"a", 1}}, cat(b(131, 116, 0, 0, 0, 1), bin("a"), b(97, 1))},
		{"undefined member", Object{{"a", Undefined}}, cat(b(131, 116, 0, 0, 0, 1), bin("a"), atomNil)},
		{
			"index keys first",
			Object{{"b", 1}, {"1", 2}, {"a", 3}, {"0", 4}},
			cat(b(131, 116, 0, 0, 0, 4), bin("0"), b(97, 4), bin("1"), b(97, 2), bin("b"), b(97, 1), bin("a"), b(97, 3)),
		},
		{
			"repeated key",
			Object{{"a", 1}, {"b", 2}, {"a", 3}},
			cat(b(131, 116, 0, 0, 0, 2), bin("a"), b(97, 3), bin("b"), b(97, 2)),
		},
		{
			"snowflake-sized key stays in place",
			Object{{"x", 1}, {"175928847299117063", 2}},
			cat(b(131, 116, 0, 0, 0, 2), bin("x"), b(97, 1), bin("175928847299117063"), b(97, 2)),
		},
		{
			"raw JSON",
			json.RawMessage(`{"x":[1,2.5,null,true],"1":"y"}`),
			cat(b(131, 116, 0, 0, 0, 2), bin("1"), bin("y"), bin("x"),
				b(108, 0, 0, 0, 4, 97, 1, 70, 0x40, 0x04, 0, 0, 0, 0, 0, 0), atomNil, atomTrue, b(106)),
		},
		{"string slice", []string{"a"}, cat(b(131, 108, 0, 0, 0, 1), bin("a"), b(106))},
		{"nil slice", []string(nil), cat(b(131), atomNil)},
		{"bytes", []byte{1, 2}, b(131, 109, 0, 0, 0, 2, 1, 2)},
		{"map sorted", map[string]any{"b": 1, "a": 2}, cat(b(131, 116, 0, 0, 0, 2), bin("a"), b(97, 2), bin("b"), b(97, 1))},
		{"struct via JSON", struct {
			B int    `json:"b"`
			A string `json:"a"`
		}{1, "x"}, cat(b(131, 116, 0, 0, 0, 2), bin("b"), b(97, 1), bin("a"), bin("x"))},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := Marshal(tt.in)
			if err != nil {
				t.Fatalf("Marshal(%#v) error: %v", tt.in, err)
			}
			if !bytes.Equal(got, tt.want) {
				t.Errorf("Marshal(%#v)\n got % x\nwant % x", tt.in, got, tt.want)
			}
		})
	}
}

func TestTranscode(t *testing.T) {
	snowflake := b(110, 8, 0, 0x07, 0x00, 0x02, 0xc1, 0x5a, 0x06, 0x71, 0x02)
	tests := []struct {
		name string
		in   []byte
		want string
	}{
		{"small int", b(131, 97, 5), `5`},
		{"no version byte", b(97, 5), `5`},
		{"integer", b(131, 98, 255, 255, 255, 254), `-2`},
		{"float", b(131, 70, 0x3f, 0xf8, 0, 0, 0, 0, 0, 0), `1.5`},
		{"float 1e21", b(131, 70, 0x44, 0x4b, 0x1a, 0xe4, 0xd6, 0xe2, 0xef, 0x50), `1e+21`},
		{"float 1e-7", b(131, 70, 0x3e, 0x7a, 0xd7, 0xf2, 0x9a, 0xbc, 0xaf, 0x48), `1e-7`},
		{"float 0.000001", b(131, 70, 0x3e, 0xb0, 0xc6, 0xf7, 0xa0, 0xb5, 0xed, 0x8d), `0.000001`},
		{"float NaN", b(131, 70, 0x7f, 0xf8, 0, 0, 0, 0, 0, 0), `null`},
		{"snowflake", cat(b(131), snowflake), `"175928847299117063"`},
		{"big zero length", b(131, 110, 0, 0), `0`},
		{"big four bytes", b(131, 110, 4, 0, 255, 255, 255, 255), `4294967295`},
		{"big negative small", b(131, 110, 4, 1, 1, 0, 0, 0), `-1`},
		{"big negative 2^31", b(131, 110, 4, 1, 0, 0, 0, 128), `"-2147483648"`},
		{"big five bytes", b(131, 110, 5, 0, 0, 0, 0, 0, 1), `"4294967296"`},
		{"big six bytes negative", b(131, 110, 6, 1, 0, 0, 0, 0, 0, 1), `"-1099511627776"`},
		{"big nine bytes", b(131, 110, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1), `"18446744073709551616"`},
		{"large big", b(131, 111, 0, 0, 0, 1, 1, 7), `-7`},
		{"binary", cat(b(131), bin("hi")), `"hi"`},
		{"binary escapes", cat(b(131), bin("a\"\\\n\x01")), `"a\"\\\n\u0001"`},
		{"long binary invalid utf8", cat(b(131), bin("0123456789abcdef\xe0\xa0")), `"0123456789abcdef` + "\ufffd" + `"`},
		{"long binary drops BOM", cat(b(131), bin("\xef\xbb\xbf0123456789abcdef")), `"0123456789abcdef"`},
		{"short binary lone surrogate", cat(b(131), bin("\xed\xa0\x80")), `"\ud800"`},
		{"atom nil", cat(b(131), atomNil), `null`},
		{"atom null utf8", b(131, 119, 4, 'n', 'u', 'l', 'l'), `null`},
		{"atom true", cat(b(131), atomTrue), `true`},
		{"atom false utf8", b(131, 118, 0, 5, 'f', 'a', 'l', 's', 'e'), `false`},
		{"atom other", b(131, 100, 0, 3, 'f', 'o', 'o'), `"foo"`},
		{"latin1 atom", b(131, 115, 1, 0xe9), `"é"`},
		{"nil", b(131, 106), `[]`},
		{"string ext", b(131, 107, 0, 2, 'a', 'b'), `[97,98]`},
		{"list", cat(b(131, 108, 0, 0, 0, 2, 97, 1), bin("a"), b(106)), `[1,"a"]`},
		{"improper list", b(131, 108, 0, 0, 0, 1, 97, 1, 97, 2), `[1,2]`},
		{"tuple", b(131, 104, 2, 97, 1, 97, 2), `[1,2]`},
		{"map", cat(b(131, 116, 0, 0, 0, 2), bin("a"), b(97, 1), b(115, 1, 'b'), atomNil), `{"a":1,"b":null}`},
		{"map snowflake value", cat(b(131, 116, 0, 0, 0, 1), bin("id"), snowflake), `{"id":"175928847299117063"}`},
		{"map repeated key", cat(b(131, 116, 0, 0, 0, 3), bin("a"), b(97, 1), bin("b"), b(97, 2), bin("a"), b(97, 3)), `{"a":3,"b":2}`},
		{"map __proto__", cat(b(131, 116, 0, 0, 0, 2), bin("__proto__"), b(97, 1), bin("x"), b(97, 2)), `{"x":2}`},
		{"map integer key", cat(b(131, 116, 0, 0, 0, 1), b(97, 7), b(97, 1)), `{"7":1}`},
		{"map null key", cat(b(131, 116, 0, 0, 0, 1), atomNil, b(97, 1)), `{"null":1}`},
		{"map list key", cat(b(131, 116, 0, 0, 0, 1), b(108, 0, 0, 0, 2, 97, 1), atomNil, b(106), b(97, 1)), `{"1,":1}`},
		{"map big key", cat(b(131, 116, 0, 0, 0, 1), snowflake, b(97, 1)), `{"175928847299117063":1}`},
		{"bit binary", b(131, 77, 0, 0, 0, 2, 3, 1, 2), `{"0":1,"1":2}`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := Transcode(nil, tt.in)
			if err != nil {
				t.Fatalf("Transcode(% x) error: %v", tt.in, err)
			}
			if string(got) != tt.want {
				t.Errorf("Transcode(% x) = %s; want %s", tt.in, got, tt.want)
			}
			if !json.Valid(got) {
				t.Errorf("Transcode(% x) = %s is not valid JSON", tt.in, got)
			}
		})
	}
}

func TestTranscodeErrors(t *testing.T) {
	for _, in := range [][]byte{
		{},
		{131},
		{131, 98, 0, 0},
		{131, 109, 0, 0, 0, 5, 'a'},
		{131, 108, 0, 0, 0, 1, 97, 1},
		{131, 116, 0, 0, 0, 1, 97, 1},
		{131, 99},
	} {
		if got, err := Transcode(nil, in); err == nil {
			t.Errorf("Transcode(% x) = %s; want error", in, got)
		}
	}
}

func TestTranscodeFields(t *testing.T) {
	msg, err := Marshal(Object{{"op", 0}, {"s", 42}, {"t", "READY"}, {"d", Object{{"v", 9}}}})
	if err != nil {
		t.Fatal(err)
	}
	fields, err := TranscodeFields(msg)
	if err != nil {
		t.Fatal(err)
	}
	want := []Field{{"op", json.RawMessage(`0`)}, {"s", json.RawMessage(`42`)}, {"t", json.RawMessage(`"READY"`)}, {"d", json.RawMessage(`{"v":9}`)}}
	if len(fields) != len(want) {
		t.Fatalf("TranscodeFields = %d fields; want %d", len(fields), len(want))
	}
	for i := range want {
		if fields[i].Key != want[i].Key || string(fields[i].Value) != string(want[i].Value) {
			t.Errorf("field %d = %s:%s; want %s:%s", i, fields[i].Key, fields[i].Value, want[i].Key, want[i].Value)
		}
	}
}

func TestRoundTrip(t *testing.T) {
	in := json.RawMessage(`{"token":"x","n":[0,255,256,-5,2147483648,9007199254740991,0.25,"é"],"o":{},"e":[],"z":null,"f":false}`)
	enc, err := Marshal(in)
	if err != nil {
		t.Fatal(err)
	}
	got, err := Transcode(nil, enc)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"token":"x","n":[0,255,256,-5,2147483648,"9007199254740991",0.25,"é"],"o":{},"e":[],"z":null,"f":false}`
	if string(got) != want {
		t.Errorf("round trip = %s; want %s", got, want)
	}
}

func TestAppendJSON(t *testing.T) {
	got, err := AppendJSON(nil, Object{{"b", []any{1.5, Undefined, math.NaN()}}, {"u", Undefined}, {"0", "x\n"}})
	if err != nil {
		t.Fatal(err)
	}
	if want := `{"0":"x\n","b":[1.5,null,null]}`; string(got) != want {
		t.Errorf("AppendJSON = %s; want %s", got, want)
	}
}

func FuzzTranscode(f *testing.F) {
	f.Add([]byte{131, 97, 5})
	f.Add(cat(b(131, 116, 0, 0, 0, 2), bin("a"), b(97, 1), bin("a"), b(110, 8, 0, 1, 2, 3, 4, 5, 6, 7, 8)))
	f.Add(cat(b(131, 116, 0, 0, 0, 1), b(108, 0, 0, 0, 1, 70, 0x7f, 0xf0, 0, 0, 0, 0, 0, 0, 106), b(106)))
	f.Add(b(131, 77, 0, 0, 0, 7, 9, 1, 2, 3, 4, 5, 6, 7))
	f.Add(cat(b(131), bin("\xf0\x80\x80")))
	f.Add(b(131, 115, 20, 0x80, 0x81, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x8b, 0x8c, 0x8d, 0x8e, 0x8f, 0x90, 0x91, 0x92, 0x93))
	f.Fuzz(func(t *testing.T, in []byte) {
		out, err := Transcode(nil, in)
		if err != nil {
			return
		}
		if !json.Valid(out) {
			t.Fatalf("Transcode(% x) = %q is not valid JSON", in, out)
		}
		if fields, err := TranscodeFields(in); err == nil {
			for _, fl := range fields {
				if !json.Valid(fl.Value) {
					t.Fatalf("TranscodeFields(% x) field %q = %q is not valid JSON", in, fl.Key, fl.Value)
				}
			}
		}
	})
}
