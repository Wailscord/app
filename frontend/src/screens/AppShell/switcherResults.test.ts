import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit, select, setDraft } from "@/stores";
import { cacheGameRecords } from "@/stores/actions/statusGames";
import { Permissions, idFromTimestamp } from "@/utils";
import { setStreamerMode } from "@/views/settings/streamerMode";
import { recordSwitcherVisit, useSwitcherHistory } from "./switcherHistory";
import { newTabSuggestions, switcherGame, switcherGameQuery, switcherIndex, switcherResults } from "./switcherResults";
import { navigationTarget } from "./keybindNavigation";

vi.mock("@/platform/native", () => ({ proxied: (url: string) => url }));

const person = (id: string, username: string) => ({ id, username, global_name: null, discriminator: "0", avatar: null });
const me = person("1", "myself");
const friend = { ...person("2", "wave"), global_name: "Élodie", discriminator: "2121" };
const member = { flags: 0, join_timestamp: "2026-03-01T00:00:00Z" };
const hidden = [{ id: "10", type: 0, deny: String(Permissions.VIEW_CHANNEL), allow: "0" }];
const last = idFromTimestamp(Date.UTC(2026, 2, 4));

function ready() {
  emit("READY", {
    user: me,
    users: [friend, person("3", "keytar"), person("4", "requester"), person("5", "blocked"), person("6", "outsider")],
    relationships: [{ id: "2", type: 1, nickname: "Frost" }, { id: "5", type: 2 }],
    private_channels: [
      { id: "51", type: 1, recipient_ids: ["2"], last_message_id: last },
      { id: "52", type: 3, name: "Quartet", recipient_ids: ["2", "3"] },
      { id: "53", type: 3, recipients: [me, friend, person("7", "guest")] },
      { id: "54", type: 1, recipient_ids: ["4"], is_message_request: true },
      { id: "55", type: 1, recipient_ids: ["5"] },
    ],
    guilds: [{
      id: "10", name: "Summer Camp", owner_id: "2", joined_at: member.join_timestamp,
      roles: [{ id: "10", permissions: String(Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY | Permissions.SEND_MESSAGES | Permissions.CONNECT) }],
      channels: [
        { id: "11", type: 0, name: "restricted", permission_overwrites: hidden },
        { id: "12", type: 0, name: "band-room", parent_id: "13", last_message_id: last },
        { id: "13", type: 4, name: "Music" },
        { id: "14", type: 2, name: "Band room" },
        { id: "15", type: 13, name: "Recital" },
        { id: "16", type: 15, name: "pedals" },
        { id: "17", type: 0, name: "schedule", last_message_id: last },
      ],
      threads: [
        { id: "31", type: 11, parent_id: "12", name: "tuning", member },
        { id: "32", type: 11, parent_id: "12", name: "unjoined" },
        { id: "33", type: 12, parent_id: "12", name: "private" },
        { id: "34", type: 11, parent_id: "12", name: "archived", member, thread_metadata: { archived: true } },
        { id: "35", type: 19, parent_id: "11", name: "hidden thread", member },
      ],
      members: [{ user_id: "2", nick: "Bassist", roles: [] }],
    }],
    read_state: { entries: [{ id: "17", mention_count: 2 }, { id: "51", last_message_id: last }] },
  });
  select(null, null);
}

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  ready();
});

afterEach(() => {
  emit("LOGOUT", null);
  vi.unstubAllGlobals();
});

function find(query: string, guildId: string | null = null) {
  return switcherResults(switcherIndex(), query, [], null, guildId).flatMap((section) => section.items);
}

