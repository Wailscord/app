package rest

import (
	"strconv"
	"strings"
	"time"

	"github.com/Wailscord/app/sdk/snowflake"
)

type QueryParam struct {
	Key   string
	Value string
}

type Query []QueryParam

func (q *Query) Add(key, value string) { *q = append(*q, QueryParam{Key: key, Value: value}) }

func (q Query) Encode() string {
	var b strings.Builder
	for i, p := range q {
		if i > 0 {
			b.WriteByte('&')
		}
		b.WriteString(encodeURI(p.Key))
		b.WriteByte('=')
		b.WriteString(encodeURIComponent(p.Value))
	}
	return b.String()
}

func (q *Query) str(key, value string) {
	if value != "" {
		q.Add(key, value)
	}
}

func (q *Query) id(key string, v snowflake.ID) {
	if !v.IsZero() {
		q.Add(key, v.String())
	}
}

func (q *Query) num(key string, v int) {
	if v != 0 {
		q.Add(key, strconv.Itoa(v))
	}
}

func (q *Query) boolean(key string, v bool) { q.Add(key, strconv.FormatBool(v)) }

func (q *Query) optBool(key string, v *bool) {
	if v != nil {
		q.boolean(key, *v)
	}
}

func withQuery(path string, q Query) string {
	if len(q) == 0 {
		return path
	}
	sep := "?"
	if strings.Contains(path, "?") {
		sep = "&"
	}
	return path + sep + q.Encode()
}

func isoTime(t time.Time) string { return t.UTC().Format("2006-01-02T15:04:05.000Z") }

const upperHex = "0123456789ABCDEF"

func escape(s string, keep func(byte) bool) string {
	n := 0
	for i := range len(s) {
		if !keep(s[i]) {
			n++
		}
	}
	if n == 0 {
		return s
	}
	b := make([]byte, 0, len(s)+2*n)
	for i := range len(s) {
		c := s[i]
		if keep(c) {
			b = append(b, c)
			continue
		}
		b = append(b, '%', upperHex[c>>4], upperHex[c&15])
	}
	return string(b)
}

func isAlnum(c byte) bool {
	return 'a' <= c && c <= 'z' || 'A' <= c && c <= 'Z' || '0' <= c && c <= '9'
}

func encodeURIComponent(s string) string {
	return escape(s, func(c byte) bool { return isAlnum(c) || strings.IndexByte("-_.!~*'()", c) >= 0 })
}

func encodeURI(s string) string {
	return escape(s, func(c byte) bool { return isAlnum(c) || strings.IndexByte("-_.!~*'();,/?:@&=+$#", c) >= 0 })
}

func pathSegment(s string) string {
	return escape(s, func(c byte) bool { return c > 0x20 && c < 0x7f && strings.IndexByte("\"#<>?`{}", c) < 0 })
}
