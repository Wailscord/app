package etf

import (
	"encoding"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"reflect"
	"slices"
	"strconv"
	"unicode/utf8"
)

func AppendJSON(dst []byte, v any) ([]byte, error) {
	if v == Undefined {
		return dst, errors.New("etf: undefined has no JSON form")
	}
	return appendJSON(dst, v, 0)
}

func appendJSON(dst []byte, v any, depth int) ([]byte, error) {
	if depth > maxDepth {
		return dst, ErrTooDeep
	}
	switch x := v.(type) {
	case nil, undefinedValue:
		return append(dst, "null"...), nil
	case bool:
		return strconv.AppendBool(dst, x), nil
	case string:
		return appendQuoted(dst, x), nil
	case int:
		return appendJSONInt(dst, int64(x)), nil
	case int8:
		return appendJSONInt(dst, int64(x)), nil
	case int16:
		return appendJSONInt(dst, int64(x)), nil
	case int32:
		return appendJSONInt(dst, int64(x)), nil
	case int64:
		return appendJSONInt(dst, x), nil
	case uint:
		return appendJSONUint(dst, uint64(x)), nil
	case uint8:
		return appendJSONUint(dst, uint64(x)), nil
	case uint16:
		return appendJSONUint(dst, uint64(x)), nil
	case uint32:
		return appendJSONUint(dst, uint64(x)), nil
	case uint64:
		return appendJSONUint(dst, x), nil
	case float32:
		return appendJSONNumber(dst, float64(x)), nil
	case float64:
		return appendJSONNumber(dst, x), nil
	case json.Number:
		f, err := parseJSONNumber(string(x))
		if err != nil {
			return dst, err
		}
		return appendJSONNumber(dst, f), nil
	case json.RawMessage:
		return appendJSONText(dst, x, depth)
	case []byte:
		return appendJSONBytes(dst, x), nil
	case Object:
		return appendJSONObject(dst, x, depth)
	case []any:
		return appendJSONArray(dst, len(x), func(i int) any { return x[i] }, depth)
	case map[string]any:
		return appendJSONObject(dst, sortedObject(x), depth)
	case json.Marshaler:
		b, err := x.MarshalJSON()
		if err != nil {
			return dst, err
		}
		return appendJSONText(dst, b, depth)
	case encoding.TextMarshaler:
		b, err := x.MarshalText()
		if err != nil {
			return dst, err
		}
		return appendQuoted(dst, string(b)), nil
	}
	return appendJSONReflect(dst, v, depth)
}

func appendJSONBytes(dst, b []byte) []byte {
	dst = append(dst, '{')
	for i, c := range b {
		if i > 0 {
			dst = append(dst, ',')
		}
		dst = append(dst, '"')
		dst = strconv.AppendInt(dst, int64(i), 10)
		dst = append(dst, '"', ':')
		dst = strconv.AppendUint(dst, uint64(c), 10)
	}
	return append(dst, '}')
}

func appendJSONReflect(dst []byte, v any, depth int) ([]byte, error) {
	rv := reflect.ValueOf(v)
	switch rv.Kind() {
	case reflect.Pointer, reflect.Interface:
		if rv.IsNil() {
			return append(dst, "null"...), nil
		}
		return appendJSON(dst, rv.Elem().Interface(), depth+1)
	case reflect.Bool:
		return strconv.AppendBool(dst, rv.Bool()), nil
	case reflect.String:
		return appendQuoted(dst, rv.String()), nil
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return appendJSONInt(dst, rv.Int()), nil
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Uintptr:
		return appendJSONUint(dst, rv.Uint()), nil
	case reflect.Float32, reflect.Float64:
		return appendJSONNumber(dst, rv.Float()), nil
	case reflect.Slice:
		if rv.IsNil() {
			return append(dst, "null"...), nil
		}
		if rv.Type().Elem().Kind() == reflect.Uint8 {
			return appendJSON(dst, rv.Bytes(), depth)
		}
		return appendJSONArray(dst, rv.Len(), func(i int) any { return rv.Index(i).Interface() }, depth)
	case reflect.Array:
		return appendJSONArray(dst, rv.Len(), func(i int) any { return rv.Index(i).Interface() }, depth)
	case reflect.Map:
		if rv.IsNil() {
			return append(dst, "null"...), nil
		}
		if rv.Type().Key().Kind() == reflect.String {
			o := make(Object, 0, rv.Len())
			for it := rv.MapRange(); it.Next(); {
				o = append(o, Member{it.Key().String(), it.Value().Interface()})
			}
			slices.SortFunc(o, func(a, b Member) int { return compareStrings(a.Key, b.Key) })
			return appendJSONObject(dst, o, depth)
		}
	}
	b, err := json.Marshal(v)
	if err != nil {
		return dst, fmt.Errorf("etf: %w", err)
	}
	return appendJSONText(dst, b, depth)
}

