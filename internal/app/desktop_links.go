package app

import (
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Wailscord/app/sdk/snowflake"
)

const linkID = `[1-9][0-9]{0,19}`

var desktopPath = regexp.MustCompile(`^/(?:` +
	`channels/(?:@me|` + linkID + `)(?:/` + linkID + `(?:/` + linkID + `)?)?` +
	`|events/` + linkID + `/` + linkID + `(?:/` + linkID + `)?` +
	`|games/` + linkID + `(?:/[a-zA-Z0-9-]+)?|invite/[\w-]{1,128}|gifts/[a-zA-Z0-9]{1,128}|template/[a-zA-Z0-9-]{1,128}` +
	`|library(?:/(?:settings|inventory|[1-9][0-9]{0,18}/(?:launch|test-mode)))?` +
	`|family-center(?:/(?:my-family|settings))?` +
	`|feature/family-center/my-family/` + linkID + `/(?:[A-Za-z0-9_.!~*'()-]|%[0-9A-Fa-f]{2})+` +
	`|activate|icymi|guild-discovery|discovery(?:/(?:servers|games|quests))?` +
	`|shop|store|quest-home|message-requests|settings(?:/(?:[A-Za-z0-9_ -]|%20){1,64}){0,2})$`)

var featurePath = regexp.MustCompile(`^/feature/(friends|addFriends|pendingFriends|sessionManagement|messageRequests|connections|family-center|account-standing|authorized-apps|open-shop|editProfile|badges|gift|store|connected-games|boost|boost-settings)(?:/(` + linkID + `))?$`)
var membershipPath = regexp.MustCompile(`^/member-verification(-for-hub)?/(` + linkID + `)(?:/([\w-]{1,128}))?$`)
var legacyStorePath = regexp.MustCompile(`^/store/(?:skus|applications)/(` + linkID + `)(?:/[a-zA-Z0-9-]+)?$`)
var guildPagePath = regexp.MustCompile(`^/channels/(` + linkID + `)/(?:` +
	`(?:shop|home|guide|browse|customize|linked-roles)(?:/(` + linkID + `))?` +
	`|@home|channel-browser|customize-community|onboarding|official-messages|guild-space|role-subscriptions|server-monetization-onboarding|member-safety|member-applications)$`)
