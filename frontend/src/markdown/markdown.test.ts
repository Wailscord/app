import { describe, expect, test, vi } from "vitest";

vi.mock("@/platform/native", () => ({
  AppService: { setLocation: vi.fn(async () => undefined) },
  DiscordService: {},
  proxied: (u: string) => u,
}));

const { parseInlineReply, parseMessage, parseTopic } = await import("./index");
const { destination, contentLink, gameProfileLinks } = await import("./links");

test("an install link opens a review, not a settings activation, callback or browser grant", () => {
  for (const host of ["discord.com", "discordapp.com", "canary.discord.com", "ptb.discord.com"]) {
    const url = `https://${host}/oauth2/authorize?client_id=40`;
    expect(destination(url)).toEqual({ kind: "install", id: "40", locked: false });
    const personal = `${url}&scope=applications.commands&integration_type=1`;
    expect(destination(personal)).toMatchObject({ kind: "install", id: "40", target: { type: 1, params: { scopes: ["applications.commands"], permissions: "0" } } });
    const guild = url.replace("/oauth2/", "/api/oauth2/") + "&scope=bot+applications.commands&guild_id=10&disable_guild_select=true&permissions=2048";
    expect(destination(guild)).toEqual({ kind: "install", id: "40", guildId: "10", locked: true,
      target: { type: 0, params: { scopes: ["bot", "applications.commands"], permissions: "2048" } } });
  }
});

test("callback fields, invalid IDs and ambiguous install requests cannot open an in-client approval", () => {
  const base = "https://discord.com/oauth2/authorize?client_id=";
  for (const suffix of ["0", "05", "18446744073709551616", "42&state=login", "42&redirect_uri=https%3A%2F%2Fexample.org", "42&response_type=code",
    "42&prompt=none", "42&nonce=n", "42&code_challenge=c", "42#access_token=secret", "42&scope=bot&other=1",
    "42&client_id=43", "42&scope=bot&scope=applications.commands", "42&scope[]=bot",
    "42&scope=bot&integration_type=5", "42&scope=bot&permissions=-1", "42&permissions=8",
    "42&guild_id=07", "42&guild_id=7&guild_id=8", "42&disable_guild_select=true", "42&scope=bot&permissions=0&permissions=8",
    "42&scope=" + "+".repeat(1000)]) {
    expect(destination(base + suffix)?.kind, suffix).toBe("external");
  }
  for (const origin of ["http://discord.com", "https://discord.com:8888", "https://bad.discord.com", "https://user@discord.com", "discord://-",
    "https://discord.com/other/..", "https://discord.com/a/%2e%2e", "https://discord.com\\."]) {
    const url = origin + "/oauth2/authorize?client_id=42";
    expect(destination(url)?.kind, url).not.toBe("install");
    expect(parseMessage(`[install](${url})`).some((n) => n.type === "link" && destination(n.target)?.kind === "install"), origin).toBe(false);
  }
});

test("an authorization link keeps its scopes and redirect for the review", () => {
  const url = "https://discord.com/oauth2/authorize?client_id=42&response_type=code&redirect_uri=https%3A%2F%2Fexample.org%2Fcb&state=a%26b&prompt=none&scope=identify+bot";
  const request = { kind: "oauth", clientId: "42", scopes: ["identify", "bot", "applications.commands"], permissions: "0", integrationType: undefined, locked: false,
    grant: { response_type: "code", redirect_uri: "https://example.org/cb", state: "a&b" } };
  expect(destination(url)).toEqual(request);
  expect(destination(url.replace("https://discord.com", "discord://-"))).toEqual(request);
  expect(destination("discord://-/oauth2/authorize?client_id=42&scope=identify")).toBeUndefined();
  expect(destination(url.replace("https://discord.com", "https://discord.com.example.org"))?.kind).toBe("external");
});

test("only the app protocol opens the device code page", () => {
  expect(destination("discord://-/activate")).toEqual({ kind: "device" });
  expect(destination("https://discord.com/activate?user_code=MOONVALE")?.kind).toBe("external");
});

