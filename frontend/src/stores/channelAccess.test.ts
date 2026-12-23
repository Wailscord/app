import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { DiscordService } from "@/platform/native";
import { resendSubscriptions, resetSubscriptions, subscribeChannel } from "./actions/members";
import { emit, getChannel } from "./index";
import { getChannelTree } from "./channel";
import { restrictedSpace, agreeToRestrictedContent, canDownloadMedia, canEditChannel, canReadHistory, channelBarrier, hasSpoilerAgreement, listedThread, setSpoilerAgreement, spoilerSource } from "./channelAccess";

vi.mock("@/platform/native", () => ({
  AppService: {}, DiscordService: { gatewaySend: vi.fn(async () => undefined) }, proxied: (url: string) => url,
}));

function signIn(id: string, allowed: boolean | null) {
  emit("READY", {
    user: { id, nsfw_allowed: allowed },
    guilds: [{ id: "100", name: "Lounge", owner_id: "2", roles: [{ id: "100", permissions: "66560" }], channels: [
      { id: "101", type: ChannelType.GUILD_TEXT },
      { id: "102", type: ChannelType.GUILD_FORUM, nsfw: true },
      { id: "103", type: ChannelType.GUILD_CATEGORY },
    ], threads: [{ id: "104", type: ChannelType.PUBLIC_THREAD, parent_id: "102" }] }],
    private_channels: [{ id: "300", type: ChannelType.DM, recipient_ids: ["5"] }],
  });
}

const gate = (id: string, guild: string | null = "100") => channelBarrier(getChannel(id), guild);

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key) });
  signIn("1", true);
});

afterEach(() => {
  resetSubscriptions();
  vi.useRealTimers();
  vi.clearAllMocks();
  emit("LOGOUT", null);
  vi.unstubAllGlobals();
});

test("Server Hub channels remain addressable to activities without appearing as sidebar conversations", () => {
  signIn("1", true);
  emit("CHANNEL_CREATE", { id: "105", type: ChannelType.GUILD_SPACE, guild_id: "100", parent_id: "103" });
  emit("CHANNEL_CREATE", { id: "106", type: ChannelType.GUILD_SPACE, guild_id: "100" });
  const visible = getChannelTree("100").flatMap((group) => group.channels.map((channel) => channel.id));
  expect(visible).toContain("101");
  expect(visible).not.toContain("105");
  expect(visible).not.toContain("106");
  expect(getChannel("105")).toMatchObject({ guild_id: "100", type: ChannelType.GUILD_SPACE });
  expect(getChannel("106")).toMatchObject({ guild_id: "100", type: ChannelType.GUILD_SPACE });
});

test("spoiler agreement survives reconnect, stays per account and can be re-hidden", () => {
  emit("CHANNEL_UPDATE", { id: "101", flags: 2097152 });
  expect(gate("101")).toBe("spoiler");
  setSpoilerAgreement("101", true);
  expect(gate("101")).toBeUndefined();
  signIn("2", false);
  emit("CHANNEL_UPDATE", { id: "101", flags: 2097152 });
  expect(gate("101")).toBe("spoiler");
  setSpoilerAgreement("101", true);
  expect(gate("101")).toBeUndefined();
  signIn("1", true);
  emit("CHANNEL_UPDATE", { id: "101", flags: 2097152 });
  expect(gate("101")).toBeUndefined();
  setSpoilerAgreement("101", false);
  expect(gate("101")).toBe("spoiler");
  signIn("1", true);
  emit("CHANNEL_UPDATE", { id: "101", flags: 2097152 });
  expect(gate("101")).toBe("spoiler");
  emit("LOGOUT", null);
  expect(hasSpoilerAgreement({ id: "101", type: ChannelType.GUILD_TEXT, flags: 2097152 })).toBe(false);
});

test("threads inherit their parent's spoiler decision unless separately marked", () => {
  emit("CHANNEL_UPDATE", { id: "102", nsfw: false, flags: 2097152 });
  expect(gate("104")).toBe("spoiler");
  expect(canReadHistory(getChannel("104"))).toBe(false);
  expect(listedThread("104", "102")?.id).toBe("104");
  const thread = getChannel("104");
  expect(thread && spoilerSource(thread)?.id).toBe("102");
  setSpoilerAgreement("102", true);
  expect(gate("104")).toBeUndefined();
  emit("THREAD_UPDATE", { id: "104", flags: 2097152 });
  expect(gate("104")).toBe("spoiler");
  setSpoilerAgreement("104", true);
  setSpoilerAgreement("102", false);
  expect(gate("104")).toBeUndefined();
  expect(gate("102")).toBe("spoiler");
  setSpoilerAgreement("104", false);
  expect(gate("104")).toBe("spoiler");
});

