import { setImmediate } from "node:timers/promises";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { destination } from "@/markdown/links";
import { emit, getChannel, getMessage, useChannelStore, useGuildStore, useUserStore } from "@/stores";
import { useLurkingStore } from "@/stores/lurking";
import { mediaPostAccess, mediaPostTarget, useMediaPostStore, watchMediaPost } from "@/stores/mediaPosts";
import { useMemberStore } from "@/stores/member";
import { useMessageStore } from "@/stores/message";
import { useRelationshipStore } from "@/stores/relationship";
import { select, useSelectedChannelStore } from "@/stores/selected";
import { useUserSettingsStore } from "@/stores/userSettings";
import { AttachmentFlags, MessageFlags } from "../constants";
import { MessageAccessories, type MessageAccessoriesProps } from "./MessageAccessories";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, AppService: {}, NativeEvents: {}, proxied: (s: string) => s }));
const states = [useUserStore, useGuildStore, useMemberStore, useChannelStore, useSelectedChannelStore, useUserSettingsStore,
  useRelationshipStore, useLurkingStore, useMessageStore, useMediaPostStore];
const url = "https://discord.com/channels/10/11/threads/12/13";
const target = { kind: "channel", guildId: "10", channelId: "11", threadId: "12", messageId: "13" } as const;
const author = { id: "2", username: "nova", global_name: "Nova", discriminator: "0", avatar: null };
const image = "https://media.discordapp.net/attachments/11/13/post.png";
const projection = { guild_id: "10", parent_channel_id: "11", channel_id: "12", message_id: "13", author_id: "2",
  guild_name: "Lounge", title: "The finished mural", description: "Painted last week", has_media_attachment: true,
  thumbnail: { proxy_url: image, url: "https://third-party.invalid/tracker" } };
const everyone = { id: "10", permissions: "66560" };
const subscriber = { id: "20", permissions: "0", tags: { subscription_listing_id: "21", available_for_purchase: null } };
const parent = { id: "11", guild_id: "10", type: 16, name: "artwork", permission_overwrites: [
  { id: "10", type: 0, allow: "0", deny: "1024" }, { id: "20", type: 0, allow: "1024", deny: "0" }] };
const post = { id: "12", type: 19, guild_id: "10", parent_id: "11" };
function ready(mode: "member" | "public" | "locked" | "external" = "member", flags = 0, warning = 0) {
  const user = { ...author, id: "1" };
  const guild = { id: "10", owner_id: "3", name: "Lounge", features: ["ROLE_SUBSCRIPTIONS_ENABLED", "CREATOR_MONETIZABLE"],
    roles: [everyone, subscriber], members: [{ user, roles: mode === "member" ? ["20"] : [] }],
    channels: [mode === "public" ? { ...parent, permission_overwrites: [] } : parent], threads: [post] };
  const message = { id: "90", type: 0, channel_id: "40", content: url, author, timestamp: "2026-03-04T20:00:00Z", edited_timestamp: null,
    mentions: [], attachments: [], flags, embeds: [{ type: "post_preview", url, flags: warning, title: "Forged title", thumbnail: { url: "https://forged.invalid/" } }] };
  emit("READY", { user, users: [author], session_id: "session", auth_session_id_hash: "account", guilds: mode === "external" ? [] : [guild],
    private_channels: [{ id: "40", type: 1, recipient_ids: ["2"] }], cached_messages: { "40": [message] } });
  select(null, "40");
}
function render(props: Partial<MessageAccessoriesProps> = {}) {
  const channel = getChannel("40"), message = getMessage("40", "90");
  assert(channel && message);
  for (const store of states) Object.assign(store.getInitialState(), store.getState());
  return renderToStaticMarkup(<MessageAccessories channel={channel} message={message} spoilerEmbeds={false} onStickerMenu={vi.fn()} {...props} />);
}
async function load(media: unknown = projection) {
  request.mockResolvedValueOnce({ status: 200, body: { media } });
  watchMediaPost(target, false, () => true);
  await setImmediate();
  return render();
}
let now = Date.UTC(2026, 9, 25);
beforeEach(() => { vi.useFakeTimers({ now, toFake: ["Date"] }); });
afterEach(() => {
  emit("LOGOUT", null);
  request.mockReset();
  now += 2100;
  vi.useRealTimers();
  for (const store of states) Object.assign(store.getInitialState(), store.getState());
});

