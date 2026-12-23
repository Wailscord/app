package etf

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"math/big"
	"slices"
	"strconv"
	"strings"
)

func Transcode(dst, src []byte) ([]byte, error) {
	d := decoder{src: src, out: dst}
	if len(src) > 0 && src[0] == tagVersion {
		d.pos = 1
	}
	if err := d.value(0); err != nil {
		return dst, err
	}
	return d.out, nil
}

type Field struct {
	Key   string
	Value json.RawMessage
}

func TranscodeFields(src []byte) ([]Field, error) {
	d := decoder{src: src, out: make([]byte, 0, len(src)+len(src)/2), keep: true}
	if len(src) > 0 && src[0] == tagVersion {
		d.pos = 1
	}
	if d.pos >= len(src) || src[d.pos] != tagMap {
		return nil, errors.New("etf: top-level term is not a map")
	}
	if err := d.value(0); err != nil {
		return nil, err
	}
	fields := make([]Field, len(d.spans))
	for i, s := range d.spans {
		var k string
		if err := json.Unmarshal(d.out[s.key:s.val-1], &k); err != nil {
			return nil, err
		}
		fields[i] = Field{Key: k, Value: d.out[s.val:s.end:s.end]}
	}
	return fields, nil
}

type span struct{ key, val, end int }

type decoder struct {
	src     []byte
	pos     int
	out     []byte
	spans   []span
	keyMode int
	keep    bool
}

func (d *decoder) need(n int) error {
	if n < 0 || len(d.src)-d.pos < n {
		return ErrTruncated
	}
	return nil
}

func (d *decoder) u8() (int, error) {
	if err := d.need(1); err != nil {
		return 0, err
	}
	d.pos++
	return int(d.src[d.pos-1]), nil
}

func (d *decoder) u16() (int, error) {
	if err := d.need(2); err != nil {
		return 0, err
	}
	d.pos += 2
	return int(binary.BigEndian.Uint16(d.src[d.pos-2:])), nil
}

func (d *decoder) u32() (int, error) {
	if err := d.need(4); err != nil {
		return 0, err
	}
	d.pos += 4
	return int(binary.BigEndian.Uint32(d.src[d.pos-4:])), nil
}

func (d *decoder) value(depth int) error {
	if depth > maxDepth {
		return ErrTooDeep
	}
	tag, err := d.u8()
	if err != nil {
		return err
	}
	switch tag {
	case tagNewFloat:
		if err := d.need(8); err != nil {
			return err
		}
		f := math.Float64frombits(binary.BigEndian.Uint64(d.src[d.pos:]))
		d.pos += 8
		d.float(f)
	case tagSmallInteger:
		v, err := d.u8()
		if err != nil {
			return err
		}
		d.out = strconv.AppendInt(d.out, int64(v), 10)
	case tagInteger:
		v, err := d.u32()
		if err != nil {
			return err
		}
		d.out = strconv.AppendInt(d.out, int64(int32(uint32(v))), 10)
	case tagAtom, tagSmallAtom, tagAtomUTF8, tagSmallAtomUTF8:
		return d.atom(tag)
	case tagSmallTuple, tagLargeTuple, tagList:
		return d.list(tag, depth)
	case tagNil:
		d.out = append(d.out, '[', ']')
	case tagString:
		return d.byteList()
	case tagBinary:
		n, err := d.u32()
		if err != nil {
			return err
		}
		if err := d.need(n); err != nil {
			return err
		}
		d.out = appendUTF8(d.out, d.src, d.pos, n)
		d.pos += n
	case tagBitBinary:
		return d.bitBinary()
	case tagSmallBig, tagLargeBig:
		return d.big(tag)
	case tagMap:
		return d.mapTerm(depth)
	default:
		return fmt.Errorf("etf: unexpected tag %d at offset %d", tag, d.pos-1)
	}
	return nil
}

func (d *decoder) float(f float64) {
	switch {
	case math.IsNaN(f) && d.keyMode > 0:
		d.out = append(d.out, `"NaN"`...)
	case math.IsInf(f, 1) && d.keyMode > 0:
		d.out = append(d.out, `"Infinity"`...)
	case math.IsInf(f, -1) && d.keyMode > 0:
		d.out = append(d.out, `"-Infinity"`...)
	default:
		d.out = appendJSONNumber(d.out, f)
	}
}

