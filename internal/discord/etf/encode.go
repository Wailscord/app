package etf

import (
	"bytes"
	"encoding"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"reflect"
	"slices"
	"strconv"
)

type Object []Member

type Member struct {
	Key   string
	Value any
}

type undefinedValue struct{}

var Undefined any = undefinedValue{}

func (o Object) MarshalJSON() ([]byte, error) {
	return AppendJSON(nil, o)
}

func Marshal(v any) ([]byte, error) {
	e := encoder{buf: make([]byte, 1, 128)}
	e.buf[0] = tagVersion
	if err := e.value(v, 0); err != nil {
		return nil, err
	}
	return e.buf, nil
}

type encoder struct {
	buf []byte
}

func (e *encoder) value(v any, depth int) error {
	if depth > maxDepth {
		return ErrTooDeep
	}
	switch x := v.(type) {
	case nil:
		e.null()
	case undefinedValue:
		e.buf = append(e.buf, tagSmallAtom, 9)
		e.buf = append(e.buf, "undefined"...)
	case bool:
		e.bool(x)
	case string:
		e.binary(x)
	case int:
		e.int(int64(x))
	case int8:
		e.int(int64(x))
	case int16:
		e.int(int64(x))
	case int32:
		e.int(int64(x))
	case int64:
		e.int(x)
	case uint:
		e.uint(uint64(x))
	case uint8:
		e.uint(uint64(x))
	case uint16:
		e.uint(uint64(x))
	case uint32:
		e.uint(uint64(x))
	case uint64:
		e.uint(x)
	case float32:
		e.number(float64(x))
	case float64:
		e.number(x)
	case json.Number:
		f, err := parseJSONNumber(string(x))
		if err != nil {
			return err
		}
		e.number(f)
	case json.RawMessage:
		return e.json(x, depth)
	case []byte:
		e.buf = append(e.buf, tagBinary)
		e.buf = binary.BigEndian.AppendUint32(e.buf, uint32(len(x)))
		e.buf = append(e.buf, x...)
	case Object:
		return e.object(x, depth)
	case []any:
		return e.array(len(x), func(i int) any { return x[i] }, depth)
	case map[string]any:
		return e.object(sortedObject(x), depth)
	case json.Marshaler:
		b, err := x.MarshalJSON()
		if err != nil {
			return err
		}
		return e.json(b, depth)
	case encoding.TextMarshaler:
		b, err := x.MarshalText()
		if err != nil {
			return err
		}
		e.binary(string(b))
	default:
		return e.reflect(reflect.ValueOf(v), depth)
	}
	return nil
}

func (e *encoder) reflect(rv reflect.Value, depth int) error {
	switch rv.Kind() {
	case reflect.Pointer, reflect.Interface:
		if rv.IsNil() {
			e.null()
			return nil
		}
		return e.value(rv.Elem().Interface(), depth+1)
	case reflect.Bool:
		e.bool(rv.Bool())
	case reflect.String:
		e.binary(rv.String())
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		e.int(rv.Int())
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Uintptr:
		e.uint(rv.Uint())
	case reflect.Float32, reflect.Float64:
		e.number(rv.Float())
	case reflect.Slice:
		if rv.IsNil() {
			e.null()
			return nil
		}
		if rv.Type().Elem().Kind() == reflect.Uint8 {
			return e.value(rv.Bytes(), depth)
		}
		return e.array(rv.Len(), func(i int) any { return rv.Index(i).Interface() }, depth)
	case reflect.Array:
		return e.array(rv.Len(), func(i int) any { return rv.Index(i).Interface() }, depth)
	case reflect.Map:
		if rv.IsNil() {
			e.null()
			return nil
		}
		if rv.Type().Key().Kind() == reflect.String {
			o := make(Object, 0, rv.Len())
			for it := rv.MapRange(); it.Next(); {
				o = append(o, Member{it.Key().String(), it.Value().Interface()})
			}
			slices.SortFunc(o, func(a, b Member) int { return compareStrings(a.Key, b.Key) })
			return e.object(o, depth)
		}
		fallthrough
	default:
		b, err := json.Marshal(rv.Interface())
		if err != nil {
			return fmt.Errorf("etf: %w", err)
		}
		return e.json(b, depth)
	}
	return nil
}