test("only Discord activity paths keep bounded bookmark metadata, never arbitrary launch params", () => {
  const raw = "/activities/42/?link_id=0-123&custom_id=room%2Fseven&channel_id=94&referrer_id=87&discord_proxy_ticket=fake";
  for (const host of ["https://discord.com", "https://canary.discord.com", "discord://-"]) {
    expect(destination(host + raw)).toEqual({ kind: "activity", applicationId: "42",
      bookmark: { linkId: "0-123", customId: "room/seven", referrerId: "87", channelId: "94" } });
  }
  expect(destination("https://discord.com/activities/42?link_id=1-3-99&custom_id=a%00b&referrer_id=02&channel_id=0"))
    .toEqual({ kind: "activity", applicationId: "42", bookmark: {} });
  expect(destination("https://user@discord.com/activities/42")).toBeUndefined();
  for (const url of ["https://discord.com.evil.example/activities/42", "https://discord.com/activities/18446744073709551616",
    "https://discord.com/activities/04", "https://discord.com/activities/42/secret", "https://discord.com:7777/activities/42"]) {
    expect(destination(url)?.kind).toBe("external");
  }
});

test("Discord destinations preserve channel, thread and invite identities", () => {
  expect(destination("discord://-/channels/10/20/threads/30")).toMatchObject({ kind: "channel", guildId: "10", channelId: "20", threadId: "30" });
  expect(destination("https://discord.com/channels/@me/42/75?jump=true")).toMatchObject({ kind: "channel", guildId: null, channelId: "42", messageId: "75" });
  expect(destination("discord://channels/10/customize/23")).toEqual({ kind: "guildPage", guildId: "10", page: "customize", itemId: "23" });
  expect(destination("https://discord.gg/a-B_1?event=2")).toEqual({ kind: "invite", code: "a-B_1", eventId: "2" });
  expect(destination("https://ptb.discord.com/users/10")).toEqual({ kind: "profile", id: "10" });
  expect(destination("https://discord.com/users/10/?tab=wishlist&sku=17#buy")).toEqual({ kind: "profile", id: "10", tab: "wishlist" });
  expect(destination("discord://-/users/10?tab=wishlist&tab=wishlist")).toEqual({ kind: "profile", id: "10" });
  expect(destination("https://discord.com/users/10?tab=wishlist&pad=" + "a".repeat(1000))).toEqual({ kind: "profile", id: "10" });
  expect(destination("https://discordapp.com/invite/abc")).toEqual({ kind: "invite", code: "abc" });
});

test("thread deep links cannot reinterpret a DM, extra segment or rewritten URL as a post", () => {
  const path = "/channels/10/11/threads/12/13";
  for (const prefix of ["discord://-", "discord://", "https://canary.discord.com"]) {
    expect(destination(prefix + path + "?source=share#opaque")).toEqual({ kind: "channel", guildId: "10", channelId: "11", threadId: "12", messageId: "13" });
  }
  for (const bad of ["@me/11/threads/12", "@me/11/threads/12/13", "10/11/threads/11", "10/11/threads/12/013", "10/11/threads/12/13/14",
    "10/11/threads/12/18446744073709551616", "10/11/threads/0/13", "10//11/threads/12/13", "10/11/threads/12/13//"]) {
    expect(destination(`discord://-/channels/${bad}`)).toBeUndefined();
  }
  expect(destination("https://discord.com/channels/10/99/../11/threads/12/13")).toBeUndefined();
});

