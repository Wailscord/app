package app

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Wailscord/app/internal/bus"
	"github.com/Wailscord/app/internal/session"
	"github.com/Wailscord/app/internal/storage"
	"github.com/Wailscord/app/internal/updates"
)

func TestDesktopLinkBeforeSignIn(t *testing.T) {
	b := &bus.Bus{}
	sess, err := session.New(session.Options{Bus: b, DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	c := NewCore(Options{Bus: b, Session: sess})
	s := AppService{c: c}
	c.QueueDesktopLink("wailscord://-/shop")
	c.QueueDesktopLink("wailscord", "--", "WAILSCORD://-/channels/10/20/30/?ref=share#hello", "--other")
	release := c.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelHostChanged})
	if info, err := s.Boot(t.Context()); err != nil || info.Stage != StageUpdateGate {
		t.Fatalf("launch = %s, %v, want the update warning", info.Stage, err)
	}
	if got := s.TakeDesktopLink(42); got != "" {
		t.Fatalf("link leaked before login: %q", got)
	}
	b.Publish(session.TopicConnection, session.ConnectionEvent{State: "logged-out", Switching: true})
	if err := sess.State().Apply("READY", json.RawMessage(`{"user":{"id":"42"}}`)); err != nil {
		t.Fatal(err)
	}
	if got := s.TakeDesktopLink(42); got != "" {
		t.Fatalf("link bypassed the update gate: %q", got)
	}
	c.recordUpdate(updates.Status{CheckedAt: release.CheckedAt.Add(time.Minute), Level: updates.LevelNone})
	if got := s.TakeDesktopLink(99); got != "" {
		t.Fatalf("stale renderer took the launch: %q", got)
	}
	if got := s.TakeDesktopLink(42); got != "/channels/10/20/30" {
		t.Fatalf("latest launch = %q, want the message path only", got)
	}
	if got := s.TakeDesktopLink(42); got != "" {
		t.Fatalf("replayed launch: %q", got)
	}
}