func (d *decoder) atom(tag int) error {
	var n int
	var err error
	if tag == tagAtom || tag == tagAtomUTF8 {
		n, err = d.u16()
	} else {
		n, err = d.u8()
	}
	if err != nil {
		return err
	}
	if err := d.need(n); err != nil {
		return err
	}
	b := d.src[d.pos : d.pos+n]
	switch string(b) {
	case "nil", "null":
		d.out = append(d.out, "null"...)
	case "true", "false":
		d.out = append(d.out, b...)
	default:
		if tag >= tagAtomUTF8 {
			d.out = appendUTF8(d.out, d.src, d.pos, n)
		} else {
			d.out = appendLatin1(d.out, b)
		}
	}
	d.pos += n
	return nil
}

func (d *decoder) list(tag, depth int) error {
	var n int
	var err error
	if tag == tagSmallTuple {
		n, err = d.u8()
	} else {
		n, err = d.u32()
	}
	if err != nil {
		return err
	}
	if err := d.need(n); err != nil {
		return err
	}
	d.out = append(d.out, '[')
	for i := range n {
		if i > 0 {
			d.out = append(d.out, ',')
		}
		if err := d.value(depth + 1); err != nil {
			return err
		}
	}
	if tag == tagList {
		if err := d.need(1); err != nil {
			return err
		}
		if d.src[d.pos] == tagNil {
			d.pos++
		} else {
			if n > 0 {
				d.out = append(d.out, ',')
			}
			if err := d.value(depth + 1); err != nil {
				return err
			}
		}
	}
	d.out = append(d.out, ']')
	return nil
}

func (d *decoder) byteList() error {
	n, err := d.u16()
	if err != nil {
		return err
	}
	if err := d.need(n); err != nil {
		return err
	}
	d.out = append(d.out, '[')
	for i, c := range d.src[d.pos : d.pos+n] {
		if i > 0 {
			d.out = append(d.out, ',')
		}
		d.out = strconv.AppendUint(d.out, uint64(c), 10)
	}
	d.out = append(d.out, ']')
	d.pos += n
	return nil
}

func (d *decoder) bitBinary() error {
	n, err := d.u32()
	if err != nil {
		return err
	}
	bits, err := d.u8()
	if err != nil {
		return err
	}
	if err := d.need(n); err != nil {
		return err
	}
	data := slices.Clone(d.src[d.pos : d.pos+n])
	d.pos += n
	if n >= 6 {
		shift := uint(8-bits) & 31
		data[n-6] = byte(int32(data[n-6]) >> shift)
	}
	if d.keyMode > 0 {
		d.out = append(d.out, '[')
		for i, c := range data {
			if i > 0 {
				d.out = append(d.out, ',')
			}
			d.out = strconv.AppendUint(d.out, uint64(c), 10)
		}
		d.out = append(d.out, ']')
		return nil
	}
	d.out = appendJSONBytes(d.out, data)
	return nil
}

func (d *decoder) big(tag int) error {
	var n int
	var err error
	if tag == tagSmallBig {
		n, err = d.u8()
	} else {
		n, err = d.u32()
	}
	if err != nil {
		return err
	}
	if err := d.need(n + 1); err != nil {
		return err
	}
	sign := d.src[d.pos]
	digits := d.src[d.pos+1 : d.pos+1+n]
	d.pos += n + 1
	neg := sign == 1
	if n <= 4 {
		var v uint64
		for i := n - 1; i >= 0; i-- {
			v = v<<8 | uint64(digits[i])
		}
		switch {
		case !neg || v == 0:
			d.out = strconv.AppendUint(d.out, v, 10)
		case v < 1<<31:
			d.out = append(d.out, '-')
			d.out = strconv.AppendUint(d.out, v, 10)
		default:
			d.out = append(d.out, '"', '-')
			d.out = strconv.AppendUint(d.out, v, 10)
			d.out = append(d.out, '"')
		}
		return nil
	}
	d.out = append(d.out, '"')
	if n <= 8 {
		var v uint64
		for i := n - 1; i >= 0; i-- {
			v = v<<8 | uint64(digits[i])
		}
		if neg && v != 0 {
			d.out = append(d.out, '-')
		}
		d.out = strconv.AppendUint(d.out, v, 10)
	} else {
		be := make([]byte, n)
		for i, c := range digits {
			be[n-1-i] = c
		}
		v := new(big.Int).SetBytes(be)
		if neg {
			v.Neg(v)
		}
		d.out = v.Append(d.out, 10)
	}
	d.out = append(d.out, '"')
	return nil
}

