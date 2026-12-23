import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { MessageFlags, MessageType } from "@/views/chat/constants";
import { emit, getMessages } from "./index";
import { getOfficialFeed, getOfficialFeedMessage, loadOfficialFeed } from "./officialFeed";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, AppService: {}, proxied: (s: string) => s }));

const user = { id: "1", username: "self", discriminator: "0", avatar: null };
const author = { ...user, id: "2", username: "author" };
const hash = murmurhash3("2026-03_guild_official_messages");
const official = MessageFlags.IS_GUILD_OFFICIAL;
const path = "/guilds/100/messages/official";
const channel = { id: "101", type: ChannelType.GUILD_TEXT };
const guild = {
  id: "100", name: "Server", owner_id: "2", features: ["VERIFIED"], roles: [{ id: "100", permissions: "66560" }],
  channels: [channel, { ...channel, id: "102" }, { ...channel, id: "103", nsfw: true }],
  threads: [{ id: "104", type: ChannelType.PUBLIC_THREAD, parent_id: "101" },
    { id: "105", type: ChannelType.PRIVATE_THREAD, parent_id: "101" }],
  experiments: { assignments: [[hash, 1]] },
};

function ready() {
  emit("READY", { user, apex_experiments: { assignments: { 1: { "1": { assignments: [[hash, 0, 8]] } } } },
    guilds: [guild, { ...guild, id: "200", roles: [{ id: "200", permissions: "66560" }], channels: [{ ...channel, id: "201" }], threads: [] }],
    private_channels: [{ id: "301", type: ChannelType.DM, recipient_ids: [author.id] }] });
}

function post(id: string, channel_id = "101") {
  return { id, channel_id, author, type: MessageType.DEFAULT, content: `post ${id}`, flags: official,
    timestamp: new Date(Date.UTC(2026, 0, 1) + Number(id) * 1000).toISOString(),
    mentions: [], mention_roles: [], attachments: [], embeds: [] };
}

function page(messages: unknown[], has_more = false) {
  return { status: 200, body: { messages, has_more } };
}

const ids = () => getOfficialFeed("100")?.messages.map((m) => m.id);

beforeEach(ready);
afterEach(() => { emit("LOGOUT", null); request.mockReset(); });

test("remounts share a request and cache; each guild pages by server cursor rather than live or filtered rows", async () => {
  request.mockResolvedValueOnce(page([post("80"), { ...post("90"), timestamp: post("75").timestamp }, post("80"), post("70", "103")], true));
  const first = loadOfficialFeed("100");
  const duplicate = loadOfficialFeed("100");
  const more = loadOfficialFeed("100", "more");
  expect(request).toHaveBeenCalledExactlyOnceWith("GET", path, null, undefined);
  expect(getOfficialFeed("100")?.loading).toBe(true);
  await Promise.all([first, duplicate, more]);
  expect(ids()).toEqual(["80", "90"]);
  expect(getMessages("101")).toEqual([]);
  await loadOfficialFeed("100");
  expect(request).toHaveBeenCalledOnce();
  request.mockResolvedValueOnce(page([post("60", "201")]));
  await loadOfficialFeed("200");
  expect(getOfficialFeedMessage("200", "60")?.channel_id).toBe("201");
  emit("MESSAGE_CREATE", post("40"));
  emit("MESSAGE_UPDATE", { channel_id: "101", id: "80", content: "edited" });
  request.mockResolvedValueOnce(page([post("80"), post("50")], true));
  await loadOfficialFeed("100", "more");
  expect(request).toHaveBeenLastCalledWith("GET", path, { before: ["70"] }, undefined);
  expect(ids()).toEqual(["80", "90", "50", "40"]);
  expect(getOfficialFeedMessage("100", "80")?.content).toBe("edited");
  request.mockResolvedValueOnce(page([post("50"), post("80")], true));
  await loadOfficialFeed("100", "more");
  expect(request).toHaveBeenLastCalledWith("GET", path, { before: ["50"] }, undefined);
  expect(getOfficialFeed("100")?.hasMore).toBe(false);
  await loadOfficialFeed("100", "more");
  expect(request).toHaveBeenCalledTimes(4);
});

test("retry uses the failed cursor, retains rows and stops on an empty page even if has_more is true", async () => {
  request.mockResolvedValueOnce({ status: 500, body: {} }).mockResolvedValueOnce(page([post("90")], true))
    .mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(page([], true));
  await loadOfficialFeed("100");
  expect(getOfficialFeed("100")).toMatchObject({ error: true, loading: false, messages: [] });
  await loadOfficialFeed("100", "retry");
  await loadOfficialFeed("100", "more");
  expect(getOfficialFeed("100")).toMatchObject({ error: true, loading: false, hasMore: true });
  expect(ids()).toEqual(["90"]);
  await loadOfficialFeed("100", "retry");
  expect(request.mock.calls.map((call) => call[2])).toEqual([null, null, { before: ["90"] }, { before: ["90"] }]);
  expect(getOfficialFeed("100")).toMatchObject({ error: false, loading: false, hasMore: false });
  expect(ids()).toEqual(["90"]);
});

