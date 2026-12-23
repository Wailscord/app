package httpx

import (
	"net/url"
	"strings"
)

type field struct {
	name  string
	value string
}

type requestKind int

const (
	kindXHR requestKind = iota
	kindNavigate
	kindImage
	kindFont
	kindStyle
	kindVideo
	kindAudio
)

type headerSpec struct {
	kind        requestKind
	method      string
	url         *url.URL
	author      []field
	cookie      string
	rangeHeader string
	referer     string
	overrides   []field
}

func valueOf(fields []field, name string) (string, bool) {
	for _, f := range fields {
		if strings.EqualFold(f.name, name) {
			return f.value, true
		}
	}
	return "", false
}
