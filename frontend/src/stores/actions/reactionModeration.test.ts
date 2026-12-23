import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Message } from "@/discord/types";
import { request } from "@/platform/mock";
import { on } from "@/platform/mock/emitter";
import { G } from "@/platform/mock/fixtures/guilds";
import { reaction, Writer } from "@/platform/mock/fixtures/kit";
import { ME, U } from "@/platform/mock/fixtures/users";
import * as state from "@/platform/mock/state";
import type { GatewayDispatch } from "@/platform/types";
import { Permissions } from "@/utils/permissions";
import { dispatch, emit } from "../dispatcher";
import { getMessage } from "../message";
import type { ClientReaction } from "../messageList";
import { useRolePreviewStore } from "../rolePreview";
import { canRemoveAllReactions, removeAllReactions, removeReactionUser } from "./reactionModeration";
import { fetchReactionUsers, setReaction } from "./reactions";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const guild = G.lounge;
const channelId = guild.ch.general;
const smile = { id: null, name: "\u{1f604}" };
const custom = { id: "902", name: "party" };
const mod = { id: ME.id, type: 1 as const, allow: String(Permissions.MANAGE_MESSAGES), deny: "0" };

function current(message: Message) {
  const row = getMessage(message.channel_id, message.id);
  assert.isDefined(row);
  return row;
}

function load(reactions: ClientReaction[], moderator = true) {
  const s = state.mockState();
  const channel = s.channels.get(channelId);
  assert.isDefined(channel);
  const general = { ...channel, permission_overwrites: moderator ? [mod] : [] };
  s.channels.set(channelId, general);
  emit("READY", { user: ME, guilds: [{ ...guild.properties, roles: guild.roles, members: guild.members,
    channels: guild.channels.map((c) => c.id === channelId ? general : c) }] });
  const writer = new Writer(channelId, guild);
  const message = writer.say(1, "me", "React here", { reactions });
  s.messages.set(channelId, writer.out);
  emit("LOAD_MESSAGES_SUCCESS", { channelId, messages: [structuredClone(message)], kind: "initial", limit: 50 });
  return current(message);
}

beforeEach(() => {
  vi.spyOn(state, "mockState").mockReturnValue(state.createState());
  service.request.mockReset().mockImplementation(request);
  return on("discord:dispatch", (event) => dispatch(event as GatewayDispatch));
});

afterEach(() => {
  emit("LOGOUT", {});
  vi.restoreAllMocks();
});

test.each([false, true])("removing another user targets only that user and type (burst: %s), even on repeated DELETE", async (burst) => {
  const message = load([reaction(smile.name, 4, { me: true, burst: 3 }), reaction(custom, 1)]);
  const users = async (type: boolean) => (await fetchReactionUsers(current(message), smile, type, 100)).map((user) => user.id);
  const before = await users(burst);
  const other = await users(!burst);
  expect(before).toContain(U.nova.id);
  await removeReactionUser(message, smile, burst, U.nova.id);
  expect(service.request).toHaveBeenLastCalledWith("DELETE",
    `/channels/${channelId}/messages/${message.id}/reactions/${encodeURIComponent(smile.name)}/${burst ? 1 : 0}/${U.nova.id}`,
    { location: ["Message"], burst: [String(burst)] }, undefined);
  await removeReactionUser(current(message), smile, burst, U.nova.id);
  expect(await users(burst)).toEqual(before.filter((id) => id !== U.nova.id));
  expect(await users(!burst)).toEqual(other);
  expect(current(message).reactions).toMatchObject([
    { count_details: burst ? { normal: 4, burst: 2 } : { normal: 3, burst: 3 }, me: true, me_burst: false },
    { emoji: custom, count: 1 },
  ]);
});