func TestDesktopLinkGuildActions(t *testing.T) {
	s, _ := backgroundApp(t)
	c := s.c
	c.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelNone})
	for _, path := range []string{
		"/guilds/create", "/guilds/12/notification-settings", "/guilds/18446744073709551615/settings",
		"/guilds/settings", "/guilds/settings/roles", "/guilds/12/settings/AUDIT_LOG", "/guilds/12/settings/safety/safety-automod",
		"/guilds/settings/ENGAGEMENT/engagement_guild_space", "/guilds/12/settings/app-directory",
		"/guilds/12/settings/boost-perks", "/guilds/settings/BOOST_PERKS/boost_perks_vanity_url", "/guilds/12/settings/community",
		"/guilds/12/settings/analytics", "/guilds/settings/COMMUNITY_WELCOME", "/guilds/12/settings/linked-game-organization",
		"/guilds/12/settings/role-subscriptions", "/guilds/settings/role-subscriptions-store-page", "/guilds/12/settings/GUILD_PRODUCTS",
		"/guilds/settings/role-subscriptions/role-subscription-emoji", "/guilds/12/settings/ROLE_SUBSCRIPTIONS/ROLE_SUBSCRIPTION_TIERS",
		"/guilds/12/settings/role-subscriptions/role-subscription-tier-template", "/channels/12/server-monetization-onboarding",
		"/guilds/12/settings/onboarding", "/guilds/settings/onboarding/SERVER_GUIDE",
		"/guilds/settings/profile", "/guilds/12/settings/PROFILE/profile_visibility", "/guilds/12/settings/tag", "/guilds/settings/ACCESS",
		"/guilds/settings/safety/safety-captcha-and-raid-protection", "/guilds/12/settings/SAFETY/SAFETY_DM_AND_SPAM_PROTECTION",
		"/guilds/12/settings/safety/safety-permissions", "/guilds/settings/member-verification", "/guilds/12/settings/moderation",
		"/channels/12/@home", "/channels/12/channel-browser", "/channels/12/customize-community", "/channels/12/official-messages",
		"/channels/12/onboarding",
		"/channels/12/role-subscriptions", "/channels/12/member-safety", "/channels/12/member-applications", "/channels/12/guild-space",
	} {
		if !c.QueueDesktopLink("wailscord://-" + path + "/?guild_id=8&name=ignored#apply") {
			t.Errorf("rejected %s", path)
		}
		if got := s.TakeDesktopLink(42); got != path || s.TakeDesktopLink(42) != "" {
			t.Errorf("got %q, want %q once", got, path)
		}
	}
	for _, feature := range []string{"server-subscriptions-onboarding", "server-subscriptions-create-tier-from-template"} {
		path := "/guilds/settings/role-subscriptions?feature=" + feature
		if !c.QueueDesktopLink("wailscord://-"+path+"&ignored=1") || s.TakeDesktopLink(42) != path {
			t.Errorf("lost seller picker %s", feature)
		}
	}
	c.QueueDesktopLink("wailscord://-/guilds/12/settings/roles")
	for _, path := range []string{
		"/guilds/01/settings", "/guilds/18446744073709551616/settings", "/guilds/0/notification-settings", "/guilds/notification-settings",
		"/guilds/@me/settings", "/guilds/create/12", "/guilds/12/notification-settings/1", "/guilds/12/settings/delete",
		"/guilds/settings/roles/1", "/guilds/12/settings/other/../roles", "/guilds/12/settings/%72oles", "/guilds/settings//roles",
		"/guilds/settings/safety/permissions", "/guilds/12/settings/moderation/safety-automod", "/guilds/settings/safety/safety-raid",
		"/guilds/settings/tag-customize", "/guilds/12/settings/tag/enable", "/guilds/settings/tag/profile-visibility", "/guilds/12/settings/profile/tag",
		"/guilds/12/settings/boost-perks/vanity-url", "/guilds/settings/boost-perks/unlock", "/guilds/12/settings/community/enable",
		"/guilds/12/settings/analytics/overview", "/guilds/settings/integrations-links", "/guilds/12/settings/linked-game",
		"/guilds/12/settings/welcome", "/guilds/12/settings/onboarding/edit", "/guilds/settings/onboarding/server-guide/1",
		"/guilds/12/settings/role-subscriptions/payment", "/guilds/settings/role-subscription-emoji", "/guilds/settings/guild-products/edit",
		"/channels/0/server-monetization-onboarding", "/channels/12/server-monetization-onboarding/34",
		"/channels/@me/member-safety", "/channels/0/guild-space", "/channels/01/role-subscriptions", "/channels/12/official-messages/42",
		"/channels/18446744073709551616/member-applications", "/channels/12/channel-browser/42", "/channels/12/@home//",
		"/channels/12/onboarding/42", "/channels/@me/onboarding", "/channels/01/onboarding",
	} {
		if c.QueueDesktopLink("wailscord://-" + path) {
			t.Errorf("accepted %s", path)
		}
	}
	if got := s.TakeDesktopLink(42); got != "/guilds/12/settings/roles" {
		t.Errorf("invalid launch displaced settings: %q", got)
	}
}