test("server dialogs never take a guild, settings values or commands from a query or fragment", () => {
  for (const prefix of ["", "https://discord.com", "https://ptb.discord.com", "discord://-", "discord://"]) {
    const open = (path: string) => destination(`${prefix}/guilds/${path}/?guild_id=20&action=save#apply`);
    expect(open("create")).toEqual({ kind: "guildDialog", action: "create" });
    expect(open("10/notification-settings")).toEqual({ kind: "guildDialog", action: "notifications", guildId: "10" });
    expect(open("10/settings/SAFETY/safety_automod")).toEqual({ kind: "guildDialog", action: "settings", guildId: "10", tab: "safety-automod" });
    expect(open("10/settings/GUILD_AUTOMOD")).toEqual({ kind: "guildDialog", action: "settings", guildId: "10", tab: "automod" });
    expect(open("settings/SAFETY/safety_permissions")).toMatchObject({ kind: "guildDialog", action: "settings", tab: "safety-permissions" });
    expect(open("10/settings/PROFILE/profile_visibility")).toMatchObject({ kind: "guildDialog", tab: "profile-visibility", guildId: "10" });
    expect(open("10/settings/tag")).toMatchObject({ kind: "guildDialog", tab: "tag", guildId: "10" });
    expect(open("settings/access")).toMatchObject({ kind: "guildDialog", tab: "access" });
    expect(open("settings/Engagement/engagement-guild-space")).toEqual({ kind: "guildDialog", action: "settings", tab: "engagement-guild-space" });
    expect(open("settings/boost_perks/boost_perks_vanity_url")).toMatchObject({ kind: "guildDialog", tab: "boost-perks-vanity" });
    expect(open("10/settings/overview/default-notifications")).toMatchObject({ guildId: "10", tab: "engagement-notifications" });
    expect(open("10/settings/access/access-discoverable")).toMatchObject({ guildId: "10", tab: "access-discoverable" });
    expect(open("10/settings/analytics")).toMatchObject({ guildId: "10", tab: "analytics" });
    expect(open("settings/COMMUNITY_WELCOME")).toMatchObject({ tab: "welcome" });
    expect(open("10/settings/linked-game-organization")).toMatchObject({ guildId: "10", tab: "linked-game" });
    expect(open("10/settings/role-subscriptions")).toMatchObject({ guildId: "10", tab: "subscriptions" });
    expect(open("settings/role-subscriptions/ROLE_SUBSCRIPTION_EMOJI")).toMatchObject({ tab: "subscriptions-emoji" });
    expect(open("settings/role-subscriptions/role-subscription-tier-template")).toMatchObject({ tab: "subscriptions-template" });
    expect(destination(`${prefix}/guilds/settings/role-subscriptions?feature=server-subscriptions-onboarding`)).toMatchObject({ tab: "subscriptions-onboard" });
    expect(destination(`${prefix}/guilds/settings/role-subscriptions?feature=server-subscriptions-create-tier-from-template`)).toMatchObject({ tab: "subscriptions-template" });
    expect(destination(`${prefix}/guilds/settings/role-subscriptions?feature=server-subscriptions-onboarding&feature=x`)).toMatchObject({ tab: "subscriptions" });
    expect(open("10/settings/GUILD_PRODUCTS")).toMatchObject({ guildId: "10", tab: "products" });
    expect(open("settings/role-subscriptions-store-page")).toMatchObject({ tab: "promo" });
    expect(open("10/settings/onboarding")).toMatchObject({ guildId: "10", tab: "onboarding" });
    expect(open("settings/onboarding/SERVER_GUIDE")).toMatchObject({ tab: "onboarding-guide" });
  }
  expect(destination("discord://guilds/18446744073709551615/settings/Audit_Log")).toMatchObject({ guildId: "18446744073709551615", tab: "audit" });
  expect(parseMessage("[Manage](/guilds/10/settings/guild-templates)")[0]).toMatchObject({ type: "link", target: "https://discord.com/guilds/10/settings/guild-templates" });
  expect(destination("https://discord.com.example/guilds/create")?.kind).toBe("external");
  expect(destination("https://discord.com/guilds/10/../create")).toBeUndefined();
  expect(destination("https://user@discord.com/guilds/create")).toBeUndefined();
  for (const invalid of ["create/10", "notification-settings", "10/notification-settings/42", "@me/settings", "0/settings", "01/settings",
    "18446744073709551616/settings", "10/settings/%72oles", "settings/roles/1", "10/settings/delete", "settings/constructor",
    "10/settings/tag/enable", "10/settings/tag-customize", "settings/tag/profile-visibility", "10/settings/profile/tag",
    "10/settings/community/enable", "settings/boost-perks/unlock", "settings/boost-perks/vanity-url",
    "settings/analytics/overview", "settings/welcome", "10/settings/integrations-links", "settings/linked-game",
    "10/settings/onboarding/preview", "settings/onboarding/server-guide/1",
    "10/settings/role-subscriptions/payment", "settings/role-subscription-emoji", "settings/guild-products/edit",
    "10/settings/../settings/roles", "10/settings/roles//", "10/settings/roles/safety-automod", "settings//roles"]) {
    expect(destination(`discord://-/guilds/${invalid}`)).toBeUndefined();
    expect(contentLink(`/guilds/${invalid}`).href).toBeUndefined();
  }
});