test("voice search includes Stages, while typed channel search ranks text ahead of voice chat", () => {
  expect(find(" ! ").map((item) => item.name)).toEqual(["Band room", "Recital"]);
  expect(find("#").map((item) => item.name)).toEqual(["pedals", "schedule", "band-room", "tuning"]);
  expect(find("#band room").map((item) => item.id)).toEqual(["12", "14"]);
  expect(find("!band room").map((item) => item.id)).toEqual(["14"]);
  emit("CHANNEL_UPDATE", { id: "14", permission_overwrites: [{ id: "10", type: 0, deny: String(Permissions.CONNECT), allow: "0" }] });
  expect(find("!band room")).toEqual([]);
  expect(find("#band room").map((item) => item.id)).toEqual(["12"]);
  expect(find("#camp tuning band").map((item) => item.id)).toEqual(["31"]);
  expect(find("*sc").map((item) => item.id)).toEqual(["10"]);
  expect(find("!12")).toEqual([]);
  expect(find("#31").map((item) => item.name)).toEqual(["tuning"]);
});

test("keyboard and search follow category opt-ins, joined threads and exceptional mentions", () => {
  const route = { name: "channel", guildId: "10", channelId: "12", messageId: null, threadId: null } as const;
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "10", flags: 16384, hide_muted_channels: true,
    channel_overrides: [{ channel_id: "13", flags: 4096 }, { channel_id: "16", flags: 4096, muted: true }],
  });
  expect(find("#").map((item) => item.id)).toEqual(["17", "12", "31"]);
  expect(navigationTarget(route, "nextChannel")).toBe("/channels/10/31");
  expect(navigationTarget(route, "previousChannel")).toBe("/channels/10/17");
  emit("THREAD_MEMBERS_UPDATE", { id: "31", removed_member_ids: ["1"] });
  expect(navigationTarget(route, "nextChannel")).toBe("/channels/10/17");
  emit("MESSAGE_ACK", { channel_id: "17", message_id: last });
  expect(navigationTarget(route, "nextChannel")).toBeUndefined();
  expect(find("#").map((item) => item.id)).toEqual(["12"]);
});

test("a ping in a hidden category exposes its thread without revealing siblings or surviving a revoked membership", () => {
  const route = { name: "channel", guildId: "10", channelId: "17", messageId: null, threadId: null } as const;
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "10", flags: 16384, hide_muted_channels: true,
    channel_overrides: [{ channel_id: "13", muted: true }],
  });
  const thread = { id: "33", type: 12, name: "private", parent_id: "12" };
  emit("THREAD_LIST_SYNC", { guild_id: "10", channel_ids: ["12"], threads: [thread, { ...thread, id: "31", type: 11, name: "tuning" }],
    members: [{ ...member, id: "33" }, { ...member, id: "31" }] });
  emit("MESSAGE_CREATE", { id: last, channel_id: "33", guild_id: "10", author: friend, type: 0, mentions: [me], mention_roles: [] });
  expect(find("#").map((item) => item.id)).toEqual(["17", "12", "33"]);
  expect(navigationTarget(route, "nextUnread")).toBe("/channels/10/33");
  expect(navigationTarget(route, "nextMention")).toBe("/channels/10/33");
  expect(navigationTarget({ ...route, channelId: "12", threadId: "33" }, "previousMention")).toBe("/channels/10/17");
  emit("THREAD_LIST_SYNC", { guild_id: "10", channel_ids: ["12"], threads: [thread], members: [{ id: "33", user_id: "2" }] });
  expect(find("#").map((item) => item.id)).toEqual(["17"]);
  expect(navigationTarget(route, "nextUnread")).toBeUndefined();
  expect(navigationTarget(route, "nextMention")).toBeUndefined();
});

test("mention shortcuts skip plain unreads, cross muted servers and wrap without returning the current channel", () => {
  const route = { name: "channel", guildId: "10", channelId: "31", messageId: null, threadId: null } as const;
  expect(navigationTarget(route, "previousUnread")).toBe("/channels/10/12");
  expect(navigationTarget(route, "previousMention")).toBe("/channels/10/17");
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "10", muted: true, channel_overrides: [] });
  const dm = { ...route, guildId: null, channelId: "51" };
  expect(navigationTarget(dm, "nextUnread")).toBeUndefined();
  expect(navigationTarget(dm, "nextMention")).toBe("/channels/10/17");
  expect(navigationTarget(dm, "previousMention")).toBe("/channels/10/17");
  emit("MESSAGE_ACK", { channel_id: "17", message_id: last });
  expect(navigationTarget(dm, "nextMention")).toBeUndefined();
});