func TestDesktopLinkGuildBoosts(t *testing.T) {
	s, _ := backgroundApp(t)
	s.c.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelNone})
	const path = "/channels/12/boosts"
	for input, want := range map[string]string{
		"/guilds/12/premium-guild-subscriptions?payment=1": "/guilds/12/premium-guild-subscriptions",
		path + "/?powerupId=33&powerupSkuId=44#buy":        path + "?powerupId=33",
		path + "?powerupSkuId=42&token=private":            path + "?powerupId=42",
		path + "?powerupId=guildTagsBadgePacks":            path + "?powerupId=guildTagsBadgePacks",
		path + "?powerupId=01&powerupSkuId=42":             path,
		path + "?powerupId=18446744073709551616":           path,
		path + "?powerupId=1&powerupId=2":                  path,
		path + "?powerupId=3%26checkout%3Dtrue":            path,
	} {
		if !s.c.QueueDesktopLink("wailscord://-"+input) || s.TakeDesktopLink(42) != want || s.TakeDesktopLink(42) != "" {
			t.Errorf("launch %q should open %q once", input, want)
		}
	}
	for _, input := range []string{"/channels/@me/boosts", path + "/42", "/guilds/01/premium-guild-subscriptions", "/channels/18446744073709551616/boosts"} {
		if s.c.QueueDesktopLink("wailscord://-" + input) {
			t.Errorf("accepted %s", input)
		}
	}
}

func TestDesktopLinkProjects(t *testing.T) {
	s, _ := backgroundApp(t)
	s.c.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelNone})
	for _, path := range []string{"/conjure", "/conjure/33", "/conjure/app/44", "/channels/12/conjuring", "/channels/12/conjure/44", "/channels/12/conjuring/33"} {
		if !s.c.QueueDesktopLink("wailscord://-"+path+"/?ticket=secret&prompt=example#launch") || s.TakeDesktopLink(43) != "" || s.TakeDesktopLink(42) != path || s.TakeDesktopLink(42) != "" {
			t.Errorf("expected one view-only launch of %q for the signed-in user", path)
		}
	}
	for _, path := range []string{"/conjure/app", "/conjure/0", "/conjure/app/01", "/conjure/18446744073709551616", "/channels/18446744073709551616/conjuring", "/channels/@me/conjure/1", "/channels/1/conjure", "/channels/1/conjure/2/launch"} {
		if s.c.QueueDesktopLink("wailscord://-" + path) {
			t.Errorf("accepted %q", path)
		}
	}
}

func TestDesktopLinkFeatures(t *testing.T) {
	s, _ := backgroundApp(t)
	s.c.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelNone})
	for _, path := range []string{
		"/feature/friends", "/feature/addFriends", "/feature/pendingFriends", "/feature/sessionManagement",
		"/feature/messageRequests", "/feature/connections", "/feature/family-center", "/feature/account-standing",
		"/feature/authorized-apps", "/feature/open-shop", "/feature/editProfile", "/feature/badges",
		"/feature/gift", "/feature/store", "/feature/connected-games", "/feature/boost/123", "/feature/boost-settings",
		"/member-verification/42", "/member-verification-for-hub/42", "/member-verification-for-hub/42/x-1_a",
	} {
		if !s.c.QueueDesktopLink("wailscord://-"+path+"/?email=private&recipient=25&code=123#purchase") ||
			s.TakeDesktopLink(43) != "" || s.TakeDesktopLink(42) != path || s.TakeDesktopLink(42) != "" {
			t.Errorf("expected a single view-only link for %q", path)
		}
	}
	for _, query := range []struct{ input, want string }{
		{"?tab=orbs&recipient=42#itemSkuId=10", "?tab=orbs"},
		{"?tab=orbs&tab=catalog", ""}, {"?tab=orbs%26buy", ""}, {"?tab=unknown", ""},
	} {
		const path = "/feature/open-shop/12"
		if !s.c.QueueDesktopLink("wailscord://-"+path+query.input) || s.TakeDesktopLink(42) != path+query.want {
			t.Errorf("unexpected Shop selector for %q", query.input)
		}
	}
	for _, path := range []string{
		"/feature/constructor", "/feature/boost", "/feature/boost/0", "/feature/boost/18446744073709551616",
		"/feature/gift/12/buy", "/member-verification/2/code", "/member-verification-for-hub/2/abc%2Fdef",
		"/member-verification-for-hub/01", "/member-verification-for-hub/2/abc/x", "/member-verification-for-hub/2/" + strings.Repeat("x", 129),
	} {
		if s.c.QueueDesktopLink("wailscord://-" + path) {
			t.Errorf("accepted %q", path)
		}
	}
}

