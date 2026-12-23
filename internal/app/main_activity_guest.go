//go:build android || (darwin && !ios && cgo && !server)

package app

import (
	"context"
	_ "embed"
	"errors"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"uuid"

	"github.com/Wailscord/app/internal/paymentprivacy"
	"github.com/Wailscord/app/sdk/snowflake"
)

//go:embed main_activity_bootstrap.js
var mainActivityParent string

//go:embed activity_shim.mjs
var activityShimModule string

var mainActivityBootstrap = mainActivityParent + "\n" + strings.TrimPrefix(activityShimModule, "export ")

func (location mainActivityLocation) validGuest(origin, guestURL string) bool {
	id, err := snowflake.Parse(strings.TrimSuffix(strings.TrimPrefix(origin, "https://"), ".discordsays.com"))
	if origin != location.testOrigin && (err != nil || id.IsZero() || origin != "https://"+id.String()+".discordsays.com") {
		return false
	}
	base := &url.URL{Path: "/"}
	if location.testURL != "" {
		base, err = url.Parse(location.testURL)
		if err != nil || base.Scheme+"://"+base.Host != origin {
			return false
		}
	}
	guest, err := url.Parse(guestURL)
	if err != nil || guest.Scheme+"://"+guest.Host != origin || guest.EscapedPath() != base.EscapedPath() ||
		guest.Fragment != base.Fragment || guest.User != nil || strings.ContainsAny(guestURL, "\r\n\x00") {
		return false
	}
	raw := guest.RawQuery
	q, err := url.ParseQuery(raw)
	if err != nil || q.Encode() != raw || q.Get("discord_proxy_ticket") == "" ||
		!location.matches(q) || q.Get("platform") != activityPlatform || q.Get("discord_shim") != activityShimVersion(location.shimV2) {
		return false
	}
	if q.Has("discord_frame_refresh") && (q.Get("discord_frame_refresh") != "true" || location.testOrigin != "" ||
		location.channelID != 0 && !location.assignedFrame()) {
		return false
	}
	frame, err := uuid.Parse(q.Get("frame_id"))
	if err != nil || frame.String() != q.Get("frame_id") || frame[6]>>4 != 4 || frame[8]>>6 != 2 {
		return false
	}
	link := MainActivityLink{CustomID: q.Get("custom_id"), ReferrerID: q.Get("referrer_id")}
	if !link.valid() {
		return false
	}
	configuredQuery := base.Query()
	for key, values := range configuredQuery {
		if !mainActivityQueryKey(key) && !slices.Equal(q[key], values) {
			return false
		}
	}
	for key, values := range q {
		for _, value := range values {
			if strings.ContainsAny(value, "\r\n\x00") {
				return false
			}
		}
		if !mainActivityQueryKey(key) {
			if !slices.Equal(values, configuredQuery[key]) {
				return false
			}
			continue
		}
		if len(values) != 1 || (key == "custom_id" || key == "referrer_id") && values[0] == "" {
			return false
		}
	}
	return true
}

func mainActivityGuestRules(ctx context.Context, lease *paymentSDKLease, origin, guestURL string) (string, error) {
	if origin != "https://"+lease.main.app.ID.String()+".discordsays.com" && origin != lease.main.location.testOrigin ||
		!lease.main.location.validGuest(origin, guestURL) {
		return "", errors.New("invalid activity guest URL")
	}
	if err := paymentSDKDocumentValid(ctx, lease.document); err != nil {
		return "", err
	}
	return mainActivityViewRules(lease.parentDocumentOrigin, origin)
}

func mainActivityViewRules(parentOrigin, origin string) (string, error) {
	parent, err := url.Parse(parentOrigin)
	if err != nil {
		return "", errors.New("invalid activity host")
	}
	child, err := paymentprivacy.ChildRuleList(parent.Hostname())
	if err != nil {
		return "", err
	}
	guest, err := url.Parse(origin)
	if err != nil || guest.Scheme != "https" && !(guest.Scheme == "http" && slices.Contains([]string{"localhost", "127.0.0.1", "::1"}, guest.Hostname())) ||
		guest.Host == parent.Host || guest.User != nil {
		return "", errors.New("invalid activity origin")
	}
	host := strings.ReplaceAll(regexp.QuoteMeta(guest.Host), `\`, `\\`)
	scheme, socket := guest.Scheme, "wss"
	if scheme == "http" {
		socket = "ws"
	}
	return `[
		{"trigger":{"url-filter":"^https?://"},"action":{"type":"block"}},
		{"trigger":{"url-filter":"^wss?://"},"action":{"type":"block"}},
	` + strings.TrimSuffix(strings.TrimPrefix(child, "["), "]") + `,
		{"trigger":{"url-filter":"^` + scheme + `://` + host + `/"},"action":{"type":"ignore-previous-rules"}},
		{"trigger":{"url-filter":"^` + socket + `://` + host + `/"},"action":{"type":"ignore-previous-rules"}},
		{"trigger":{"url-filter":"^[^:]+://[^/]+/(wails|dmedia)([/?#].*)?$"},"action":{"type":"block"}},
		{"trigger":{"url-filter":"^file:"},"action":{"type":"block"}},
		{"trigger":{"url-filter":"^https://[^/]+/api/(v[0-9]+/)?science([/?#].*)?$"},"action":{"type":"block"}},
		{"trigger":{"url-filter":"^https://[^/]+/api/(v[0-9]+/)?beaker([/?#].*)?$"},"action":{"type":"block"}},
		{"trigger":{"url-filter":"^https://[^/]+/api/(v[0-9]+/)?track([/?#].*)?$"},"action":{"type":"block"}}
	]`, nil
}