var guildDialogPath = regexp.MustCompile(`^/guilds/(?:(` + linkID + `)/)?(notification-settings|premium-guild-subscriptions|settings(?:/[a-zA-Z_-]{1,64}){0,2})$`)
var guildBoostPath = regexp.MustCompile(`^/channels/(` + linkID + `)/boosts$`)
var projectLinkPath = regexp.MustCompile(`^/(?:conjure(?:/(?:app/)?(` + linkID + `))?|channels/(` + linkID + `)/(?:conjuring|(?:conjuring|conjure)/(` + linkID + `)))$`)
var threadLinkPath = regexp.MustCompile(`^/channels/(` + linkID + `)/(` + linkID + `)/threads/(` + linkID + `)(?:/(` + linkID + `))?$`)
var topicChannelPath = regexp.MustCompile(`^/channels/(` + linkID + `)/(` + linkID + `)(?:/(` + linkID + `))?$`)
var summaryID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,128}$`)

const loginLinkPath = "/login/one-time"

var loginTicket = regexp.MustCompile(`^[A-Za-z0-9_.~=-]+$`)

type desktopLink struct {
	path    string
	ticket  string
	account snowflake.ID
	room    *queuedChannelLink
}

var directoryPath = regexp.MustCompile(`^/(discovery/applications|application-directory)(?:/([^/]+)(?:/([^/]+)(?:/([^/]+))?)?)?$`)

func directoryNumber(raw string) bool {
	_, err := strconv.ParseUint(raw, 10, 53)
	return err == nil && (len(raw) == 1 || raw[0] != '0')
}

func linkSnowflake(raw string) bool {
	id, err := snowflake.Parse(raw)
	return err == nil && id != 0 && id.String() == raw
}

func desktopDirectoryPath(path, suffix string) string {
	match := directoryPath.FindStringSubmatch(path)
	if match == nil {
		return ""
	}
	legacy := match[1] == "application-directory"
	item, section, sku := match[2], match[3], match[4]
	if item == "" {
		return path
	}
	if item == "categories" && !legacy && directoryNumber(section) && sku == "" {
		return path
	}
	search, _, _ := strings.Cut(suffix, "#")
	params, err := url.ParseQuery(strings.TrimPrefix(search, "?"))
	if err != nil {
		return ""
	}
	if item == "search" && section == "" {
		var query []string
		if params.Has("q") {
			q := params.Get("q")
			if !utf8.ValidString(q) || strings.IndexFunc(q, func(r rune) bool { return r < 0x20 || r == 0x7f }) >= 0 {
				return ""
			}
			query = append(query, "q="+url.QueryEscape(q))
		}
		if category := params.Get("category_id"); params.Has("category_id") {
			if !directoryNumber(category) {
				return ""
			}
			query = append(query, "category_id="+category)
		}
		if page := params.Get("page"); !legacy && params.Has("page") {
			if !directoryNumber(page) || page == "0" {
				return ""
			}
			query = append(query, "page="+page)
		}
		if len(query) != 0 {
			path += "?" + strings.Join(query, "&")
		}
		return path
	}
	if !linkSnowflake(item) || sku != "" && (section != "store" || !linkSnowflake(sku)) {
		return ""
	}
	store := section == "store" || legacy && section == "premium"
	if section != "" && section != "about" && section != "images" && section != "privacy" && !(legacy && section == "general") && !store {
		return ""
	}
	if !(legacy && store) && params.Get("preview") == "true" {
		return path + "?preview=true"
	}
	return path
}

func desktopProfilePath(id, suffix string) string {
	if !linkSnowflake(id) {
		return ""
	}
	path := "/users/" + id
	search, _, _ := strings.Cut(suffix, "#")
	if query, ok := strings.CutPrefix(search, "?"); ok && len(query) <= 1000 {
		params, err := url.ParseQuery(query)
		if err == nil && len(params["tab"]) == 1 && params.Get("tab") == "wishlist" {
			return path + "?tab=wishlist"
		}
	}
	return path
}

func desktopFeaturePath(path, suffix string) string {
	if m := membershipPath.FindStringSubmatch(path); m != nil {
		if !linkSnowflake(m[2]) || m[1] == "" && m[3] != "" {
			return ""
		}
		return path
	}
	m := featurePath.FindStringSubmatch(path)
	if m == nil || m[2] != "" && !linkSnowflake(m[2]) || m[1] == "boost" && m[2] == "" {
		return ""
	}
	if m[1] == "open-shop" {
		search, _, _ := strings.Cut(suffix, "#")
		params, err := url.ParseQuery(strings.TrimPrefix(search, "?"))
		if tabs := params["tab"]; err == nil && len(tabs) == 1 {
			switch tabs[0] {
			case "home", "catalog", "orbs", "avatar-decorations", "profile-effects", "nameplates", "profile-frames",
				"bundles", "collabs", "offer-eligible", "promotion", "collection-index", "game-shops", "game-servers":
				return path + "?tab=" + tabs[0]
			}
		}
	}
	return path
}

func desktopBoostPath(id, suffix string) string {
	if !linkSnowflake(id) {
		return ""
	}
	path := "/channels/" + id + "/boosts"
	if strings.HasPrefix(suffix, "?") {
		query, _, _ := strings.Cut(suffix[1:], "#")
		params, err := url.ParseQuery(query)
		ids := params["powerupId"]
		if ids == nil {
			ids = params["powerupSkuId"]
		}
		if err == nil && len(ids) == 1 && (linkSnowflake(ids[0]) || ids[0] == "guildTagsBadgePacks") {
			return path + "?powerupId=" + ids[0]
		}
	}
	return path
}

func validGuildDialog(path string) bool {
	if path == "/guilds/create" {
		return true
	}
	m := guildDialogPath.FindStringSubmatch(path)
	if m == nil || m[1] != "" && !linkSnowflake(m[1]) {
		return false
	}
	switch m[2] {
	case "notification-settings", "premium-guild-subscriptions":
		return m[1] != ""
	case "settings":
		return true
	}
	section := strings.TrimPrefix(m[2], "settings/")
	switch strings.ReplaceAll(strings.ToLower(section), "_", "-") {
	case "profile", "profile/profile-visibility", "tag", "access",
		"overview", "overview/display", "overview/default-notifications", "engagement", "engagement/engagement-guild-space",
		"boost-perks", "boost-perks/boost-perks-vanity-url", "community",
		"onboarding", "onboarding/server-guide", "analytics", "community-welcome", "linked-game-organization",
		"role-subscriptions", "guild-products", "role-subscriptions-store-page", "role-subscriptions/role-subscription-emoji",
		"role-subscriptions/role-subscription-tiers", "role-subscriptions/role-subscription-tier-template",
		"guild-space", "discovery-landing-page", "access/access-discoverable", "safety", "safety/safety-overview",
		"safety/safety-automod", "safety/safety-captcha-and-raid-protection", "safety/safety-dm-and-spam-protection",
		"safety/safety-permissions", "guild-automod", "member-verification", "moderation",
		"emoji", "stickers", "soundboard", "official-messages", "members", "roles",
		"instant-invites", "invites", "integrations", "app-directory", "audit-log", "bans", "guild-templates":
		return true
	}
	return false
}

func validDesktopGuildPath(path string) bool {
	if strings.HasPrefix(path, "/guilds/") {
		return validGuildDialog(path)
	}
	if m := threadLinkPath.FindStringSubmatch(path); m != nil {
		return m[2] != m[3] && linkSnowflake(m[1]) && linkSnowflake(m[2]) && linkSnowflake(m[3]) && (m[4] == "" || linkSnowflake(m[4]))
	}
	if m := guildPagePath.FindStringSubmatch(path); m != nil {
		return linkSnowflake(m[1]) && (m[2] == "" || linkSnowflake(m[2]))
	}
	return desktopPath.MatchString(path)
}

func desktopTopicPath(path, suffix string) string {
	if !strings.HasPrefix(suffix, "?") {
		return path
	}
	query, _, _ := strings.Cut(suffix[1:], "#")
	if len(query) > 1000 {
		return path
	}
	m := topicChannelPath.FindStringSubmatch(path)
	if m == nil || !linkSnowflake(m[1]) || !linkSnowflake(m[2]) || m[3] != "" && !linkSnowflake(m[3]) {
		return path
	}
	params, err := url.ParseQuery(query)
	if err != nil || params.Has("conversation_id") && params.Has("summaryId") {
		return path
	}
	if ids := params["conversation_id"]; m[3] != "" && len(ids) == 1 && linkSnowflake(ids[0]) {
		return path + "?conversation_id=" + ids[0]
	}
	if ids := params["summaryId"]; len(ids) == 1 && summaryID.MatchString(ids[0]) {
		return path + "?summaryId=" + ids[0]
	}
	return path
}

func desktopRouteSuffix(path, suffix string) (string, bool) {
	if m := projectLinkPath.FindStringSubmatch(path); m != nil {
		for _, id := range m[1:] {
			if id != "" && !linkSnowflake(id) {
				return "", false
			}
		}
		return "", true
	}
	return suffix, validDesktopGuildPath(path)
}

func desktopTestModePath(path, suffix string) string {
	search, _, _ := strings.Cut(suffix, "#")
	params, err := url.ParseQuery(strings.TrimPrefix(search, "?"))
	id := params.Get("applicationId")
	if err != nil || len(params["applicationId"]) != 1 || len(id) > 19 || !linkSnowflake(id) {
		return ""
	}
	path += "?applicationId=" + id
	if len(params["openGameProfile"]) == 1 && params.Get("openGameProfile") == "true" {
		path += "&openGameProfile=true"
	}
	return path
}

func desktopArgument(raw string) (path, suffix string, ok bool) {
	if len(raw) > 2048 || strings.ContainsAny(raw, "\r\n\x00") {
		return "", "", false
	}
	_, path, ok = strings.Cut(raw, "://-")
	if !ok || !strings.HasPrefix(path, "/") {
		return "", "", false
	}
	if index := strings.IndexAny(path, "?#"); index >= 0 {
		path, suffix = path[:index], path[index:]
	}
	path = strings.TrimSuffix(path, "/")
	if strings.HasPrefix(path, "/changelogs/") {
		path = "/settings" + path
	}
	if date, dated := strings.CutPrefix(path, "/settings/changelogs/"); dated {
		if _, err := time.Parse(time.DateOnly, date); err != nil {
			return "", "", false
		}
	}
	return path, suffix, true
}

var discordPage = regexp.MustCompile(`^https://(?:(?:ptb|canary)\.)?discord(?:app)?\.com/`)