test("post links preserve all four IDs, but ambiguous paths and foreign hosts cannot request a preview", () => {
  expect(destination(url)).toEqual(target);
  expect(mediaPostTarget(url.replace("discord.com", "canary.discord.com") + "?ref=share")).toEqual(target);
  for (const bad of ["http:" + url.slice(6), url.replace("discord.com", "discord.com@other.org"), url.replace("discord.com", "user@discord.com"),
    url.replace("discord.com", "discord.com:8443"), url.replace("10", "@me"), url.replace("11", "13/../11"), url.replace("12", "11"),
    url.replace("13", "18446744073709551616"), url.slice(0, -3), url + "/14"]) expect(mediaPostTarget(bad), bad).toBeUndefined();
});

test("ordinary public channels, unknown crossposts, unselected messages and age barriers do not initiate reads", async () => {
  ready("public");
  expect(mediaPostAccess(target, false)).toBeUndefined();
  watchMediaPost(target, false, () => true);
  ready("external");
  expect(mediaPostAccess(target, true)).toBeUndefined();
  expect(mediaPostAccess(target, false)).toBe("preview");
  watchMediaPost(target, true, () => true);
  ready();
  watchMediaPost(target, false, () => false);
  emit("CHANNEL_UPDATE", { ...parent, nsfw: true });
  watchMediaPost(target, false, () => true);
  expect(mediaPostAccess(target, false)).toBeUndefined();
  await setImmediate();
  expect(request).not.toHaveBeenCalled();
});

test("only a verified preview supplies markup; coalesces shared posts and hides cached media on loss of access", async () => {
  ready();
  expect(render()).not.toContain("Forged title");
  watchMediaPost(target, false, () => true);
  const html = await load();
  expect(request).toHaveBeenCalledExactlyOnceWith("GET", "/channels/12/media-post-preview", null, undefined);
  for (const text of ["The finished mural", "Painted last week", "artwork", "Nova", "View", image]) expect(html).toContain(text);
  expect(html).not.toContain("third-party.invalid");
  expect(html).not.toContain("forged.invalid");
  expect(render({ preview: true })).not.toContain("The finished mural");
  expect(render({ spoilerEmbeds: true })).not.toContain("The finished mural");
  select(null, "41");
  expect(render()).not.toContain("The finished mural");
  select(null, "40");
  emit("GUILD_MEMBER_UPDATE", { guild_id: "10", user: { id: "1" }, roles: [] });
  expect(render()).not.toContain(image);
  const locked = await load();
  expect(locked).toContain("SUBSCRIBE TO VIEW");
  expect(locked).not.toContain(image);
});

test.each(["locked", "external"] as const)("%s projections never contain protected thumbnails", async (mode) => {
  ready(mode);
  const html = await load();
  expect(html).toContain("Subscribe");
  expect(html).toContain(mode === "locked" ? "artwork" : "Lounge");
  expect(html).not.toContain(image);
  expect(html).not.toContain("third-party.invalid");
});

test("hidden, blocked and sensitive previews never include untrusted media", async () => {
  ready("member", MessageFlags.SUPPRESS_EMBEDS);
  expect(await load()).not.toContain("The finished mural");
  ready("member", 0, AttachmentFlags.CONTAINS_EXPLICIT_MEDIA);
  expect(await load()).not.toContain("The finished mural");
  ready();
  expect(await load({ ...projection, thumbnail: { url: "https://third-party.invalid/image.jpg" } })).not.toContain("third-party.invalid");
  ready();
  const html = await load({ ...projection, thumbnail: { url: image, flags: AttachmentFlags.IS_SPOILER } });
  expect(html).toContain("spoilerWarning");
  expect(html).not.toContain(image);
  emit("RELATIONSHIP_ADD", { id: "2", type: 2, user: author });
  expect(render()).not.toContain("The finished mural");
});

test("mismatched and stale responses cannot populate a new card", async () => {
  for (const field of ["guild_id", "parent_channel_id", "channel_id", "message_id"]) {
    ready();
    expect(await load({ ...projection, [field]: "100" })).not.toContain("The finished mural");
  }
  for (const invalidate of [() => ready(), () => emit("THREAD_UPDATE", { ...post, parent_id: "99" }), () => emit("AUTH_SESSION_CHANGE", {})]) {
    ready();
    let release!: () => void;
    request.mockImplementationOnce(async () => { await new Promise<void>((done) => { release = done; }); return { status: 200, body: { media: projection } }; });
    watchMediaPost(target, false, () => true);
    await setImmediate();
    invalidate();
    release();
    await setImmediate();
    expect(render()).not.toContain("The finished mural");
  }
});