test("unread shortcuts ignore ordinary messages in mentions-only channels but still find pings", () => {
  const route = { name: "channel", guildId: "10", channelId: "31", messageId: null, threadId: null } as const;
  emit("NOTIFICATION_SETTINGS_UPDATE", { flags: 16 });
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "10", flags: 4096, channel_overrides: [] });
  expect(navigationTarget(route, "previousUnread")).toBe("/channels/10/17");
  emit("MESSAGE_ACK", { channel_id: "17", message_id: last });
  expect(navigationTarget(route, "previousUnread")).toBeUndefined();
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "10", flags: 4096, channel_overrides: [{ channel_id: "13", flags: 1024 }] });
  expect(navigationTarget(route, "previousUnread")).toBe("/channels/10/12");
});

test("navigation leaves the shop through the Home sidebar without using a stale selection", () => {
  select("10", "12");
  const shop = { name: "shop", search: "" } as const;
  expect(navigationTarget(shop, "nextServer")).toBe("/channels/10");
  expect(navigationTarget(shop, "nextChannel")).toBe("/channels/@me/51");
  expect(navigationTarget(shop, "previousMention")).toBe("/channels/10/17");
});

test("channel shortcuts from Members stay in the current server", () => {
  const route = { name: "member-safety", guildId: "10" } as const;
  expect(navigationTarget(route, "nextChannel")).toBe("/channels/10/16");
  expect(navigationTarget(route, "nextServer")).toBe("/channels/@me");
});

test("navigation enters pinned conversations and skips filtered DMs even with stale pins", () => {
  const home = { name: "channel", guildId: null, channelId: null, messageId: null, threadId: null } as const;
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: null, channel_overrides: [
    { channel_id: "52", flags: 2048 }, { channel_id: "54", flags: 2048 },
  ] });
  expect(navigationTarget(home, "nextChannel")).toBe("/channels/@me/52");
  expect(navigationTarget({ ...home, channelId: "52" }, "nextChannel")).toBe("/channels/@me/51");
  emit("CHANNEL_UPDATE", { id: "52", flags: 1 << 26 });
  expect(navigationTarget(home, "nextChannel")).toBe("/channels/@me/51");
  expect(find("quartet")).toEqual([]);
  expect(find("@requester")).toEqual([]);
});

test("pinning a parent moves its joined threads with it without revealing denied channels", () => {
  const route = { name: "channel", guildId: "10", channelId: "12", messageId: null, threadId: null } as const;
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "10", channel_overrides: [
    { channel_id: "11", flags: 6144 }, { channel_id: "12", flags: 6144, muted: true },
  ], hide_muted_channels: true });
  expect(navigationTarget(route, "nextChannel")).toBe("/channels/10/31");
  expect(navigationTarget({ ...route, channelId: "31" }, "nextChannel")).toBe("/channels/10/16");
  expect(find("#").map((item) => item.id)).toEqual(["12", "31", "16", "17"]);
});

test("a group and its users are independent options, even with embedded-only recipients", () => {
  expect(find("keytar").map((item) => item.id)).toEqual(["3", "52"]);
  expect(find("@keytar", "10")).toMatchObject([{ kind: "user", id: "3", channel: undefined }]);
  expect(find("@guest")).toMatchObject([{ kind: "user", id: "7", channel: undefined }]);
  expect(find("quartet")).toMatchObject([{ kind: "group", channel: { id: "52" } }]);
  expect(find("guest").find((item) => item.kind === "group")?.name).toBe("Frost, guest");
  expect(find("@quartet")).toEqual([]);
});