func unwrapAppLink(raw string) string {
	link, page, ok := strings.Cut(raw, "#")
	scheme, target, _ := strings.Cut(link, "://")
	if !ok || strings.TrimSuffix(target, "/") != "app/open" {
		return raw
	}
	if site := discordPage.FindString(page); site != "" {
		return scheme + "://-/" + page[len(site):]
	}
	return raw
}

func loginLinkTicket(raw string) (ticket string, ok bool) {
	link, err := url.Parse(raw)
	if err != nil || len(raw) > 2048 || strings.TrimPrefix(link.Host+strings.TrimSuffix(link.Path, "/"), "-/") != "login/one-time" {
		return "", false
	}
	values := link.Query()["token"]
	if len(values) != 1 || !loginTicket.MatchString(values[0]) {
		return "", false
	}
	return values[0], true
}

func (c *Core) opensLink(raw string) bool {
	scheme, _, _ := strings.Cut(raw, ":")
	return strings.EqualFold(scheme, "wailscord") || strings.EqualFold(scheme, "discord") && c.acceptsLoginLinks()
}

func (c *Core) queueLoginLink(ticket string) {
	c.mu.Lock()
	me, signedIn := c.sess.State().Me()
	c.link = desktopLink{path: loginLinkPath, account: me.ID}
	if !signedIn {
		c.link.ticket = ticket
	}
	c.mu.Unlock()
	c.announceLink(signedIn)
}