func TestDesktopLinkChangelogs(t *testing.T) {
	s, _ := backgroundApp(t)
	s.c.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelNone})
	for _, path := range []string{"/changelogs/2024-02-29", "/settings/changelogs/2024-02-29"} {
		if !s.c.QueueDesktopLink("wailscord://-"+path+"/?code=private#hidden") ||
			s.TakeDesktopLink(42) != "/settings/changelogs/2024-02-29" || s.TakeDesktopLink(42) != "" {
			t.Errorf("incorrect release link for %q", path)
		}
	}
	for _, date := range []string{"2026-02-29", "2026-2-01", "2026-03-01/extra", "2026-03-01//", "../2026-03-01", "latest"} {
		if s.c.QueueDesktopLink("wailscord://-/settings/changelogs/" + date) {
			t.Errorf("accepted invalid release %q", date)
		}
	}
}

func TestDesktopLinkRunning(t *testing.T) {
	s, _ := backgroundApp(t)
	c := s.c
	c.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelNone})
	for _, path := range []string{
		"/channels/@me", "/channels/@me/11", "/channels/12/13/threads/14", "/channels/12/guide",
		"/channels/12/shop", "/channels/12/shop/18446744073709551615",
		"/channels/12/13/threads/14/14", "/channels/12/13/threads/14/18446744073709551615",
		"/users/25", "/events/10/20", "/events/10/20/1234567890123456789", "/invite/a-B_1", "/gifts/AbC123", "/template/Cut-9", "/settings/appearance",
		"/shop?tab=orbs", "/store?section=orbs", "/store?perk=nitroOrbsRewards", "/quest-home", "/quest-home?quest_id=10#20",
		"/library", "/library/settings", "/library/inventory", "/library/42/launch", "/library/1400000000000081000/test-mode",
		"/icymi", "/guild-discovery", "/discovery", "/discovery/servers", "/discovery/servers?game=22", "/discovery/games", "/discovery/quests?quest_id=10#20",
		"/family-center", "/family-center/my-family", "/family-center/settings",
		"/feature/family-center/my-family/123/code-ABC_1", "/feature/family-center/my-family/123/code%2Fvalue",
		"/settings/notifications/emails", "/games/1400000000000081001", "/games/22/game-2",
	} {
		c.QueueDesktopLink("wailscord://-" + path)
		if got := s.TakeDesktopLink(42); got != path {
			t.Errorf("path = %q, want %q", got, path)
		}
	}
	for input, target := range map[string]string{
		"/settings/Content_And_Social/Connected%20Games?token=private#tab":  "/settings/Content_And_Social/Connected%20Games",
		"/settings/Advanced/Activate_Application_Test_Mode?applicationId=1": "/settings/Advanced/Activate_Application_Test_Mode",
		"/channels/12/13/14?summaryId=part-5_x&token=private#reply":         "/channels/12/13/14?summaryId=part-5_x",
		"/channels/12/13?summaryId=42":                                      "/channels/12/13?summaryId=42",
		"/channels/12/13?summaryId=1&summaryId=2":                           "/channels/12/13",
		"/channels/12/13?summaryId=..%2Fsecret":                             "/channels/12/13",
		"/channels/@me/13?summaryId=42":                                     "/channels/@me/13",
		"/channels/12/13/threads/14?summaryId=42":                           "/channels/12/13/threads/14",
		"/channels/12/13/14?conversation_id=27&token=secret#reply":          "/channels/12/13/14?conversation_id=27",
		"/channels/12/13/14?conversation_id=27&conversation_id=42":          "/channels/12/13/14",
		"/channels/12/13/14?summaryId=27&conversation_id=42":                "/channels/12/13/14",
		"/channels/12/13/14?conversation_id=0":                              "/channels/12/13/14",
		"/channels/12/13/14?conversation_id=18446744073709551616":           "/channels/12/13/14",
		"/channels/12/13/14?conversation_id=..%2Fsecret":                    "/channels/12/13/14",
		"/channels/12/13?conversation_id=42":                                "/channels/12/13",
		"/channels/@me/13/14?conversation_id=42":                            "/channels/@me/13/14",
		"/channels/12/13/threads/14/15?conversation_id=42":                  "/channels/12/13/threads/14/15",
		"/users/25/?tab=wishlist&sku=12#buy":                                "/users/25?tab=wishlist",
		"/users/25?tab=wishlist&tab=wishlist":                               "/users/25",
		"/users/25?tab=wishlist&tab=activity":                               "/users/25",
		"/users/25?tab=wishlist#token":                                      "/users/25?tab=wishlist",
		"/users/18446744073709551616?tab=wishlist":                          "",
	} {
		c.QueueDesktopLink("wailscord://-" + input)
		if got := s.TakeDesktopLink(42); got != target {
			t.Errorf("profile link %q = %q, want %q", input, got, target)
		}
	}
	for _, id := range []string{"0", "01", "18446744073709551616", "1&code=secret", "1#claim"} {
		c.QueueDesktopLink("wailscord://-/discovery/servers?game=" + id)
		if got := s.TakeDesktopLink(42); got != "/discovery/servers" {
			t.Errorf("unexpected discovery parameters: %s", got)
		}
	}
	for input, target := range map[string]string{
		"/shop/collection/18446744073709551615/?applicationId=7#buy": "/shop/collection/18446744073709551615",
		"/channels/12/shop/42/?skuId=7#buy":                          "/channels/12/shop/42",
		"/store/skus/123?section=orbs":                               "/store",
		"/store/applications/42/some-game#start":                     "/store",
	} {
		c.QueueDesktopLink("wailscord://-" + input)
		if got := s.TakeDesktopLink(42); got != target {
			t.Errorf("shop link %q = %q, want %q", input, got, target)
		}
	}
	for _, action := range []string{"test-mode", "launch"} {
		path := "/library/42/" + action
		c.QueueDesktopLink("wailscord://-" + path + "?originURL=https://example.org&branch=7#command")
		if got := s.TakeDesktopLink(42); got != path || s.TakeDesktopLink(42) != "" {
			t.Errorf("library action = %q, want just %q once", got, path)
		}
	}
	c.QueueDesktopLink("wailscord://-/icymi/?feed=private#item")
	if got := s.TakeDesktopLink(42); got != "/icymi" {
		t.Errorf("disabled feed link = %q, want no feed parameters", got)
	}
	c.QueueDesktopLink("wailscord://-/games/22/?source=share#tab")
	if got := s.TakeDesktopLink(42); got != "/games/22" || s.TakeDesktopLink(42) != "" {
		t.Errorf("game link = %q, want a single launch without parameters", got)
	}
	c.QueueDesktopLink("wailscord://-/users/25")
	for _, raw := range []string{
		"wailscord://-/settings/Account%2FStanding", "wailscord://-/settings/Account//Sessions", "wailscord://-/settings/a/b/c",
		"wailscord://-/settings/Account%2520Standing", "wailscord://-/settings/" + strings.Repeat("%20", 65),
		"wailscord://-/library/launch/123", "wailscord://-/library/settings/install", "wailscord://-/library/inventory/claim",
		"wailscord://-/library/1/uninstall", "wailscord://-/library/0/test-mode", "wailscord://-/library/01/launch",
		"wailscord://-/library/10000000000000000000/launch", "wailscord://-/library/1//test-mode", "wailscord://-/library/1/launch/2",
		"wailscord://-/icymi/feed", "wailscord://-/discovery/servers/accept", "wailscord://-/discovery/quests/claim", "wailscord://-/discovery//quests",
		"wailscord://-/discovery/games/launch",
		"wailscord://-/shop/collection/0", "wailscord://-/shop/collection/01", "wailscord://-/shop/collection/18446744073709551616",
		"wailscord://-/shop/collection/1/buy", "wailscord://-/shop//collection/1", "wailscord://-/shop/collection/1//",
		"wailscord://-/channels/@me/shop", "wailscord://-/channels/01/shop", "wailscord://-/channels/18446744073709551616/shop",
		"wailscord://-/channels/10/shop/0", "wailscord://-/channels/10/shop/01", "wailscord://-/channels/10/shop/18446744073709551616",
		"wailscord://-/channels/10/shop/1/buy", "wailscord://-/channels/10/shop//1", "wailscord://-/channels/10/shop/%31",
		"wailscord://-/store/skus/42/../buy", "wailscord://-/store/applications/01", "wailscord://-/store/skus/0",
		"discord://-/users/42", "https://discord.com/users/42", "wailscord://example.org/users/42",
		"wailscord://-@example.org/users/42", "wailscord://-:443/users/42", "wailscord://-//example.org",
		"wailscord://-/one-time?token=invalid", "wailscord://-/oauth2/authorize", "wailscord://-/login",
		"wailscord://-/channels/1/../2", "wailscord://-/users/%2e%2e", "wailscord://-/channels/10/20%2F30",
		"wailscord://-/channels/@me/11/threads/12", "wailscord://-/channels/@me/11/threads/12/13",
		"wailscord://-/channels/10/11/threads/11/13", "wailscord://-/channels/10/11/threads/12/0",
		"wailscord://-/channels/10/11/threads/012/13", "wailscord://-/channels/10/11/threads/12/13/14",
		"wailscord://-/channels/10/11/threads/18446744073709551616", "wailscord://-/channels/10/11/threads/12/18446744073709551616",
		"wailscord://-/events/10/20/0", "wailscord://-/events/10/20/01", "wailscord://-/events/10/20/-1",
		"wailscord://-/events/10/20/123456789012345678901", "wailscord://-/events/10/20/30/40",
		"wailscord://-/template/a/login", "wailscord://-/template/a%2Fb", "wailscord://-/template/" + strings.Repeat("a", 129),
		"wailscord://-/users/0", "wailscord://-/users/1\n", "wailscord://-/invite/" + strings.Repeat("a", 2048),
		"wailscord://-/family-center/unknown", "wailscord://-/feature/family-center/my-family/0/code",
		"wailscord://-/feature/family-center/my-family/123/a/b", "wailscord://-/feature/family-center/my-family/123/%",
		"wailscord://-/feature/family-center/my-family/123/%FF", "wailscord://-/feature/family-center/my-family/123/%0A",
		"wailscord://-/settings/notifications/emails/unrelated",
		"wailscord://-/games/0", "wailscord://-/games/01", "wailscord://-/games/123456789012345678901",
		"wailscord://-/games/123/name/other", "wailscord://-/games/123/..", "wailscord://-/games/1/a%2Fb",
	} {
		if c.QueueDesktopLink(raw) {
			t.Errorf("accepted %q", raw)
		}
	}
	if got := s.TakeDesktopLink(42); got != "/users/25" {
		t.Fatalf("invalid input displaced the profile: %q", got)
	}
}