test("gateway edits, new posts, unmarks and deletes win over a stale response, even for unseen IDs", async () => {
  request.mockResolvedValueOnce(page(["99", "95", "94", "93", "92", "91", "90"].map((id) => post(id))));
  const loading = loadOfficialFeed("100");
  emit("MESSAGE_CREATE", { ...post("99"), content: "live" });
  emit("MESSAGE_UPDATE", { channel_id: "101", id: "95", content: "edited" });
  emit("MESSAGE_UPDATE", { channel_id: "101", id: "95", flags: official | MessageFlags.SUPPRESS_EMBEDS });
  emit("MESSAGE_UPDATE", { channel_id: "101", id: "94", flags: 0 });
  emit("MESSAGE_DELETE", { channel_id: "101", id: "93" });
  emit("MESSAGE_DELETE_BULK", { channel_id: "101", ids: ["92", "91"] });
  emit("MESSAGE_DELETE", { channel_id: "102", id: "90" });
  await loading;
  expect(ids()).toEqual(["99", "95", "90"]);
  expect(getOfficialFeedMessage("100", "99")?.content).toBe("live");
  expect(getOfficialFeedMessage("100", "95")).toMatchObject({ content: "edited", flags: official | MessageFlags.SUPPRESS_EMBEDS });
  emit("MESSAGE_UPDATE", { channel_id: "101", id: "99", flags: 0 });
  emit("MESSAGE_DELETE_BULK", { channel_id: "101", ids: ["95", "90"] });
  expect(ids()).toEqual([]);
  expect(getOfficialFeedMessage("100", "99")).toBeUndefined();
});

test("a partial mark uses real channel history; reactions are reconciled during and after a load", async () => {
  emit("LOAD_MESSAGES_SUCCESS", { channelId: "101", kind: "initial", limit: 50, messages: [{ ...post("80"), flags: 0 }] });
  request.mockResolvedValueOnce(page([post("90")]));
  const loading = loadOfficialFeed("100");
  emit("MESSAGE_UPDATE", { channel_id: "101", id: "80", flags: official });
  expect(getOfficialFeedMessage("100", "80")?.content).toBe("post 80");
  const event = { channel_id: "101", message_id: "90", user_id: user.id, emoji: { id: "500", name: "a" } };
  const other = { ...event, emoji: { id: "501", name: "b" } };
  emit("MESSAGE_REACTION_ADD", event);
  await loading;
  const reactions = () => getOfficialFeedMessage("100", "90")?.reactions;
  expect(reactions()).toMatchObject([{ me: true, count: 1 }]);
  emit("MESSAGE_REACTION_ADD", event);
  emit("MESSAGE_REACTION_ADD", { ...event, user_id: "3" });
  emit("MESSAGE_REACTION_REMOVE", event);
  expect(reactions()).toMatchObject([{ me: false, count: 1 }]);
  emit("MESSAGE_REACTION_ADD", other);
  emit("MESSAGE_REACTION_REMOVE_EMOJI", event);
  expect(reactions()).toMatchObject([{ emoji: other.emoji }]);
  emit("MESSAGE_REACTION_REMOVE_ALL", event);
  expect(reactions()).toEqual([]);
  expect(getMessages("101").map((m) => m.id)).toEqual(["80"]);
});

test("only readable official posts survive; permission changes, channel and thread deletes prune cached rows", async () => {
  request.mockResolvedValueOnce(page([post("99"), post("98", "102"), post("97", "104"), post("96", "103"), post("95", "105"),
    post("94", "201"), post("93", "301"), post("92", "404"), { ...post("91"), guild_id: "200" },
    { ...post("90"), flags: official | MessageFlags.EPHEMERAL }, { ...post("89"), flags: 0 },
    { ...post("88"), type: MessageType.USER_JOIN }, { ...post("87"), state: "SENDING" }]));
  await loadOfficialFeed("100");
  expect(ids()).toEqual(["99", "98", "97"]);
  emit("MESSAGE_CREATE", { ...post("85"), state: "SEND_FAILED" });
  emit("MESSAGE_UPDATE", { id: "98", channel_id: "101", flags: 0 });
  emit("THREAD_DELETE", { id: "104", guild_id: "100" });
  emit("CHANNEL_DELETE", { id: "102", guild_id: "100" });
  expect(ids()).toEqual(["99"]);
  emit("GUILD_ROLE_UPDATE", { guild_id: "100", role: { id: "100", permissions: "1024" } });
  expect(ids()).toEqual([]);
  expect(getOfficialFeedMessage("100", "99")).toBeUndefined();
  emit("GUILD_UPDATE", { id: "100", features: [] });
  expect(getOfficialFeed("100")).toBeUndefined();
  await loadOfficialFeed("100");
  expect(request).toHaveBeenCalledOnce();
});

test("in-flight pages cannot revive deleted channels or newly restricted history", async () => {
  request.mockResolvedValueOnce(page([post("99"), post("98", "102")]));
  const loading = loadOfficialFeed("100");
  emit("CHANNEL_DELETE", { id: "101" });
  emit("CHANNEL_CREATE", { ...channel, guild_id: "100" });
  emit("CHANNEL_UPDATE", { id: "102", permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: "65536" }] });
  await loading;
  expect(ids()).toEqual([]);
});

test.each(["READY", "LOGOUT", "GUILD_DELETE", "unavailable"])("%s invalidates an outstanding load, including its failure path", async (event) => {
  request.mockResolvedValueOnce(page([post("99")]));
  const loading = loadOfficialFeed("100");
  if (event === "READY") ready();
  else if (event === "LOGOUT") emit("LOGOUT", null);
  else emit("GUILD_DELETE", { id: "100", unavailable: event === "unavailable" });
  expect(getOfficialFeed("100")).toBeUndefined();
  if (event !== "READY") {
    void loadOfficialFeed("100");
    expect(request).toHaveBeenCalledOnce();
    if (event === "LOGOUT") ready();
    else emit("GUILD_CREATE", guild);
  }
  request.mockResolvedValueOnce(page([post("20")]));
  await Promise.all([loading, loadOfficialFeed("100")]);
  expect(ids()).toEqual(["20"]);
  expect(getOfficialFeed("100")).toMatchObject({ loading: false, error: false });
});