func compareStrings(a, b string) int {
	switch {
	case a < b:
		return -1
	case a > b:
		return 1
	}
	return 0
}

func sortedObject(m map[string]any) Object {
	o := make(Object, 0, len(m))
	for k, v := range m {
		o = append(o, Member{k, v})
	}
	slices.SortFunc(o, func(a, b Member) int { return compareStrings(a.Key, b.Key) })
	return o
}

func (e *encoder) null() {
	e.buf = append(e.buf, tagSmallAtom, 3, 'n', 'i', 'l')
}

func (e *encoder) bool(b bool) {
	if b {
		e.buf = append(e.buf, tagSmallAtom, 4, 't', 'r', 'u', 'e')
		return
	}
	e.buf = append(e.buf, tagSmallAtom, 5, 'f', 'a', 'l', 's', 'e')
}

func (e *encoder) binary(s string) {
	e.buf = append(e.buf, tagBinary)
	e.buf = binary.BigEndian.AppendUint32(e.buf, uint32(len(s)))
	e.buf = append(e.buf, s...)
}

func (e *encoder) int(v int64) {
	if v >= 0 && v < 256 {
		e.buf = append(e.buf, tagSmallInteger, byte(v))
		return
	}
	abs := uint64(v)
	if v < 0 {
		abs = -abs
	}
	switch {
	case abs < 1<<31:
		e.buf = append(e.buf, tagInteger)
		e.buf = binary.BigEndian.AppendUint32(e.buf, uint32(int32(v)))
	case abs <= maxSafeInteger:
		sign := byte(0)
		if v < 0 {
			sign = 1
		}
		hi := abs >> 32
		var n byte
		switch {
		case hi == 0:
			n = 4
		case hi < 1<<8:
			n = 5
		case hi < 1<<16:
			n = 6
		default:
			n = 7
		}
		e.buf = append(e.buf, tagSmallBig, n, sign)
		e.buf = binary.LittleEndian.AppendUint32(e.buf, uint32(abs))
		for i := range n - 4 {
			e.buf = append(e.buf, byte(hi>>(8*i)))
		}
	default:
		e.float(float64(v))
	}
}

func (e *encoder) uint(v uint64) {
	if v <= math.MaxInt64 {
		e.int(int64(v))
		return
	}
	e.float(float64(v))
}

func (e *encoder) float(f float64) {
	e.buf = append(e.buf, tagNewFloat)
	e.buf = binary.BigEndian.AppendUint64(e.buf, math.Float64bits(f))
}

func (e *encoder) number(f float64) {
	switch {
	case math.IsNaN(f):
		e.buf = append(e.buf, tagSmallAtom, 'n', 'a', 'n')
	case math.IsInf(f, 1):
		e.buf = append(e.buf, tagSmallAtom)
		e.buf = append(e.buf, "posi_ive_infinity"...)
	case math.IsInf(f, -1):
		e.buf = append(e.buf, tagSmallAtom)
		e.buf = append(e.buf, "nega_ive_infinity"...)
	case f == math.Trunc(f) && math.Abs(f) <= maxSafeInteger:
		e.int(int64(f))
	default:
		e.float(f)
	}
}

func (e *encoder) array(n int, at func(int) any, depth int) error {
	if n == 0 {
		e.buf = append(e.buf, tagNil)
		return nil
	}
	e.buf = append(e.buf, tagList)
	e.buf = binary.BigEndian.AppendUint32(e.buf, uint32(n))
	for i := range n {
		v := at(i)
		if v == Undefined {
			v = nil
		}
		if err := e.value(v, depth+1); err != nil {
			return err
		}
	}
	e.buf = append(e.buf, tagNil)
	return nil
}