func TestDesktopTestModeLink(t *testing.T) {
	s, _ := backgroundApp(t)
	s.c.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelNone})
	const path = "/settings/advanced/activate-application-test-mode"
	const link = "wailscord://-" + path
	for _, query := range []string{"", "?applicationId=0", "?applicationId=01", "?applicationId=10000000000000000000",
		"?applicationId=42&applicationId=43", "#?applicationId=42", "?applicationId=42%26originURL"} {
		if s.c.QueueDesktopLink(link + query) {
			t.Errorf("accepted invalid activation %q", query)
		}
	}
	for _, tc := range []struct{ query, want string }{
		{"?applicationId=42&originURL=https://example.com#fragment", "?applicationId=42"},
		{"?applicationId=42&openGameProfile=TRUE", "?applicationId=42"},
		{"?applicationId=42&openGameProfile=true&openGameProfile=true", "?applicationId=42"},
		{"?openGameProfile=true&applicationId=1234567890123456789", "?applicationId=1234567890123456789&openGameProfile=true"},
	} {
		s.c.QueueDesktopLink(link + tc.query)
		if got := s.TakeDesktopLink(42); got != path+tc.want || s.TakeDesktopLink(42) != "" {
			t.Errorf("launch %q = %q, want one activation with %q", tc.query, got, tc.want)
		}
	}
}