test("an author without Manage Messages can remove their own super reaction but not another user or a group", async () => {
  const message = load([reaction(custom, 2, { burst: 2 })], false);
  const path = `/channels/${channelId}/messages/${message.id}/reactions`;
  expect(canRemoveAllReactions(message)).toBe(false);
  await expect(removeReactionUser(message, custom, false, U.nova.id)).rejects.toThrow();
  await expect(removeAllReactions(message, custom)).rejects.toThrow();
  await expect(removeAllReactions(message)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  for (const suffix of ["", "/party:902", `/party:902/1/${U.nova.id}`]) {
    expect(request("DELETE", path + suffix, null, null).status).toBe(403);
  }
  await setReaction(message, custom, true, true);
  expect(current(message).reactions).toMatchObject([{ count_details: { normal: 2, burst: 3 }, me_burst: true }]);
  expect((await fetchReactionUsers(current(message), custom, true, 100)).map((u) => u.id)).toContain(ME.id);
  await removeReactionUser(current(message), custom, true, ME.id);
  expect(service.request).toHaveBeenLastCalledWith("DELETE", `${path}/party:902/1/@me`, { location: ["Message"], burst: ["true"] }, undefined);
  expect(current(message).reactions).toMatchObject([{ count_details: { normal: 2, burst: 2 }, me_burst: false }]);
  expect((await fetchReactionUsers(current(message), custom, true, 100)).map((u) => u.id)).not.toContain(ME.id);
});

test("one-emoji clear removes both types without clearing an identically named custom emoji or the rest of the message", async () => {
  const other = { ...custom, id: "903" };
  const message = load([reaction(custom, 2, { burst: 3 }), reaction(other, 1), reaction(smile.name, 1)]);
  const path = `/channels/${channelId}/messages/${message.id}/reactions`;
  await removeAllReactions(message, custom);
  expect(service.request).toHaveBeenLastCalledWith("DELETE", `${path}/party:902`, null, undefined);
  expect(current(message).reactions?.map((row) => row.emoji.id)).toEqual([other.id, null]);
  expect(request("GET", `${path}/party:902`, { type: ["1"] }, null).body).toEqual([]);
  await expect(removeAllReactions(current(message), custom)).rejects.toThrow();
  await removeAllReactions(current(message));
  expect(service.request).toHaveBeenLastCalledWith("DELETE", path, null, undefined);
  expect(current(message).reactions).toEqual([]);
  expect(canRemoveAllReactions(current(message))).toBe(false);
  expect(request("GET", `${path}/party:903`, null, null).body).toEqual([]);
});

test("the next page still starts after a removed cursor and excludes a user removed farther down", async () => {
  const message = load([reaction(smile.name, 103)]);
  const first = await fetchReactionUsers(message, smile, false, 100);
  expect(first).toHaveLength(100);
  const cursor = first[99].id;
  const last = await fetchReactionUsers(message, smile, false, 100, cursor);
  expect(last).toHaveLength(3);
  await removeReactionUser(message, smile, false, cursor);
  await removeReactionUser(current(message), smile, false, last[1].id);
  expect(await fetchReactionUsers(current(message), smile, false, 100, cursor)).toEqual([last[0], last[2]]);
});

test("invalid targets, stale history, role preview, and poll votes never issue a moderation request", async () => {
  const bad = { id: "902/0/@me", name: "party" };
  const message = load([reaction(custom, 2), reaction(bad, 1)]);
  await expect(removeAllReactions(message, bad)).rejects.toThrow();
  await expect(removeReactionUser(message, custom, false, "../@me")).rejects.toThrow();
  emit("LOAD_MESSAGES_SUCCESS", { channelId, messages: [structuredClone(message)], kind: "initial", limit: 50 });
  await expect(removeAllReactions(message)).rejects.toThrow();
  useRolePreviewStore.setState({ byGuild: new Map([[guild.id, { userId: ME.id, roleIds: [] }]]) });
  await expect(removeAllReactions(current(message))).rejects.toThrow();
  const votes = load([{ ...reaction(custom, 1), me_vote: false, count_details: { normal: 0, burst: 0, vote: 1 } }]);
  expect(canRemoveAllReactions(votes)).toBe(false);
  await expect(removeAllReactions(votes, custom)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test.each(["permission", "session", "removed group"])("a change to %s while reopening a forum preview cancels the DELETE", async (change) => {
  load([]);
  const id = "777";
  emit("CHANNEL_UPDATE", { id: guild.ch.help, permission_overwrites: [mod] });
  emit("THREAD_CREATE", { id, parent_id: guild.ch.help, guild_id: guild.id, type: ChannelType.PUBLIC_THREAD, thread_metadata: { archived: true } });
  const first = new Writer(id, guild).say(1, "ada", "First post", { id, reactions: [reaction(custom, 2)] });
  emit("LOAD_FORUM_POSTS", { threads: { [id]: { first_message: first } } });
  service.request.mockImplementationOnce(async () => {
    if (change === "permission") emit("CHANNEL_UPDATE", { id: guild.ch.help, permission_overwrites: [] });
    if (change === "session") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
    if (change === "removed group") emit("MESSAGE_REACTION_REMOVE_EMOJI", { channel_id: id, message_id: id, emoji: custom });
    return { status: 200, body: { id, thread_metadata: { archived: false } } };
  });
  await expect(removeReactionUser(first, custom, false, U.nova.id)).rejects.toThrow();
  expect(service.request.mock.calls).toEqual([["PATCH", `/channels/${id}`, null, { archived: false }]]);
});