func (e *encoder) object(o Object, depth int) error {
	o = jsOrder(o)
	e.buf = append(e.buf, tagMap)
	e.buf = binary.BigEndian.AppendUint32(e.buf, uint32(len(o)))
	for _, m := range o {
		e.binary(m.Key)
		v := m.Value
		if v == Undefined {
			v = nil
		}
		if err := e.value(v, depth+1); err != nil {
			return err
		}
	}
	return nil
}

func (e *encoder) json(b []byte, depth int) error {
	v, err := parseJSON(b)
	if err != nil {
		return err
	}
	return e.value(v, depth)
}

func jsOrder(o Object) Object {
	needed := false
	for i, m := range o {
		if isArrayIndex(m.Key) {
			needed = true
			break
		}
		if len(o) <= 16 {
			for _, p := range o[:i] {
				if p.Key == m.Key {
					needed = true
					break
				}
			}
		}
	}
	if !needed && len(o) > 16 {
		seen := make(map[string]struct{}, len(o))
		for _, m := range o {
			if _, dup := seen[m.Key]; dup {
				needed = true
				break
			}
			seen[m.Key] = struct{}{}
		}
	}
	if !needed {
		return o
	}
	pos := make(map[string]int, len(o))
	merged := make(Object, 0, len(o))
	for _, m := range o {
		if i, ok := pos[m.Key]; ok {
			merged[i].Value = m.Value
			continue
		}
		pos[m.Key] = len(merged)
		merged = append(merged, m)
	}
	var index, named Object
	for _, m := range merged {
		if isArrayIndex(m.Key) {
			index = append(index, m)
		} else {
			named = append(named, m)
		}
	}
	slices.SortStableFunc(index, func(a, b Member) int {
		x, _ := strconv.ParseUint(a.Key, 10, 32)
		y, _ := strconv.ParseUint(b.Key, 10, 32)
		return compareUints(x, y)
	})
	return append(index, named...)
}

func compareUints(a, b uint64) int {
	switch {
	case a < b:
		return -1
	case a > b:
		return 1
	}
	return 0
}

func isArrayIndex(k string) bool {
	if k == "" || len(k) > 10 || (k[0] == '0' && len(k) > 1) {
		return false
	}
	for i := range len(k) {
		if k[i] < '0' || k[i] > '9' {
			return false
		}
	}
	n, err := strconv.ParseUint(k, 10, 64)
	return err == nil && n < math.MaxUint32
}

func parseJSON(b []byte) (any, error) {
	dec := json.NewDecoder(bytes.NewReader(b))
	dec.UseNumber()
	v, err := parseJSONValue(dec, 0)
	if err != nil {
		return nil, fmt.Errorf("etf: parse JSON: %w", err)
	}
	if _, err := dec.Token(); err == nil {
		return nil, errors.New("etf: parse JSON: trailing data")
	}
	return v, nil
}

func parseJSONValue(dec *json.Decoder, depth int) (any, error) {
	if depth > maxDepth {
		return nil, ErrTooDeep
	}
	tok, err := dec.Token()
	if err != nil {
		return nil, err
	}
	switch t := tok.(type) {
	case json.Delim:
		switch t {
		case '{':
			o := Object{}
			for dec.More() {
				k, err := dec.Token()
				if err != nil {
					return nil, err
				}
				v, err := parseJSONValue(dec, depth+1)
				if err != nil {
					return nil, err
				}
				o = append(o, Member{k.(string), v})
			}
			_, err := dec.Token()
			return o, err
		case '[':
			a := []any{}
			for dec.More() {
				v, err := parseJSONValue(dec, depth+1)
				if err != nil {
					return nil, err
				}
				a = append(a, v)
			}
			_, err := dec.Token()
			return a, err
		}
		return nil, fmt.Errorf("unexpected %v", t)
	case json.Number:
		return parseJSONNumber(string(t))
	default:
		return t, nil
	}
}

func parseJSONNumber(s string) (float64, error) {
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		if ne, ok := errors.AsType[*strconv.NumError](err); ok && ne.Err == strconv.ErrRange {
			return f, nil
		}
		return 0, err
	}
	return f, nil
}