test("age and permission gates cannot be cleared with spoiler consent", () => {
  emit("CHANNEL_UPDATE", { id: "102", flags: 2097152 });
  setSpoilerAgreement("102", true);
  expect(gate("102")).toBe("channel");
  agreeToRestrictedContent("100");
  expect(gate("102")).toBe("spoiler");
  setSpoilerAgreement("102", true);
  expect(gate("104")).toBeUndefined();
  emit("CHANNEL_UPDATE", { id: "102", permission_overwrites: [{ id: "100", type: 0, deny: "1024", allow: "0" }] });
  expect(gate("104")).toBe("denied");
  expect(listedThread("104", "102")).toBeUndefined();
  emit("CHANNEL_UPDATE", { id: "102", permission_overwrites: [] });
  expect(gate("104")).toBeUndefined();
  emit("USER_UPDATE", { id: "1", nsfw_allowed: false });
  expect(gate("104")).toBe("channel");
  emit("CHANNEL_UPDATE", { id: "101", flags: 2097152 });
  emit("GUILD_UPDATE", { id: "100", geo_restricted: true });
  setSpoilerAgreement("101", true);
  emit("GUILD_UPDATE", { id: "100", geo_restricted: false });
  expect(gate("101")).toBe("spoiler");
});

test("thread editing follows ownership and the live parent moderator permission", () => {
  emit("THREAD_UPDATE", { id: "104", owner_id: "1" });
  expect(canEditChannel(getChannel("104"))).toBe(true);
  emit("THREAD_UPDATE", { id: "104", thread_metadata: { locked: true } });
  expect(canEditChannel(getChannel("104"))).toBe(false);
  emit("GUILD_ROLE_UPDATE", { guild_id: "100", role: { id: "100", permissions: "17179935744" } });
  emit("THREAD_UPDATE", { id: "104", type: ChannelType.MEDIA_THREAD });
  expect(canEditChannel(getChannel("104"))).toBe(true);
  emit("CHANNEL_UPDATE", { id: "102", permission_overwrites: [{ id: "100", type: 0, deny: "1024", allow: "0" }] });
  expect(canEditChannel(getChannel("104"))).toBe(false);
  emit("CHANNEL_UPDATE", { id: "102", permission_overwrites: [] });
  emit("GUILD_DELETE", { id: "100", unavailable: true });
  expect(canEditChannel(getChannel("104"))).toBe(false);
  expect(canEditChannel(undefined)).toBe(false);
});

test("queued and resumed member lists omit gated channels and revoked access", () => {
  vi.useFakeTimers();
  subscribeChannel("100", "101");
  subscribeChannel("100", "104");
  vi.runOnlyPendingTimers();
  const sent = vi.mocked(DiscordService.gatewaySend);
  expect(sent.mock.calls[0][1]).toEqual({
    subscriptions: { "100": { typing: true, activities: true, threads: true, channels: { "101": [[0, 99]] } } },
  });
  agreeToRestrictedContent("100");
  subscribeChannel("100", "104");
  emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: "1024" }] });
  vi.runOnlyPendingTimers();
  expect(sent.mock.calls[1][1]).toEqual({ subscriptions: { "100": { thread_member_lists: ["104"] } } });
  emit("USER_UPDATE", { id: "1", nsfw_allowed: false });
  resendSubscriptions();
  expect(sent.mock.calls[2][1]).toEqual({
    subscriptions: { "100": { typing: true, activities: true, threads: true, channels: {}, thread_member_lists: [] } },
  });
  emit("GUILD_DELETE", { id: "100", unavailable: true });
  resendSubscriptions();
  expect(sent).toHaveBeenCalledTimes(3);
});

test("a server acknowledgement survives reconnect but never another account or loss of eligibility", () => {
  expect(gate("101")).toBeUndefined();
  expect(gate("102")).toBe("channel");
  expect(gate("104")).toBe("channel");
  agreeToRestrictedContent("100");
  expect(gate("104")).toBeUndefined();
  signIn("3", true);
  expect(gate("104")).toBe("channel");
  signIn("1", true);
  expect(gate("104")).toBeUndefined();
  emit("USER_UPDATE", { id: "1", nsfw_allowed: false });
  expect(gate("104")).toBe("channel");
  signIn("4", null);
  agreeToRestrictedContent("100");
  emit("USER_UPDATE", { id: "4", nsfw_allowed: true });
  expect(gate("102")).toBe("channel");
});

test("server restrictions apply on normal channels and cannot override permission loss", () => {
  emit("GUILD_UPDATE", { id: "100", owner_configured_content_level: 3 });
  expect(gate("101")).toBe("guild");
  agreeToRestrictedContent("100");
  expect(gate("101")).toBeUndefined();
  const before = getChannel("101");
  emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: "1024" }] });
  expect(channelBarrier(before, "100")).toBe("denied");
  emit("GUILD_DELETE", { id: "100", unavailable: true });
  expect(gate("102")).toBe("denied");
});