test("canonical community pages resolve before channel messages and reject trailing resource IDs", () => {
  for (const slug of ["@home", "channel-browser", "customize-community", "onboarding", "guild-space", "role-subscriptions", "member-safety", "member-applications"]) {
    const path = `/channels/10/${slug}`;
    for (const prefix of ["", "https://discord.com", "discord://-"]) {
      expect(destination(`${prefix}${path}/?role_id=1#apply`)).toEqual({ kind: "page", path });
    }
    for (const invalid of [`01/${slug}`, `18446744073709551616/${slug}`, `10/${slug}/42`, `10/other/%2e%2e/${slug}`]) {
      expect(destination(`discord://channels/${invalid}`)).toBeUndefined();
    }
  }
});

test("server boosts accept one perk selector but no checkout or account arguments", () => {
  const path = "/channels/10/boosts";
  const page = { kind: "page", path };
  for (const prefix of ["", "https://discord.com", "discord://-"]) {
    expect(destination(`${prefix}/guilds/10/premium-guild-subscriptions?token=private`)).toEqual({ kind: "guildDialog", action: "boosts", guildId: "10" });
    expect(destination(`${prefix}${path}/?powerupSkuId=42&checkout=1#apply`)).toEqual({ ...page, path: path + "?powerupId=42" });
    expect(destination(`${prefix}${path}?powerupId=guildTagsBadgePacks&powerupSkuId=1`)).toEqual({ ...page, path: path + "?powerupId=guildTagsBadgePacks" });
    for (const id of ["01", "1&powerupId=2", "1%26checkout%3Dtrue", "18446744073709551616", "confirm"]) {
      expect(destination(`${prefix}${path}?powerupId=${id}`)).toEqual(page);
    }
  }
  for (const raw of ["/channels/01/boosts", "/channels/@me/boosts", path + "/42", path + "//", "/channels/10/a/../boosts"]) {
    expect(destination("discord://-" + raw)).toBeUndefined();
  }
  expect(destination("https://discord.com.example" + path)?.kind).toBe("external");
});

test("Official Messages links open only the first-party guild page, never a channel or subroute", () => {
  const path = "/channels/10/official-messages";
  for (const prefix of ["", "https://discord.com", "https://ptb.discord.com", "discord://-", "discord://"]) {
    expect(destination(`${prefix}${path}/?preview=true#42`)).toEqual({ kind: "page", path });
  }
  expect(destination("discord://channels/10/official-messages")).toEqual({ kind: "page", path });
  expect(parseMessage(`[Official](${path})`)[0]).toMatchObject({ type: "link", target: `https://discord.com${path}` });
  expect(destination(`https://discord.com.example${path}`)?.kind).toBe("external");
  for (const invalid of ["@me/official-messages", "0/official-messages", "10/official-messages/42",
    "10/official-messages//", "10/other/../official-messages"]) {
    expect(destination(`discord://-/channels/${invalid}`)).toBeUndefined();
    expect(contentLink(`/channels/${invalid}`).href).toBeUndefined();
  }
});