test("aliases share one DM, and double-at searches beyond current server contacts", () => {
  for (const q of ["@wave#2121", "@Bassist", "@elodie", "@Frost", "@51"]) {
    expect(find(q)).toMatchObject([{ kind: "user", name: "Frost", channel: { id: "51" } }]);
  }
  expect(find("@outsider", "10")).toEqual([]);
  expect(find("@@outsider", "10").map((item) => item.id)).toEqual(["6"]);
  expect(find("@@")).toEqual([]);
});

test("bare @ and @@ show only the latest distinct, visible speakers in the current conversation", () => {
  const recent = (channel: string, prefix: string) => switcherResults(switcherIndex(), prefix, [], channel, null)
    .flatMap((section) => section.items.map((row) => row.id));
  const authors = [friend, person("3", "keytar"), friend, me, person("5", "blocked"), person("4", "requester")];
  const messages = authors.map((author, i) => ({ channel_id: "52", id: String(100 + i), author, type: 0 }));
  emit("LOAD_MESSAGES_SUCCESS", { channelId: "52", messages: messages.reverse(), kind: "initial", limit: 50 });
  expect(recent("52", "@")).toEqual(["2", "3"]);
  expect(recent("52", "@@")).toEqual(["2", "3"]);
  expect(recent("51", "@")).toEqual([]);
  emit("CHANNEL_UPDATE", { id: "52", flags: 1 << 26 });
  expect(recent("52", "@@")).toEqual([]);
});

test("recent authors exclude webhooks, pending members and users who left", () => {
  for (const id of ["2", "3"]) emit("GUILD_MEMBER_UPDATE", { guild_id: "10", user: person(id, `user${id}`),
    roles: [], joined_at: member.join_timestamp, pending: id === "3" });
  const messages = ["2", "3", "6"].map((id) => ({ channel_id: "12", id: `10${id}`, author: person(id, `user${id}`), type: 0 }));
  emit("LOAD_MESSAGES_SUCCESS", { channelId: "12", messages, kind: "initial", limit: 50 });
  const speakers = () => switcherResults(switcherIndex(), "@", [], "12", "10").flatMap((s) => s.items.map((row) => row.id));
  expect(speakers()).toEqual(["2"]);
  emit("GUILD_MEMBER_REMOVE", { guild_id: "10", user: friend });
  expect(speakers()).toEqual([]);
  emit("LOAD_MESSAGES_SUCCESS", { channelId: "51", messages: [{ ...messages[0], channel_id: "51", webhook_id: "2" }], kind: "initial", limit: 50 });
  expect(switcherResults(switcherIndex(), "@", [], "51", null)).toEqual([]);
});

test("pasted links preserve message and thread targets, but never expose hidden or mismatched channels", () => {
  const link = (path: string) => find(`https://discord.com/channels/${path}`)[0];
  expect(link("10/12/500?x=1#fragment")).toMatchObject({ name: "Go to message", target: { guildId: "10", channelId: "12", messageId: "500" } });
  expect(link("10/12/threads/31")).toMatchObject({ name: "Go to link", target: { threadId: "31" } });
  expect(link("10/12/threads/31/500")).toMatchObject({ name: "Go to message", target: { channelId: "12", threadId: "31", messageId: "500" } });
  expect(link("@me/51/500")).toMatchObject({ target: { guildId: null, channelId: "51", messageId: "500" } });
  for (const path of ["10/11/500", "10/17/threads/31", "10/12/threads/33", "@me/12/500", "10/51", "999/12", "@me/54", "@me/55", "@me/56"]) {
    expect(link(path)).toMatchObject({ id: "locked", target: null });
  }
  emit("CHANNEL_UPDATE", { id: "12", permission_overwrites: [{ id: "10", type: 0, deny: String(Permissions.READ_MESSAGE_HISTORY), allow: "0" }] });
  expect(link("10/12/500")).toMatchObject({ id: "locked", target: null });
  expect(link("10/12/threads/31/500")).toMatchObject({ id: "locked", target: null });
  expect(link("10/12")).toMatchObject({ target: { channelId: "12" } });
  emit("READY", { user: person("9", "other"), users: [friend], private_channels: [], guilds: [] });
  expect(link("@me/51/500")).toMatchObject({ id: "locked", target: null });
});