test("media actions follow the post, its parent and history permission changes", () => {
  expect(canDownloadMedia("104")).toBe(false);
  agreeToRestrictedContent("100");
  expect(canDownloadMedia("104")).toBe(true);
  emit("CHANNEL_UPDATE", { id: "102", flags: 32768 });
  expect(canDownloadMedia("104")).toBe(false);
  expect(canDownloadMedia("101")).toBe(true);
  emit("CHANNEL_UPDATE", { id: "102", flags: 0 });
  emit("CHANNEL_UPDATE", { id: "104", flags: 32768 });
  expect(canDownloadMedia("104")).toBe(false);
  emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: "65536" }] });
  expect(canDownloadMedia("101")).toBe(false);
  expect(canDownloadMedia("300")).toBe(true);
  emit("CHANNEL_DELETE", { id: "300" });
  expect(canDownloadMedia("300")).toBe(false);
});

test("stale role overwrites cannot grant downloads or restore a hidden thread", () => {
  agreeToRestrictedContent("100");
  emit("GUILD_ROLE_CREATE", { guild_id: "100", role: { id: "200", permissions: "0" } });
  emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user: { id: "1" }, roles: ["200"] });
  emit("CHANNEL_UPDATE", { id: "102", permission_overwrites: [
    { id: "100", type: 0, allow: "1024", deny: "65536" },
    { id: "200", type: 0, allow: "65536", deny: "0" },
  ] });
  expect(canDownloadMedia("104")).toBe(true);
  emit("GUILD_ROLE_DELETE", { guild_id: "100", role_id: "200" });
  expect(canDownloadMedia("104")).toBe(false);
  expect(gate("104")).toBeUndefined();
  emit("GUILD_UPDATE", { id: "100", roles: [] });
  expect(gate("104")).toBe("denied");
  expect(gate("101")).toBe("denied");
  expect(gate("300", null)).toBeUndefined();
});

test("thread sync replaces only active threads in scope and rejects someone else's membership", () => {
  const thread = { id: "105", guild_id: "100", parent_id: "101", type: ChannelType.PRIVATE_THREAD };
  emit("THREAD_CREATE", { ...thread, member: { user_id: "2" } });
  expect(gate("105")).toBe("denied");
  emit("THREAD_MEMBERS_UPDATE", { id: "105", added_members: [{ user_id: "1" }] });
  expect(gate("105")).toBeUndefined();
  emit("THREAD_CREATE", { ...thread, id: "106", thread_metadata: { archived: true } });
  emit("THREAD_LIST_SYNC", { guild_id: "100", threads: [], channel_ids: [] });
  expect(gate("105")).toBeUndefined();
  emit("THREAD_LIST_SYNC", { guild_id: "100", channel_ids: ["101"], threads: [thread], members: [{ id: "105", user_id: "2" }] });
  expect(gate("105")).toBe("denied");
  emit("THREAD_LIST_SYNC", { guild_id: "100", channel_ids: ["101"], threads: [] });
  expect(getChannel("105")).toBeUndefined();
  expect(getChannel("106")?.thread_metadata?.archived).toBe(true);
  expect(gate("104")).toBe("channel");
  emit("THREAD_LIST_SYNC", { guild_id: "100", threads: [] });
  expect(getChannel("104")).toBeUndefined();
});

test("a direct account denial applies before the member list arrives", () => {
  emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [{ id: "1", type: 1, allow: "0", deny: "1024" }] });
  expect(gate("101")).toBe("denied");
  emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user: { id: "1" }, roles: [] });
  expect(gate("101")).toBe("denied");
  emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [] });
  expect(gate("101")).toBeUndefined();
});

test("a forged route cannot treat a guild as a DM, open a category, or use a thread after parent deletion", () => {
  expect(gate("101", null)).toBe("denied");
  expect(gate("101", "200")).toBe("denied");
  expect(gate("300", "100")).toBe("denied");
  expect(gate("300", null)).toBeUndefined();
  expect(gate("103")).toBe("denied");
  const thread = getChannel("104");
  emit("CHANNEL_DELETE", { id: "102", guild_id: "100" });
  expect(channelBarrier(thread, "100")).toBe("denied");
});

test("restricts unflagged channels named after their content, and their threads", () => {
  signIn("1", true);
  const named = (type: number, name: string) => {
    emit("CHANNEL_UPDATE", { id: "101", guild_id: "100", type, name });
    const channel = getChannel("101");
    return channel && restrictedSpace(channel);
  };
  expect(named(ChannelType.GUILD_TEXT, "nsfw")).toBe("channel");
  expect(named(ChannelType.GUILD_VOICE, "nsfw-lounge")).toBe("channel");
  expect(named(ChannelType.GUILD_TEXT, "nsfwish")).toBeUndefined();
  expect(named(ChannelType.GUILD_TEXT, "not-nsfw")).toBeUndefined();
  expect(named(ChannelType.GUILD_FORUM, "nsfw")).toBeUndefined();
  named(ChannelType.GUILD_TEXT, "nsfw-art");
  emit("THREAD_CREATE", { id: "105", guild_id: "100", type: ChannelType.PUBLIC_THREAD, parent_id: "101", name: "sketches" });
  const thread = getChannel("105");
  expect(thread && restrictedSpace(thread)).toBe("channel");
});