test("Server Shop links accept only Discord or relative destinations and discard actions", () => {
  const path = "/channels/10/shop/18446744073709551615";
  for (const prefix of ["", "https://discord.com", "https://ptb.discord.com", "discord://-", "discord://"]) {
    expect(destination(`${prefix}${path}/?preview=true#buy`)).toEqual({ kind: "page", path });
  }
  expect(destination("discord://channels/10/shop")).toEqual({ kind: "page", path: "/channels/10/shop" });
  expect(parseMessage(`[Product](${path})`)[0]).toMatchObject({ type: "link", target: `https://discord.com${path}` });
  expect(contentLink(path).href).toBe(`https://discord.com${path}`);
  for (const prefix of ["https://discord.com.example", "https://discord.com:7777", "https://example.org"]) {
    expect(destination(prefix + path)?.kind).toBe("external");
  }
  for (const prefix of ["//discord.com", "https://user@discord.com", "discord://-:7"]) expect(destination(prefix + path)).toBeUndefined();
  for (const invalid of ["@me/shop", "01/shop", "18446744073709551616/shop", "10/shop/0", "10/shop/01", "10/shop/%31",
    "10/shop/18446744073709551616", "10/shop/1/buy", "10/shop//1", "10/shop/1//", "10/shop/1/../2", "10/shop/1\\2"]) {
    expect(destination(`discord://-/channels/${invalid}`)).toBeUndefined();
    expect(contentLink(`/channels/${invalid}`).href).toBeUndefined();
  }
  expect(parseMessage("https://discord.com/channels/10/shop/1/%2e%2e/2")[0].type).toBe("text");
});

test("Library content links only navigate to known pages and discard action parameters", () => {
  for (const path of ["/library", "/library/settings", "/library/inventory"]) {
    expect(destination(`https://discord.com${path}?code=private#claim`)).toEqual({ kind: "page", path });
    expect(destination(`discord://-${path}`)).toEqual({ kind: "page", path });
  }
  for (const action of ["test-mode", "launch"]) {
    const path = `/library/1400000000000081000/${action}`;
    for (const prefix of ["https://discord.com", "discord://-", "discord://"]) {
      expect(destination(`${prefix}${path}?originURL=https://example.org&branch_id=9#execute`)).toEqual({ kind: "page", path });
    }
  }
  for (const prefix of ["discord:", "discord:///", "discord://other.host", "discord://-:7"]) {
    expect(destination(`${prefix}/library/42/launch`)).toBeUndefined();
  }
  for (const path of ["1/uninstall", "01/test-mode", "0/launch", "42/launch/extra", "42/launch//", "42//launch", "9/../42/test-mode"]) {
    expect(destination(`discord://-/library/${path}`)).toBeUndefined();
  }
  expect(destination("discord://-/library/launch/123")).toBeUndefined();
  expect(destination("discord://-/library/inventory/claim")).toBeUndefined();
});

test("only known Discover and ICYMI destinations stay in the app", () => {
  for (const path of ["/icymi", "/discovery", "/discovery/servers", "/discovery/games", "/guild-discovery"]) {
    expect(destination(`https://discord.com${path}/?ref=share#item`)).toEqual({ kind: "page", path });
    expect(destination(`discord://-${path}/accept`)).toBeUndefined();
  }
  for (const id of ["0", "01", "18446744073709551616", "22&code=secret", "22#claim"]) {
    expect(destination(`discord://-/discovery/servers?game=${id}`)).toEqual({ kind: "page", path: "/discovery/servers" });
  }
  const game = "/discovery/servers?game=22";
  expect(destination(`https://discord.com${game}`)).toEqual({ kind: "page", path: game });
  expect(destination("discord://-/discovery/quests/claim")).toBeUndefined();
  expect(destination("https://discord.com/discovery/unknown")?.kind).toBe("external");
});

test("Shop collection links select a single page without forwarding actions or credentials", () => {
  for (const prefix of ["https://discord.com/", "discord://-/", "discord:///", "discord://"]) {
    expect(destination(prefix + "shop/collection/21/?applicationId=3&skuId=7#pay")).toEqual({ kind: "page", path: "/shop/collection/21" });
    expect(destination(prefix + "store/skus/22/old-item?section=orbs")).toEqual({ kind: "page", path: "/store" });
    expect(destination(prefix + "store/applications/21")).toEqual({ kind: "page", path: "/store" });
  }
  for (const path of ["0", "01", "18446744073709551616", "1/pay", "1//", "%32", "1/../2", "1%2F2", "1\\2"]) {
    expect(destination("discord://-/shop/collection/" + path)).toBeUndefined();
  }
  expect(destination("https://discord.com/shop/collection/1/%2e%2e/2")).toBeUndefined();
  expect(destination("https://discord.com.example/shop/collection/21")?.kind).toBe("external");
  expect(destination("https://user@discord.com/shop/collection/21")).toBeUndefined();
});