func TestDesktopDirectoryLink(t *testing.T) {
	s, _ := backgroundApp(t)
	c := s.c
	c.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelNone})
	for _, tc := range []struct{ path, want string }{
		{"/discovery/applications/?install=true", "/discovery/applications"},
		{"/discovery/applications/categories/0?join=1", "/discovery/applications/categories/0"},
		{"/discovery/applications/search?page=3&q=a%26b&category_id=5&launch=true#join", "/discovery/applications/search?q=a%26b&category_id=5&page=3"},
		{"/discovery/applications/42/about?preview=true&custom_url=bad", "/discovery/applications/42/about?preview=true"},
		{"/discovery/applications/42/images?install=true", "/discovery/applications/42/images"},
		{"/application-directory/42/privacy?guild_id=1", "/application-directory/42/privacy"},
		{"/application-directory/42/general/?start_application_install=true&preview=true#join", "/application-directory/42/general?preview=true"},
		{"/discovery/applications/42/store/18446744073709551615?token=bad", "/discovery/applications/42/store/18446744073709551615"},
		{"/application-directory/search?category_id=2&page=10", "/application-directory/search?category_id=2"},
		{"/application-directory/search?q=&category_id=2&page=10", "/application-directory/search?q=&category_id=2"},
		{"/application-directory/42/premium?preview=true", "/application-directory/42/premium"},
		{"/application-directory/42?preview=true&install=true", "/application-directory/42?preview=true"},
	} {
		c.QueueDesktopLink("wailscord://-" + tc.path)
		if got := s.TakeDesktopLink(99); got != "" {
			t.Fatalf("another account received %q", got)
		}
		if got := s.TakeDesktopLink(42); got != tc.want {
			t.Errorf("desktop link %q = %q, want %q", tc.path, got, tc.want)
		}
	}

	c.QueueDesktopLink("wailscord://-/users/25")
	for _, path := range []string{
		"/application-directory/categories/0", "/application-directory/42/premium/2", "/application-directory/0",
		"/discovery/applications/42/general", "/application-directory/42/general/2",
		"/discovery/applications/42/premium", "/discovery/applications/42/install", "/discovery/applications/42/about/3",
		"/discovery/applications/18446744073709551616", "/discovery/applications/42/store/18446744073709551616",
		"/discovery/applications/42/store/00", "/discovery/applications/categories/-1", "/discovery/applications/categories/9007199254740992",
		"/discovery/applications//search", "/discovery/applications/search?q=%0A", "/discovery/applications/search?page=2.5",
	} {
		if c.QueueDesktopLink("wailscord://-" + path) {
			t.Errorf("accepted %q", path)
		}
	}
	if got := s.TakeDesktopLink(42); got != "/users/25" {
		t.Errorf("invalid directory link displaced queued page with %q", got)
	}
}