func (c *Core) announceLink(signedIn bool) {
	if signedIn {
		c.emit(EventDesktopLink, nil)
	} else {
		c.emit(EventLaunchLink, nil)
	}
}

func (c *Core) QueueDesktopLink(args ...string) bool {
	for i := len(args) - 1; i >= 0; i-- {
		if !c.opensLink(args[i]) {
			continue
		}
		link := unwrapAppLink(args[i])
		if ticket, ok := loginLinkTicket(link); ok {
			if !c.acceptsLoginLinks() {
				continue
			}
			c.queueLoginLink(ticket)
			return true
		}
		path, suffix, ok := desktopLinkPath(link)
		if !ok {
			continue
		}
		c.mu.Lock()
		me, signedIn := c.sess.State().Me()
		c.link = desktopLink{path: path, account: me.ID}
		if signedIn && strings.HasPrefix(path, "/channels/") {
			c.queueChannelHash(suffix)
		}
		c.mu.Unlock()
		c.announceLink(signedIn)
		return true
	}
	return false
}

func desktopLinkPath(link string) (path, suffix string, ok bool) {
	path, suffix, ok = desktopArgument(link)
	if !ok {
		return "", "", false
	}
	if id, ok := strings.CutPrefix(path, "/users/"); ok {
		path = desktopProfilePath(id, suffix)
		if path == "" {
			return "", "", false
		}
	} else if id, ok := strings.CutPrefix(path, "/shop/collection/"); ok {
		if !linkSnowflake(id) {
			return "", "", false
		}
	} else if m := guildBoostPath.FindStringSubmatch(path); m != nil {
		path, suffix = desktopBoostPath(m[1], suffix), ""
		if path == "" {
			return "", "", false
		}
	} else if strings.HasPrefix(path, "/channels/") || strings.HasPrefix(path, "/guilds/") || strings.HasPrefix(path, "/conjure") {
		suffix, ok = desktopRouteSuffix(path, suffix)
		if !ok {
			return "", "", false
		}
		path = desktopTopicPath(path, suffix)
	} else if m := legacyStorePath.FindStringSubmatch(path); m != nil && linkSnowflake(m[1]) {
		path, suffix = "/store", ""
	} else if strings.HasPrefix(path, "/member-verification") || strings.HasPrefix(path, "/feature/") && !strings.HasPrefix(path, "/feature/family-center/my-family/") {
		path = desktopFeaturePath(path, suffix)
		if path == "" {
			return "", "", false
		}
	} else if !desktopPath.MatchString(path) {
		path = desktopDirectoryPath(path, suffix)
		if path == "" {
			return "", "", false
		}
	}
	if strings.HasPrefix(path, "/feature/family-center/my-family/") {
		code, err := url.PathUnescape(path[strings.LastIndexByte(path, '/')+1:])
		if err != nil || !utf8.ValidString(code) || strings.IndexFunc(code, func(r rune) bool { return r < 0x20 || r == 0x7f }) >= 0 {
			return "", "", false
		}
	}
	switch path {
	case "/shop", "/store", "/quest-home", "/discovery/quests":
		path += suffix
	case "/guilds/settings/role-subscriptions":
		search, _, _ := strings.Cut(suffix, "#")
		params, err := url.ParseQuery(strings.TrimPrefix(search, "?"))
		if feature := params.Get("feature"); err == nil && len(params["feature"]) == 1 && (feature == "server-subscriptions-onboarding" || feature == "server-subscriptions-create-tier-from-template") {
			path += "?feature=" + feature
		}
	case "/settings/advanced/activate-application-test-mode":
		path = desktopTestModePath(path, suffix)
		if path == "" {
			return "", "", false
		}
	case "/discovery/servers":
		if rawID, ok := strings.CutPrefix(suffix, "?game="); ok && linkSnowflake(rawID) {
			path += suffix
		}
	}
	return path, suffix, true
}

func (s *AppService) TakeDesktopLink(account snowflake.ID) string {
	c := s.c
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.link.path == "" || account == 0 || (c.link.account != 0 && c.link.account != account) {
		return ""
	}
	if !c.loginAllowed && !c.sess.LoggedIn() {
		return ""
	}
	me, ok := c.sess.State().Me()
	if !ok || me.ID != account {
		return ""
	}
	if c.link.ticket != "" {
		c.link = desktopLink{}
		return ""
	}
	path := c.link.path
	if room := c.link.room; room != nil && time.Now().Before(room.expires) &&
		c.sess.State().CanViewAppChannel(account, room.guild, room.channel, room.application, 0) {
		path += "#" + room.hash
	}
	c.link = desktopLink{}
	return path
}