test.each(["shop?tab=orbs", "store?section=orbs", "store?perk=nitroOrbsRewards", "quest-home?quest_id=10#20", "discovery/quests?quest_id=10#20"])("reward links retain their requested destination (%s)", (path) => {
  for (const prefix of ["https://discord.com/", "discord://-/", "discord://"]) {
    expect(destination(prefix + path)).toEqual({ kind: "page", path: "/" + path });
  }
  expect(destination("https://discord.com.example/" + path)?.kind).toBe("external");
});

test.each([
  ["application-directory?join=1", "applications"],
  ["application-directory/search?category_id=0&page=3", "applications/categories/0"],
  ["application-directory/search?q=&category_id=4&page=5", "applications/search?category_id=4"],
  ["application-directory/42/premium?preview=true", "applications/42/store"],
  ["application-directory/42?preview=true&install=true", "applications/42?preview=true"],
  ["discovery/applications/search?page=3&category_id=5&q=a%26b&launch=1#join", "applications/search?q=a%26b&category_id=5&page=3"],
  ["discovery/applications/42/about?custom_url=bad", "applications/42"],
  ["discovery/applications/42/images?install=true", "applications/42"],
  ["application-directory/42/privacy/", "applications/42"],
  ["application-directory/42/general/?preview=true&start_application_install=true&launch_activity=true", "applications/42?preview=true"],
  ["discovery/applications/42/store/7/?auto_install=true", "applications/42/store/7"],
])("directory content links only carry view state (%s)", (input, canonical) => {
  for (const prefix of ["https://discord.com/", "discord://-/", "discord://"]) {
    expect(destination(prefix + input)).toEqual({ kind: "page", path: `/discovery/${canonical}` });
  }
  expect(destination("https://discord.com.example/" + input)?.kind).toBe("external");
});

test("directory links reject malformed paths, invalid IDs and actions", () => {
  for (const target of [
    "0", "01", "18446744073709551616", "3/about/1", "3/store/0", "3/store/18446744073709551616", "3/store/1/2",
    "categories/9007199254740992", "categories/-1", "search/page", "search?q=%0a", "search?page=1.5", "search//",
    "3/launch", "3/install", "3/premium", "3/general", "3/join", "3%2Fstore",
  ]) {
    expect(destination(`discord://-/discovery/applications/${target}`)).toBeUndefined();
  }
  expect(destination("discord://-/application-directory/categories/3")).toBeUndefined();
  expect(destination("discord://-/application-directory/3/premium/1")).toBeUndefined();
  expect(destination("discord://-/application-directory/3/general/1")).toBeUndefined();
});

test("game links discard the slug and query and only trust Discord destinations", () => {
  for (const url of ["https://discord.com/games/123/sky-2/?ref=share#x", "discord://-/games/123", "discord://games/123"]) {
    expect(destination(url)).toEqual({ kind: "page", path: "/games/123" });
  }
  for (const path of ["0", "01", "123456789012345678901", "123/a/b", "123/a%2Fb", "123/a_b"]) {
    expect(destination(`discord://-/games/${path}`)).toBeUndefined();
  }
  expect(destination("https://discord.com:8443/games/1")?.kind).toBe("external");
  expect(destination("https://discord.com.example/games/1")?.kind).toBe("external");
});

test("game previews use distinct actual links, skip code and unrelated hosts, and cap at ten", () => {
  const url = "https://discord.com/games/";
  const cards = (text: string) => gameProfileLinks(parseMessage(text));
  expect(cards(`\`${url}1\`\n\`\`\`\n${url}2\n\`\`\`\nhttps://discord.com.example/games/3`)).toBeUndefined();
  expect(cards(`${url}4/one ${url}4/two [Sky](${url}5)\n- ||${url}6||`)).toEqual(["4", "5", "6"]);
  const ids = Array.from({ length: 11 }, (_, i) => String(i + 1));
  expect(cards(ids.map((id) => url + id).join(" "))).toEqual(ids.slice(0, 10));
});

