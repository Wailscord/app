package app

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"

	"golang.org/x/net/idna"
)

func (r *mainActivityRPC) externalLink(cmd mainActivityCommand) any {
	var args struct {
		URL string `json:"url"`
	}
	if cmd.Event != "" || json.Unmarshal(cmd.Args, &args) != nil || args.URL == "" {
		return mainActivityError{4000, "Invalid external link request."}
	}
	h := r.host
	result := map[string]bool{"opened": false}
	if time.Now().Before(r.linkAfter) || !h.lease.valid() {
		return result
	}
	defer func() { r.linkAfter = time.Now().Add(time.Second) }()
	destination := activityWebURL(args.URL)
	if destination == "" {
		return mainActivityError{4002, "Invalid external link."}
	}
	ctx, cancel := context.WithTimeout(h.ctx, 2*time.Minute)
	defer cancel()
	event := MainActivityEvent{Type: "externalLink", RequestID: rand.Text(), URL: destination}
	if h.ask(ctx, event) && h.lease.valid() && ctx.Err() == nil {
		result["opened"] = h.openLink(ctx, destination) == nil
	}
	return result
}

func activityWebURL(raw string) string {
	units := 0
	for _, c := range raw {
		units += utf16.RuneLen(c)
		if units > 8000 || c < ' ' || c == 0x7f || c == '\\' || c == '\ufffd' {
			return ""
		}
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" && u.Scheme != "http" || u.User != nil || u.Hostname() == "" || strings.HasSuffix(u.Host, ":") {
		return ""
	}
	host := u.Hostname()
	if strings.Contains(host, ":") {
		host = "[" + host + "]"
	} else if host, err = idna.Lookup.ToASCII(host); err != nil || host == "" {
		return ""
	}
	if port := u.Port(); port != "" {
		n, err := strconv.ParseUint(port, 10, 16)
		if err != nil || n == 0 {
			return ""
		}
		if !(u.Scheme == "https" && n == 443 || u.Scheme == "http" && n == 80) {
			host += ":" + strconv.FormatUint(n, 10)
		}
	}
	u.Host = host
	if u.Path == "" {
		u.Path = "/"
	}
	for key := range u.Query() {
		switch strings.ToLower(key) {
		case "discord_proxy_ticket", "access_token", "refresh_token":
			return ""
		}
	}
	return u.String()
}
