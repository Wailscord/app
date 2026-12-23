package identity

import (
	"bytes"
	"encoding/json"
	"maps"
	"slices"
)

type undefinedValue struct{}

var undefined = undefinedValue{}

type props struct {
	keys []string
	vals map[string]any
}

func newProps() props {
	return props{vals: make(map[string]any)}
}

func (p *props) set(key string, v any) {
	if _, ok := p.vals[key]; !ok {
		p.keys = append(p.keys, key)
	}
	p.vals[key] = v
}

func (p *props) get(key string) any {
	if v, ok := p.vals[key]; ok {
		return v
	}
	return undefined
}

func (p *props) clone() props {
	return props{keys: slices.Clone(p.keys), vals: maps.Clone(p.vals)}
}

func (p *props) marshal() []byte {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	out := []byte{'{'}
	first := true
	for _, k := range p.keys {
		v := p.vals[k]
		if v == undefined {
			continue
		}
		if !first {
			out = append(out, ',')
		}
		first = false
		out = appendJSON(out, enc, &buf, k)
		out = append(out, ':')
		out = appendJSON(out, enc, &buf, v)
	}
	return append(out, '}')
}

func appendJSON(out []byte, enc *json.Encoder, buf *bytes.Buffer, v any) []byte {
	buf.Reset()
	if err := enc.Encode(v); err != nil {
		panic("identity: encode property: " + err.Error())
	}
	return append(out, bytes.TrimSuffix(buf.Bytes(), []byte{'\n'})...)
}