test("shared templates open previews only for known hosts and a single code", () => {
  for (const prefix of ["https://discord.new/", "https://discord.com/template/", "discord://-/template/", "discord://template/"]) {
    expect(destination(`${prefix}Cut-9/?ref=share`)).toEqual({ kind: "template", code: "Cut-9" });
  }
  for (const url of ["https://discord.new.example/Cut-9", "https://discord.new:123/Cut-9", "https://discord.new/a%2Fb", "https://discord.new/a/b"]) {
    expect(destination(url)?.kind).toBe("external");
  }
  expect(destination("discord://-/template/a/login")).toBeUndefined();
  expect(destination("https://discord.new@evil.example/a")).toBeUndefined();
});

test("event links retain both IDs and only dispatch for Discord hosts", () => {
  const path = "events/123456789123456789/987654321987654321";
  for (const prefix of ["https://discord.com/", "discord://-/", "discord://"]) {
    expect(destination(`${prefix}${path}/?ref=chat`)).toEqual({ kind: "event", guildId: "123456789123456789", eventId: "987654321987654321" });
    expect(destination(`${prefix}${path}/1560000000000000000`)).toEqual({
      kind: "event", guildId: "123456789123456789", eventId: "987654321987654321", occurrenceId: "1560000000000000000",
    });
  }
  expect(destination(`https://discord.com.example/${path}`)?.kind).toBe("external");
  expect(destination(`discord://-/${path}/unexpected`)).toBeUndefined();
  expect(destination("discord://events/10/not-an-id")).toBeUndefined();
  expect(destination(`discord://-/${path}/0`)).toBeUndefined();
  expect(destination(`discord://-/${path}/123/456`)).toBeUndefined();
});

test("untrusted links never dispatch native commands or impersonate an internal route", () => {
  expect(destination("steam://run/123")?.kind).toBe("external");
  for (const raw of ["discord://-/unknown", "javascript:alert(1)", "file:///tmp/x", "https://discord.com@other.example/", "https://discord.com/\u202eabc"]) {
    expect(destination(raw)).toBeUndefined();
    expect(contentLink(raw).href).toBeUndefined();
  }
  for (const raw of ["https://discord.com.example/channels/1/2", "https://discord.com:9090/users/2", "https://discord.gg.example/invite"]) {
    expect(destination(raw)?.kind).toBe("external");
  }
});