test("pasting a public changelog link selects its edition without keeping tracking data", () => {
  const result = find("https://discord.com/changelogs/2026-11-19?source=private#ignore");
  expect(result[0]).toMatchObject({ id: "link", target: { kind: "page", path: "/settings/changelogs/2026-11-19" } });
  expect(find("https://discord.com/settings/changelogs/2026-02-29")).toEqual([]);
});

test("server links in the switcher follow membership, moderation access and the exact settings tab", () => {
  const link = (path: string) => find(`https://discord.com/${path}`)[0];
  const locked = { id: "locked", target: null };
  expect(link("guilds/10/notification-settings")).toMatchObject({ target: { guildId: "10", action: "notifications" } });
  expect(link("guilds/10/settings/roles")).toMatchObject(locked);
  expect(link("channels/10/member-applications")).toMatchObject(locked);
  emit("GUILD_UPDATE", { id: "10", features: ["COMMUNITY"] });
  emit("GUILD_ROLE_UPDATE", { guild_id: "10", role: { id: "10", permissions: String(Permissions.VIEW_CHANNEL | Permissions.MANAGE_ROLES) } });
  expect(link("guilds/10/settings/roles")).toMatchObject({ target: { guildId: "10", tab: "roles" } });
  expect(link("guilds/10/settings/audit-log")).toMatchObject(locked);
  expect(link("channels/10/member-applications")).toMatchObject({ target: { path: "/channels/10/member-applications" } });
  expect(link("channels/10/guild-space")).toMatchObject(locked);
  expect(link("channels/10/official-messages")).toMatchObject(locked);
  expect(link("channels/10/role-subscriptions")).toMatchObject({ id: "link" });
  expect(link("channels/10/boosts?powerupId=42")).toMatchObject({ id: "link" });
  expect(link("channels/10/channel-browser")).toMatchObject({ id: "link" });
  expect(link("channels/10/@home")).toMatchObject(locked);
  expect(link("channels/10/guide/12")).toMatchObject(locked);
  emit("GUILD_UPDATE", { id: "10", features: ["COMMUNITY", "GUILD_ONBOARDING", "GUILD_SERVER_GUIDE"] });
  emit("CHANNEL_UPDATE", { id: "12", guild_id: "10", flags: 128 });
  expect(link("channels/10/@home")).toMatchObject({ id: "link" });
  emit("GUILD_UPDATE", { id: "10", joined_at: null });
  expect(link("guilds/10/notification-settings")).toMatchObject(locked);
  expect(link("guilds/10/settings/roles")).toMatchObject(locked);
  expect(link("channels/10/role-subscriptions")).toMatchObject(locked);
  expect(link("channels/10/boosts")).toMatchObject(locked);
  expect(link("channels/10/@home")).toMatchObject(locked);
  expect(link("channels/10/customize-community")).toMatchObject(locked);
});

test("invite previews and app destinations never substitute an external URL", () => {
  for (const raw of ["discord.gg/ABC-123", "https://discord.com/invite/ABC-123"]) {
    expect(find(raw)).toMatchObject([{ name: "Open invite", target: { kind: "invite", code: "ABC-123" } }]);
  }
  for (const raw of ["https://discord.com.evil.test/shop", "https://user@discord.com/shop", "https://discord.gg:444/shop", "https://discord.com/login"]) {
    expect(find(raw)).toEqual([]);
  }
  expect(find("App Directory")[0]).toMatchObject({ name: "Apps", target: { kind: "page", path: "/discovery/applications" } });
  for (const [name, path] of [["Settings", "/settings"], ["Nitro", "/store"], ["Shop", "/shop"], ["Apps", "/discovery/applications"], ["Quests", "/quest-home"]]) {
    expect(find(name)[0]).toMatchObject({ name, target: { kind: "page", path } });
    expect(find(`#${name}`)).toEqual([]);
  }
});