func TestDesktopLinkAccountChange(t *testing.T) {
	s, _ := backgroundApp(t)
	c := s.c
	c.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelNone})
	for _, switching := range []bool{false, true} {
		c.QueueDesktopLink("wailscord://-/channels/@me/123")
		c.opts.Bus.Publish(session.TopicConnection, session.ConnectionEvent{State: "logged-out", Switching: switching})
		if got := s.TakeDesktopLink(42); got != "" {
			t.Fatalf("link survived sign-out (switching=%v): %q", switching, got)
		}
	}
}

func loginLinkApp(t *testing.T, on bool) (*AppService, *Core) {
	t.Helper()
	b := &bus.Bus{}
	sess, err := session.New(session.Options{Bus: b, DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	file := storage.NewFile(filepath.Join(t.TempDir(), "preferences.json"))
	if err := file.Save(Preferences{LoginLinks: on}); err != nil {
		t.Fatal(err)
	}
	c := NewCore(Options{Bus: b, Session: sess, Preferences: file})
	return &AppService{c: c}, c
}

func TestLoginLinkNeedsSwitch(t *testing.T) {
	s, c := loginLinkApp(t, false)
	for _, link := range []string{
		"discord://login/one-time?token=abc", "wailscord://login/one-time?token=abc", "wailscord://-/login/one-time?token=abc", "discord://-/shop",
	} {
		if c.QueueDesktopLink(link) {
			t.Errorf("accepted %s while the switch is off", link)
		}
	}
	if link, err := s.LaunchLink(t.Context()); err != nil || link != nil {
		t.Fatalf("launch link %+v, %v", link, err)
	}
}

func TestLoginLink(t *testing.T) {
	s, c := loginLinkApp(t, true)
	for _, link := range []string{
		"discord://login/one-time", "discord://login/one-time?token=", "discord://login/one-time?token=a&token=b",
		"discord://login/one-time?token=a%20b", "https://discord.com/login/one-time?token=abc", "discord://login/other?token=abc",
		"discord://app/open#https://discord.com.evil.example/login/one-time?token=abc", "discord://app/open#https://discord.com/other?token=abc",
		"discord://login/one-time?token=" + strings.Repeat("a", 2048),
	} {
		if c.QueueDesktopLink(link) {
			t.Errorf("accepted %.80s", link)
		}
	}
	for _, link := range []string{"discord://login/one-time?token=a.b-c_1", "DISCORD://-/login/one-time/?token=a.b-c_1", "wailscord://login/one-time?token=a.b-c_1",
		"discord://app/open#https://discord.com/login/one-time?token=a.b-c_1&fingerprint=1.x&attemptId=y",
	} {
		if !c.QueueDesktopLink(link) || c.link.ticket != "a.b-c_1" {
			t.Errorf("rejected %s", link)
		}
	}
	link, err := s.LaunchLink(t.Context())
	if err != nil || link == nil || link.Kind != "login" || link.Code != "" {
		t.Fatalf("launch link %+v, %v, want a login without its ticket", link, err)
	}
	s.ForgetLaunchLink()
	if c.link.ticket != "" {
		t.Fatal("kept the ticket of a declined login")
	}
	for _, link := range []string{"discord://-/shop", "discord://app/open#https://discord.com/shop"} {
		if !c.QueueDesktopLink(link) || c.link.path != "/shop" {
			t.Errorf("refused the page link %s", link)
		}
	}
}

func TestLoginLinkWhileSignedIn(t *testing.T) {
	s, c := loginLinkApp(t, true)
	if err := c.sess.State().Apply("READY", json.RawMessage(`{"user":{"id":"42"}}`)); err != nil {
		t.Fatal(err)
	}
	c.recordUpdate(updates.Status{CheckedAt: time.Now(), Level: updates.LevelNone})
	if !c.QueueDesktopLink("discord://login/one-time?token=abc") || c.link.ticket != "" {
		t.Fatal("kept a ticket that could replace the account")
	}
	if got := s.TakeDesktopLink(42); got != loginLinkPath {
		t.Fatalf("link = %q, want %q", got, loginLinkPath)
	}
}
