package httpx

import (
	"net/url"
	"slices"
	"strings"

	"github.com/Wailscord/app/internal/discord/identity"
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

const (
	acceptEncoding      = "gzip, deflate, br, zstd"
	acceptEncodingMedia = "identity;q=1, *;q=0"
	acceptImage         = "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8"
	acceptDocument      = "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7"
	acceptStyle         = "text/css,*/*;q=0.1"
)

var blinkAdded = []string{"sec-ch-ua", "sec-ch-ua-mobile", "sec-ch-ua-platform", "User-Agent"}

func xhrHeaderMapOrder(author []string) []string {
	return blinkOrder(blinkOrder(author), blinkAdded)
}

func sameOrigin(u *url.URL) bool {
	return u.Scheme == "https" && u.Host == "discord.com"
}

func fetchSite(u *url.URL) string {
	switch {
	case sameOrigin(u):
		return "same-origin"
	case contextFor(u) == contextSameSite:
		return "same-site"
	default:
		return "cross-site"
	}
}

func referrer(id *identity.Identity, u *url.URL) string {
	if sameOrigin(u) {
		return id.Referer()
	}
	return identity.Origin + "/"
}

type headerSpec struct {
	kind        requestKind
	method      string
	url         *url.URL
	author      []field
	cookie      string
	rangeHeader string
	referer     string
}

func valueOf(fields []field, name string) (string, bool) {
	for _, f := range fields {
		if strings.EqualFold(f.name, name) {
			return f.value, true
		}
	}
	return "", false
}

func browserHeaders(id *identity.Identity, s headerSpec) []field {
	if s.kind == kindNavigate {
		return navigationHeaders(id, s)
	}
	values := map[string]string{
		"sec-ch-ua":          id.SecCHUA(),
		"sec-ch-ua-mobile":   id.SecCHUAMobile(),
		"sec-ch-ua-platform": id.SecCHUAPlatform(),
		"user-agent":         id.UserAgent(),
	}
	authorNames := make([]string, 0, len(s.author))
	for _, f := range s.author {
		authorNames = append(authorNames, f.name)
		values[strings.ToLower(f.name)] = f.value
	}
	site := fetchSite(s.url)
	var order []string
	switch s.kind {
	case kindXHR:
		order = xhrHeaderMapOrder(authorNames)
	case kindFont:
		values["origin"] = identity.Origin
		order = blinkOrder(append([]string{"Origin"}, authorNames...), blinkAdded)
	case kindVideo, kindAudio:
		values["accept-encoding"] = acceptEncodingMedia
		order = blinkOrder(append([]string{"Accept-Encoding"}, authorNames...), blinkAdded)
	default:
		order = blinkOrder(authorNames, blinkAdded)
	}
	out := make([]field, 0, len(order)+12)
	inMap := func(name string) bool {
		return slices.ContainsFunc(order, func(n string) bool { return strings.EqualFold(n, name) })
	}
	for _, n := range order {
		out = append(out, field{strings.ToLower(n), values[strings.ToLower(n)]})
	}
	add := func(name, value string) {
		if !inMap(name) {
			out = append(out, field{name, value})
		}
	}
	switch s.kind {
	case kindXHR:
		add("accept", "*/*")
		if (s.method != "GET" && s.method != "HEAD") || site != "same-origin" {
			add("origin", identity.Origin)
		}
	case kindImage:
		add("accept", acceptImage)
	case kindStyle:
		add("accept", acceptStyle)
	default:
		add("accept", "*/*")
	}
	add("sec-fetch-site", site)
	mode, dest := fetchModeDest(s.kind)
	add("sec-fetch-mode", mode)
	add("sec-fetch-dest", dest)
	if mode == "no-cors" && site == "cross-site" {
		add("sec-fetch-storage-access", "active")
	}
	ref := s.referer
	if ref == "" {
		ref = referrer(id, s.url)
	}
	add("referer", ref)
	add("accept-encoding", acceptEncoding)
	add("accept-language", id.NetworkAcceptLanguage())
	if s.cookie != "" {
		out = append(out, field{"cookie", s.cookie})
	}
	if s.rangeHeader != "" {
		out = append(out, field{"range", s.rangeHeader})
	}
	out = append(out, field{"priority", priorityFor(s.kind)})
	return out
}

func fetchModeDest(k requestKind) (mode, dest string) {
	switch k {
	case kindXHR:
		return "cors", "empty"
	case kindFont:
		return "cors", "font"
	case kindImage:
		return "no-cors", "image"
	case kindStyle:
		return "no-cors", "style"
	case kindVideo:
		return "no-cors", "video"
	case kindAudio:
		return "no-cors", "audio"
	default:
		return "no-cors", "empty"
	}
}

func priorityFor(k requestKind) string {
	switch k {
	case kindXHR, kindImage:
		return "u=1, i"
	case kindFont, kindStyle:
		return "u=0"
	case kindNavigate:
		return "u=0, i"
	default:
		return "i"
	}
}

func navigationHeaders(id *identity.Identity, s headerSpec) []field {
	out := []field{
		{"upgrade-insecure-requests", "1"},
		{"user-agent", id.UserAgent()},
		{"accept", acceptDocument},
		{"sec-fetch-site", "none"},
		{"sec-fetch-mode", "navigate"},
		{"sec-fetch-user", "?1"},
		{"sec-fetch-dest", "document"},
		{"accept-encoding", acceptEncoding},
		{"accept-language", id.NetworkAcceptLanguage()},
	}
	if s.cookie != "" {
		out = append(out, field{"cookie", s.cookie})
	}
	return append(out, field{"priority", priorityFor(kindNavigate)})
}

func override(fields []field, extra []field) (rest []field) {
	for _, e := range extra {
		found := false
		for i := range fields {
			if strings.EqualFold(fields[i].name, e.name) {
				fields[i].value = e.value
				found = true
			}
		}
		if !found {
			rest = append(rest, e)
		}
	}
	return rest
}