test("feature and school shortcuts show an action, never an address, code or gift recipient", () => {
  expect(find("discord.com/member-verification-for-hub/42/x-9?email=private")).toMatchObject([
    { name: "Open invite", target: { kind: "studentHub", guildId: "42", code: "x-9" } },
  ]);
  expect(find("discord.com/feature/gift?user_id=12")[0]).toHaveProperty("target", { kind: "gift" });
  expect(find("discord://-/feature/addFriends")[0]).toHaveProperty("target", { kind: "friends", tab: "add" });
  expect(find("https://discord.com/member-verification-for-hub/42/one/two")).toEqual([]);
});

test("Orbs actions distinguish the shop tab from filtered quests and keep the regular pages first", () => {
  const shop = { name: "Orbs Shop", target: { kind: "page", path: "/shop?tab=orbs" } };
  const quests = { name: "Orbs Quests", target: { kind: "page", path: "/quest-home?filter=reward_virtual_currency" } };
  expect(find("Orbs")).toMatchObject([shop, quests]);
  expect(find("Shop").slice(0, 2)).toMatchObject([{ name: "Shop" }, shop]);
  expect(find("Orbs Shop")[0]).toMatchObject(shop);
  for (const query of ["Orb Quests", "orbs quests"]) expect(find(query)[0]).toMatchObject(quests);
  for (const prefix of ["#", "!", "@", "@@", "*", "$"]) expect(find(prefix + "Orbs")).toEqual([]);
});

test("only an explicit game title goes to autocomplete, never a conversation search, message link or invite", () => {
  for (const query of ["", "$", "  $   ", "Pixel", "Frost", "$@Frost", "$#pedals", "@@wave", "*summer", "!band", "#band", "person@example.com",
    "$person@example.com", "discord.gg/ABC", "$discord.gg/ABC", "$discord.com/channels/1/2", "$https://example.com", "$1400000000000000251"]) {
    expect(switcherGameQuery(query)).toBeNull();
  }
  expect(switcherGameQuery("  $ Pixel_Foundry  ")).toBe("Pixel_Foundry");
  expect(switcherGameQuery("$Portal 2")).toBe("Portal 2");
});

test("game results rank exact profiles first, preserve other matches, and exclude blocked or unavailable records", () => {
  const mature = { id: "86", name: "Wave 18", content_classification: { developer_age_restricted: true } };
  const games = [{ id: "81", name: "Title" }, { id: "82", name: "Another" }, { id: "83", name: "Wave 2" }, { id: "84", name: "Wave" },
    { id: "85", name: "Hidden", game_flags: 1 }, mature, { id: "484425151631589378", name: "Excluded" }];
  const profiles = (input: string) => switcherResults(switcherIndex(), input, [], null, null, null, games);
  expect(profiles("$")).toEqual([]);
  expect(profiles("$Wave")).toMatchObject([{ label: "Searching Game Profiles", items: [
    { kind: "game", name: "Wave" }, { name: "Title" }, { name: "Wave 2" }, { name: "Another" },
  ] }]);
  emit("USER_UPDATE", { id: "1", nsfw_allowed: true });
  expect(profiles("$wave")[0].items.map((item) => item.id)).toContain(mature.id);
  expect(switcherGame(mature)).toEqual(mature);
  emit("USER_UPDATE", { id: "1", nsfw_allowed: false });
  expect(switcherGame(mature)).toBeUndefined();
  cacheGameRecords([{ ...games[0], game_flags: 1 }]);
  expect(switcherGame(games[0])).toBeUndefined();
  expect(profiles("$wave")[0].items.map((item) => item.id)).toEqual(["84", "83", "82"]);
});