describe("parseMessage", () => {
  test("bold, italics in both forms, underline, strikethrough", () => {
    expect(parseMessage("**b** *i* _j_ __u__ ~~s~~")).toEqual([
      { type: "strong", content: [{ type: "text", content: "b" }] },
      { type: "text", content: " " },
      { type: "em", content: [{ type: "text", content: "i" }] },
      { type: "text", content: " " },
      { type: "em", content: [{ type: "text", content: "j" }] },
      { type: "text", content: " " },
      { type: "u", content: [{ type: "text", content: "u" }] },
      { type: "text", content: " " },
      { type: "s", content: [{ type: "text", content: "s" }] },
    ]);
  });

  test("bold italic nests", () => {
    expect(parseMessage("***x***")).toEqual([{ type: "em", content: [{ type: "strong", content: [{ type: "text", content: "x" }] }] }]);
  });

  test("snake_case words are not italic", () => {
    expect(parseMessage("snake_case_name")).toEqual([{ type: "text", content: "snake_case_name" }]);
  });

  test("spoilers, inline code and escapes", () => {
    expect(parseMessage("||secret|| `a*b*` \\*no\\*")).toEqual([
      { type: "spoiler", content: [{ type: "text", content: "secret" }] },
      { type: "text", content: " " },
      { type: "inlineCode", content: "a*b*" },
      { type: "text", content: " *no*" },
    ]);
  });

  test("code block with language", () => {
    expect(parseMessage("```js\nconst a = 1;\n```")).toEqual([{ type: "codeBlock", lang: "js", content: "const a = 1;", inQuote: false }]);
  });

  test("block quotes, single line and >>>", () => {
    expect(parseMessage("> hi\nthere")).toEqual([
      { type: "blockQuote", content: [{ type: "text", content: "hi\n" }] },
      { type: "text", content: "there" },
    ]);
    expect(parseMessage(">>> a\nb")[0]).toEqual({ type: "blockQuote", content: [{ type: "text", content: "a\nb" }] });
  });

  test("headers and subtext only at line start", () => {
    expect(parseMessage("# Title")).toEqual([{ type: "heading", level: 1, content: [{ type: "text", content: "Title" }] }]);
    expect(parseMessage("-# small")).toEqual([{ type: "subtext", content: [{ type: "text", content: "small" }] }]);
    expect(parseMessage("a # b")).toEqual([{ type: "text", content: "a # b" }]);
  });

  test("unordered and ordered lists", () => {
    const [list] = parseMessage("- one\n- two");
    expect(list).toMatchObject({ type: "list", ordered: false, items: [[{ type: "text", content: "one" }], [{ type: "text", content: "two" }]] });
    expect(parseMessage("3. x")[0]).toMatchObject({ type: "list", ordered: true, start: 3 });
  });

  test("autolinks and masked links", () => {
    expect(parseMessage("see https://discord.com/x).")).toEqual([
      { type: "text", content: "see " },
      { type: "link", content: [{ type: "text", content: "https://discord.com/x" }], target: "https://discord.com/x", masked: false },
      { type: "text", content: ")." },
    ]);
    expect(parseMessage("[click](https://example.com)")).toEqual([
      { type: "link", content: [{ type: "text", content: "click" }], target: "https://example.com/", title: undefined, masked: true },
    ]);
  });

  test("masked links whose text is a URL stay text", () => {
    expect(parseMessage("[https://a.com](https://b.com)")[0]).toMatchObject({ type: "text" });
  });

  test("mentions, roles, channels, everyone and commands", () => {
    expect(parseMessage("<@1> <@!2> <@&3> <#4> @everyone </ban user:5>")).toEqual([
      { type: "mention", userId: "1" },
      { type: "text", content: " " },
      { type: "mention", userId: "2" },
      { type: "text", content: " " },
      { type: "roleMention", roleId: "3" },
      { type: "text", content: " " },
      { type: "channelMention", channelId: "4" },
      { type: "text", content: " " },
      { type: "everyone", text: "@everyone" },
      { type: "text", content: " " },
      { type: "commandMention", commandName: "ban user", commandId: "5" },
    ]);
  });

  test("emoji-only messages are jumbo", () => {
    expect(parseMessage("<:wave:123> :smile:")).toEqual([
      { type: "customEmoji", emojiId: "123", name: ":wave:", animated: false, jumboable: true },
      { type: "text", content: " " },
      { type: "emoji", name: ":smile:", surrogate: "😄", jumboable: true },
    ]);
    expect(parseMessage("hi 😄")).toEqual([
      { type: "text", content: "hi " },
      { type: "emoji", name: ":smile:", surrogate: "😄" },
    ]);
  });

  test("timestamps with styles", () => {
    expect(parseMessage("<t:1700000000:R> <t:1700000000>")).toEqual([
      { type: "timestamp", timestamp: "1700000000", format: "R" },
      { type: "text", content: " " },
      { type: "timestamp", timestamp: "1700000000", format: "f" },
    ]);
  });

  test("guild navigation links", () => {
    expect(parseMessage("<id:customize>")).toEqual([{ type: "staticRouteLink", id: "customize", itemId: undefined }]);
  });
});

describe("reduced rule sets", () => {
  test("topics have no code blocks or quotes", () => {
    expect(parseTopic("> not a quote").some((n) => n.type === "blockQuote")).toBe(false);
  });

  test("reply previews turn code blocks into inline code", () => {
    expect(parseInlineReply("```\ncode\n```")).toEqual([{ type: "inlineCode", content: "code" }]);
  });
});