func (d *decoder) mapTerm(depth int) error {
	n, err := d.u32()
	if err != nil {
		return err
	}
	if err := d.need(n); err != nil {
		return err
	}
	keep := d.keep && depth == 0
	start := len(d.out)
	base := len(d.spans)
	d.out = append(d.out, '{')
	for i := range n {
		if i > 0 {
			d.out = append(d.out, ',')
		}
		ks := len(d.out)
		if err := d.key(depth + 1); err != nil {
			return err
		}
		d.out = append(d.out, ':')
		vs := len(d.out)
		if err := d.value(depth + 1); err != nil {
			return err
		}
		d.spans = append(d.spans, span{ks, vs, len(d.out)})
	}
	d.out = append(d.out, '}')
	if d.needsMerge(d.spans[base:]) {
		d.merge(start, base)
	}
	if !keep {
		d.spans = d.spans[:base]
	}
	return nil
}

func (d *decoder) keyBytes(s span) []byte { return d.out[s.key : s.val-1] }

func (d *decoder) needsMerge(spans []span) bool {
	for i, s := range spans {
		k := d.keyBytes(s)
		if string(k) == `"__proto__"` {
			return true
		}
		if len(spans) <= 16 {
			for _, p := range spans[:i] {
				if bytes.Equal(d.keyBytes(p), k) {
					return true
				}
			}
		}
	}
	if len(spans) <= 16 {
		return false
	}
	seen := make(map[string]struct{}, len(spans))
	for _, s := range spans {
		k := string(d.keyBytes(s))
		if _, dup := seen[k]; dup {
			return true
		}
		seen[k] = struct{}{}
	}
	return false
}

func (d *decoder) merge(start, base int) {
	spans := d.spans[base:]
	pos := make(map[string]int, len(spans))
	var order []span
	for _, s := range spans {
		k := string(d.keyBytes(s))
		if k == `"__proto__"` {
			continue
		}
		if i, ok := pos[k]; ok {
			order[i] = s
			continue
		}
		pos[k] = len(order)
		order = append(order, s)
	}
	obj := make([]byte, 0, len(d.out)-start)
	obj = append(obj, '{')
	merged := make([]span, 0, len(order))
	for i, s := range order {
		if i > 0 {
			obj = append(obj, ',')
		}
		ks := start + len(obj)
		obj = append(obj, d.out[s.key:s.val]...)
		vs := start + len(obj)
		obj = append(obj, d.out[s.val:s.end]...)
		merged = append(merged, span{ks, vs, start + len(obj)})
	}
	obj = append(obj, '}')
	d.out = append(d.out[:start], obj...)
	d.spans = append(d.spans[:base], merged...)
}

func (d *decoder) key(depth int) error {
	if err := d.need(1); err != nil {
		return err
	}
	switch d.src[d.pos] {
	case tagBinary, tagAtom, tagSmallAtom, tagAtomUTF8, tagSmallAtomUTF8:
		mark := len(d.out)
		if err := d.value(depth); err != nil {
			return err
		}
		if d.out[mark] == '"' {
			return nil
		}
		lit := string(d.out[mark:])
		d.out = append(d.out[:mark], '"')
		d.out = append(d.out, lit...)
		d.out = append(d.out, '"')
		return nil
	}
	mark := len(d.out)
	d.keyMode++
	err := d.value(depth)
	d.keyMode--
	if err != nil {
		return err
	}
	k, err := propertyKey(d.out[mark:])
	if err != nil {
		return err
	}
	d.out = appendQuoted(d.out[:mark], k)
	return nil
}

func propertyKey(js []byte) (string, error) {
	dec := json.NewDecoder(bytes.NewReader(js))
	dec.UseNumber()
	var v any
	if err := dec.Decode(&v); err != nil {
		return "", err
	}
	if v == nil {
		return "null", nil
	}
	return jsString(v), nil
}

func jsString(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case json.Number:
		return string(x)
	case bool:
		return strconv.FormatBool(x)
	case []any:
		parts := make([]string, len(x))
		for i, e := range x {
			parts[i] = jsString(e)
		}
		return strings.Join(parts, ",")
	default:
		return "[object Object]"
	}
}