test("mixed game matches stay behind people, stop at three, and do not cross account or prefix boundaries", () => {
  const games = Array.from({ length: 105 }, (_, index) => ({ id: String(1000 + index), name: `Frost ${index}` }));
  const conversations = find("frost").map(({ id }) => id);
  expect(conversations).toContain("2");
  cacheGameRecords(games);
  expect(find("frost").map(({ id }) => id)).toEqual([...conversations, "1000", "1001", "1002"]);
  expect(find("Frost 10").map(({ id }) => id)).toEqual(["1010", "1100", "1101"]);
  expect(find("@frost").map(({ id }) => id)).toEqual(["2"]);
  expect(find("#Frost")).toEqual([]);
  expect(switcherResults(switcherIndex(), "$Frost", [], null, null, null, games)[0].items).toHaveLength(100);
  emit("LOGOUT", null);
  ready();
  expect(find("frost").map(({ id }) => id)).toEqual(conversations);
});

test("mixed queries cap each source without truncating single-source matches or cross-server searches", () => {
  emit("GUILD_CREATE", { id: "20", name: "Second", owner_id: "1",
    roles: [{ id: "20", permissions: String(Permissions.VIEW_CHANNEL) }],
    channels: Array.from({ length: 8 }, (_, i) => ({ id: String(100 + i), type: 0, name: `shopfront-${i}` })) });
  expect(find("shop").filter((row) => row.kind === "text")).toHaveLength(5);
  expect(find("shopfront")).toHaveLength(8);
  expect(find("#shop", "10")).toHaveLength(8);
  expect(find("#", "10").some((row) => row.channel?.guild_id === "20")).toBe(false);
  expect(find("*summer", "10")).toEqual([]);
});

test("stale server history, unavailable servers and hidden parent threads never become destinations", () => {
  select("10", "11");
  expect(find("*summer")).toMatchObject([{ destination: "16" }]);
  expect(find("hidden")).toEqual([]);
  emit("GUILD_DELETE", { id: "10", unavailable: true });
  expect(find("*")).toEqual([]);
  expect(find("#")).toEqual([]);
});

function visit(channelId: string, guildId: string | null = "10", threadId: string | null = null) {
  recordSwitcherVisit({ name: "channel", guildId, channelId, messageId: null, threadId });
}

function suggested(selected: string | null = null, parent: string | null = null) {
  return switcherResults(switcherIndex(), "", useSwitcherHistory.getState().channels, selected, "10", parent)
    .map(({ label, items }) => [label, items.map((row) => row.channel?.id)]);
}

test("the tab picker excludes open channels and fills only a missing section from history", () => {
  const index = switcherIndex({ picker: true });
  const groups = (frequent: string[], recent: (string | undefined)[]) =>
    newTabSuggestions(index, frequent, recent.map((channelId) => ({ location: { channelId } })),
      [{ channelId: "16" }, {}], ["52", "51", "17", "14", "15"], "31", "12")
      .map(({ label, items }) => [label, items.map((item) => item.channel?.id)]);
  expect(groups(["16", "31", "12", "51", "51"], [undefined, "51", "17"])).toEqual([
    ["Frequently Opened", ["51"]], ["Recently Closed", ["17"]],
  ]);
  expect(groups(["11", "54", "55", "34", "52"], ["52", "16"])).toEqual([
    ["Frequently Opened", ["52"]], ["Previous Channels", ["51", "17", "14"]],
  ]);
  expect(groups([], ["52", "53", "15", "14"])).toEqual([
    ["Recently Closed", ["52", "53", "15"]], ["Previous Channels", ["51", "17", "14"]],
  ]);
  expect(groups(["17", "14", "15", "52"], ["52"])).toEqual([
    ["Frequently Opened", ["17", "14", "15"]], ["Recently Closed", ["52"]],
  ]);
});

test("tab searches keep channel and server results but exclude modal commands and hidden identities", () => {
  const index = switcherIndex({ picker: true, hidePeople: true });
  const search = (query: string) => switcherResults(index, query, [], null, null).flatMap(({ items }) => items.map((item) => item.id));
  expect(search("#band")).toEqual(["12", "14"]);
  expect(search("*summer")).toEqual(["10"]);
  expect(search("Orbs")).toEqual(["orbsQuests"]);
  expect(search("Settings")).toEqual([]);
  expect(search("@Frost")).toEqual([]);
  expect(search("Quartet")).toEqual([]);
  expect(search("https://discord.com/channels/@me/51")).toEqual(["locked"]);
});