func appendJSONText(dst, b []byte, depth int) ([]byte, error) {
	v, err := parseJSON(b)
	if err != nil {
		return dst, err
	}
	return appendJSON(dst, v, depth)
}

func appendJSONObject(dst []byte, o Object, depth int) ([]byte, error) {
	dst = append(dst, '{')
	first := true
	for _, m := range jsOrder(o) {
		if m.Value == Undefined {
			continue
		}
		if !first {
			dst = append(dst, ',')
		}
		first = false
		dst = appendQuoted(dst, m.Key)
		dst = append(dst, ':')
		var err error
		if dst, err = appendJSON(dst, m.Value, depth+1); err != nil {
			return dst, err
		}
	}
	return append(dst, '}'), nil
}

func appendJSONArray(dst []byte, n int, at func(int) any, depth int) ([]byte, error) {
	dst = append(dst, '[')
	for i := range n {
		if i > 0 {
			dst = append(dst, ',')
		}
		var err error
		if dst, err = appendJSON(dst, at(i), depth+1); err != nil {
			return dst, err
		}
	}
	return append(dst, ']'), nil
}

func appendJSONInt(dst []byte, v int64) []byte {
	if v >= -maxSafeInteger && v <= maxSafeInteger {
		return strconv.AppendInt(dst, v, 10)
	}
	return appendJSONNumber(dst, float64(v))
}

func appendJSONUint(dst []byte, v uint64) []byte {
	if v <= maxSafeInteger {
		return strconv.AppendUint(dst, v, 10)
	}
	return appendJSONNumber(dst, float64(v))
}

func appendJSONNumber(dst []byte, f float64) []byte {
	if math.IsNaN(f) || math.IsInf(f, 0) {
		return append(dst, "null"...)
	}
	return appendJSNumber(dst, f)
}

func appendJSNumber(dst []byte, f float64) []byte {
	if f == 0 {
		return append(dst, '0')
	}
	if f < 0 {
		dst = append(dst, '-')
		f = -f
	}
	var tmp [32]byte
	e := strconv.AppendFloat(tmp[:0], f, 'e', -1, 64)
	mant, exp, _ := cutByte(e, 'e')
	digits := make([]byte, 0, len(mant))
	for _, c := range mant {
		if c != '.' {
			digits = append(digits, c)
		}
	}
	x, _ := strconv.Atoi(string(exp))
	k := len(digits)
	n := x + 1
	switch {
	case k <= n && n <= 21:
		dst = append(dst, digits...)
		for range n - k {
			dst = append(dst, '0')
		}
	case 0 < n && n <= 21:
		dst = append(dst, digits[:n]...)
		dst = append(dst, '.')
		dst = append(dst, digits[n:]...)
	case -6 < n && n <= 0:
		dst = append(dst, '0', '.')
		for range -n {
			dst = append(dst, '0')
		}
		dst = append(dst, digits...)
	default:
		dst = append(dst, digits[0])
		if k > 1 {
			dst = append(dst, '.')
			dst = append(dst, digits[1:]...)
		}
		dst = append(dst, 'e')
		if n-1 >= 0 {
			dst = append(dst, '+')
		}
		dst = strconv.AppendInt(dst, int64(n-1), 10)
	}
	return dst
}

func cutByte(b []byte, sep byte) (before, after []byte, found bool) {
	for i, c := range b {
		if c == sep {
			return b[:i], b[i+1:], true
		}
	}
	return b, nil, false
}

const hexDigits = "0123456789abcdef"

func appendQuoted(dst []byte, s string) []byte {
	dst = append(dst, '"')
	start := 0
	for i := 0; i < len(s); {
		c := s[i]
		if c >= utf8.RuneSelf {
			r, size := utf8.DecodeRuneInString(s[i:])
			if r == utf8.RuneError && size == 1 {
				dst = append(dst, s[start:i]...)
				dst = append(dst, "\ufffd"...)
				i++
				start = i
				continue
			}
			i += size
			continue
		}
		if c >= 0x20 && c != '"' && c != '\\' {
			i++
			continue
		}
		dst = append(dst, s[start:i]...)
		dst = appendEscape(dst, rune(c))
		i++
		start = i
	}
	dst = append(dst, s[start:]...)
	return append(dst, '"')
}

func appendEscape(dst []byte, c rune) []byte {
	switch c {
	case '"':
		return append(dst, '\\', '"')
	case '\\':
		return append(dst, '\\', '\\')
	case '\b':
		return append(dst, '\\', 'b')
	case '\f':
		return append(dst, '\\', 'f')
	case '\n':
		return append(dst, '\\', 'n')
	case '\r':
		return append(dst, '\\', 'r')
	case '\t':
		return append(dst, '\\', 't')
	}
	return append(dst, '\\', 'u', hexDigits[c>>12&0xf], hexDigits[c>>8&0xf], hexDigits[c>>4&0xf], hexDigits[c&0xf])
}