test("eight distinct visits survive READY, but a sidebar thread and its parent are not previous channels", () => {
  for (const id of ["51", "52", "53"]) visit(id, null);
  for (const id of ["12", "14", "15", "16", "17", "15"]) visit(id);
  visit("12", "10", "31");
  ready();
  expect(useSwitcherHistory.getState().channels).toEqual(["31", "12", "15", "17", "16", "14", "53", "52"]);
  expect(suggested("31", "12")).toEqual([["Previous Channels", ["15", "17", "16", "14", "53", "52"]]]);
  expect(suggested("17")).toEqual([["Previous Channels", ["31", "12", "15", "16", "14", "53", "52"]]]);
  emit("CHANNEL_UPDATE", { id: "12", permission_overwrites: hidden });
  emit("CHANNEL_UPDATE", { id: "53", flags: 1 << 26 });
  expect(suggested("17")).toEqual([["Previous Channels", ["15", "16", "14", "52"]]]);
});

test("visits to blocked or unlisted DMs, message requests and denied channels never enter history", () => {
  visit("11");
  visit("12", "20");
  visit("54", null);
  visit("55", null);
  emit("CHANNEL_UPDATE", { id: "53", flags: 1 << 26 });
  visit("53", null);
  visit("51", null);
  select("10", "16");
  ready();
  expect(suggested()[0]).toEqual(["Previous Channels", ["51"]]);
});

test("hidden visits stay out of history and changing accounts or logging out erases earlier visits", () => {
  visit("51", null);
  setStreamerMode({ enabled: true, hidePersonalInformation: true });
  visit("12");
  setStreamerMode({ enabled: false });
  ready();
  expect(suggested()[0]).toEqual(["Previous Channels", ["51"]]);
  emit("READY", { user: person("9", "other"), users: [friend], private_channels: [{ id: "51", type: 1, recipient_ids: ["2"] }], guilds: [] });
  expect(useSwitcherHistory.getState().channels).toEqual([]);
  ready();
  expect(suggested().map(([label]) => label)).toEqual(["Mentions", "Unread Channels"]);
  visit("12");
  emit("LOGOUT", null);
  ready();
  expect(useSwitcherHistory.getState().channels).toEqual([]);
});

test("draft edits move to the front, and only the first three visits take priority over other sections", () => {
  for (const id of ["16", "17", "14", "15", "12"]) visit(id);
  setDraft("12", "under discussion");
  setDraft("16", "first");
  setDraft("52", "second");
  expect(suggested()).toEqual([["Previous Channels", ["12", "15", "14"]], ["Drafts", ["52", "16"]], ["Mentions", ["17"]]]);
  setDraft("16", "revised");
  expect(suggested()[1]).toEqual(["Drafts", ["16", "52"]]);
  setDraft("52", "");
  expect(suggested()[1]).toEqual(["Drafts", ["16"]]);
});

test("previous, drafts, mentions and unreads skip current and hidden rows and never duplicate a channel", () => {
  setDraft("16", "pending");
  setDraft("11", "hidden");
  const groups = switcherResults(switcherIndex(), "", ["14", "11", "54", "55", "32", "52", "31"], "14", "10");
  expect(groups.map(({ label, items }) => [label, items.map((item) => item.id)])).toEqual([
    ["Previous Channels", ["52", "31"]], ["Drafts", ["16"]], ["Mentions", ["17"]], ["Unread Channels", ["12"]],
  ]);
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: "10", muted: true, channel_overrides: [] });
  expect(switcherResults(switcherIndex(), "", ["17"], "14", "10").flatMap((group) => group.items.map((item) => item.id)))
    .toEqual(["17", "16"]);
});
