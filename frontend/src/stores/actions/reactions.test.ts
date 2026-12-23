import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import type { Message, User } from "@/discord/types";
import { request } from "@/platform/mock";
import { on } from "@/platform/mock/emitter";
import { G } from "@/platform/mock/fixtures/guilds";
import { reaction, Writer } from "@/platform/mock/fixtures/kit";
import { ME, U } from "@/platform/mock/fixtures/users";
import * as state from "@/platform/mock/state";
import type { GatewayDispatch } from "@/platform/types";
import { Permissions } from "@/utils/permissions";
import { RecentMentions } from "@/views/inbox/mentions";
import { dispatch, emit } from "../dispatcher";
import { getMessage, onReactionChange } from "../message";
import { useRolePreviewStore } from "../rolePreview";
import { getUser } from "../user";
import { fetchReactionUsers, reactionAccess, ReactionConflict, setReaction } from "./reactions";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const guild = G.lounge;
const channelId = guild.ch.general;
const emoji = { id: null, name: "\u{1f44d}" };

function ready(user: User = ME) {
  emit("READY", { user, guilds: [{ ...guild.properties, roles: guild.roles, channels: guild.channels, members: guild.members }] });
}

function loadHistory(message: Message) {
  emit("LOAD_MESSAGES_SUCCESS", { channelId, messages: [structuredClone(message)], kind: "initial", limit: 50 });
}

function load(initial = reaction(emoji.name, 1)) {
  const writer = new Writer(channelId, guild);
  const message = writer.say(5, "ada", `<@${ME.id}>`, { reactions: [initial] });
  state.mockState().messages.set(channelId, writer.out);
  loadHistory(message);
  const loaded = getMessage(channelId, message.id);
  assert.isDefined(loaded);
  return loaded;
}

function deny(permission: bigint) {
  emit("CHANNEL_UPDATE", { id: channelId, permission_overwrites: [{ id: ME.id, type: 1, allow: "0", deny: String(permission) }] });
}

beforeEach(() => {
  vi.spyOn(state, "mockState").mockReturnValue(state.createState());
  service.request.mockReset().mockImplementation(request);
  ready();
});

afterEach(() => {
  emit("LOGOUT", {});
  vi.restoreAllMocks();
});

test("adding and removing a reaction from mentions counts each self echo only once in both views", async ({ onTestFinished }) => {
  const message = load(reaction(emoji.name, 1, { burst: 1 }));
  const feed = new RecentMentions({ everyone: true, roles: true });
  feed.append([structuredClone(message)]);
  let preview = feed.messages.get(message.id);
  onTestFinished(feed.subscribe(() => { preview = feed.messages.get(message.id); }));
  const echoes: GatewayDispatch[] = [];
  onTestFinished(on("discord:dispatch", (event) => echoes.push(event as GatewayDispatch)));
  function mention() {
    assert.isDefined(preview);
    return preview;
  }
  function deliverEcho() {
    const event = echoes.shift();
    assert.isDefined(event);
    dispatch(event);
  }
  function expectBoth(normal: number, me: boolean) {
    for (const row of [mention(), getMessage(channelId, message.id)]) {
      expect(row?.reactions).toMatchObject([{ count: normal, me, me_burst: false, count_details: { normal, burst: 1 } }]);
    }
  }

  const add = setReaction(mention(), emoji);
  expectBoth(2, true);
  await add;
  deliverEcho();
  expectBoth(2, true);
  expect((await fetchReactionUsers(mention(), emoji, false, 3)).map((user) => user.id)).toContain(ME.id);

  const remove = setReaction(mention(), emoji, false);
  expectBoth(1, false);
  await remove;
  deliverEcho();
  expectBoth(1, false);
  expect((await fetchReactionUsers(mention(), emoji, false, 100)).map((user) => user.id)).not.toContain(ME.id);
  const burst = await fetchReactionUsers(mention(), emoji, true, 100);
  expect(burst).toHaveLength(1);
  expect(burst[0].id).not.toBe(ME.id);
});

test.each([1, 2, 3])("premium tier %i may add and remove a burst without changing the normal count", async (tier) => {
  ready({ ...ME, premium_type: tier });
  const message = load();
  await setReaction(message, emoji, true, true, "Message Reaction Picker");
  const path = `/channels/${channelId}/messages/${message.id}/reactions/${encodeURIComponent(emoji.name)}`;
  expect(service.request).toHaveBeenCalledWith("PUT", `${path}/@me`, { type: ["1"], location: ["Message Reaction Picker"] }, undefined);
  expect(getMessage(channelId, message.id)?.reactions).toMatchObject([{ count: 1, me: false, me_burst: true, count_details: { normal: 1, burst: 1 } }]);
  emit("MESSAGE_REACTION_ADD", { channel_id: channelId, message_id: message.id, user_id: ME.id, emoji, type: 1, burst_colors: ["#4519ca"] });
  expect(getMessage(channelId, message.id)?.reactions).toMatchObject([{ burst_colors: ["#4519ca"], count_details: { burst: 1 } }]);
  await setReaction(message, emoji, false, true, "Message Inline Button");
  expect(service.request).toHaveBeenLastCalledWith("DELETE", `${path}/1/@me`, { location: ["Message Inline Button"], burst: ["true"] }, undefined);
  expect(getMessage(channelId, message.id)?.reactions).toMatchObject([{ me: false, me_burst: false, count_details: { normal: 1, burst: 0 } }]);
});

test("the current account needs a Nitro entitlement to add a Super Reaction, even in a DM", async () => {
  ready({ ...ME, premium_type: 0 });
  const message = load();
  emit("CHANNEL_CREATE", { id: "698", type: 1, recipients: [U.ada] });
  await expect(setReaction(message, emoji, true, true)).rejects.toThrow();
  const dm = { ...message, channel_id: "698", guild_id: undefined };
  expect(reactionAccess(dm)).toBe("create");
  await expect(setReaction(dm, emoji, true, true)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  expect(getMessage(channelId, message.id)?.reactions).toMatchObject([{ me_burst: false, count_details: { burst: 0 } }]);
});

test.each([true, false])("an old picker cannot mix reaction types when the existing burst flag is %s", async (burst) => {
  const message = load();
  emit("MESSAGE_REACTION_ADD", { channel_id: channelId, message_id: message.id, user_id: ME.id, emoji, type: burst ? 1 : 0 });
  await expect(setReaction(message, emoji, true, !burst)).rejects.toBeInstanceOf(ReactionConflict);
  expect(service.request).not.toHaveBeenCalled();
});

test("double clicks share a single pending operation, and failed bursts roll back only the actor", async () => {
  const message = load();
  service.request.mockResolvedValueOnce({ status: 403, body: { code: 30010 } });
  const first = setReaction(message, emoji, true, true);
  const duplicate = setReaction(message, emoji, true, true);
  emit("MESSAGE_REACTION_ADD", { channel_id: channelId, message_id: message.id, user_id: U.ada.id, emoji, type: 1 });
  await expect(first).rejects.toMatchObject({ status: 403, code: 30010 });
  await duplicate;
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(getMessage(channelId, message.id)?.reactions).toMatchObject([{ me_burst: false, count_details: { normal: 1, burst: 1 } }]);
});

test("an auth change during thread reopening cancels the queued write", async () => {
  const first = archivedStarter();
  service.request.mockImplementationOnce(async () => {
    emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
    return { status: 200, body: { id: first.id, thread_metadata: { archived: false } } };
  });
  await expect(setReaction(first, emoji, true, true)).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request).toHaveBeenCalledTimes(1);
});

test("invalid reaction IDs, separators and dot segments are rejected before user lookups or writes", async () => {
  const message = load();
  for (const invalid of [{ id: "101/102", name: "foo" }, { id: null, name: ".." }, { id: "1", name: "x/y" }]) {
    await expect(setReaction(message, invalid)).rejects.toThrow();
    await expect(fetchReactionUsers(message, invalid, false, 3)).rejects.toThrow();
  }
  expect(service.request).not.toHaveBeenCalled();
});

test("a role preview cannot interact even when the real member has permission", async () => {
  const message = load();
  useRolePreviewStore.getState().byGuild.set(guild.id, { userId: ME.id, roleIds: [] });
  await expect(setReaction(message, emoji)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("reactor pages share only in-flight reads of the same type, message revision and login", async () => {
  const message = load(reaction(emoji.name, 2, { burst: 1 }));
  const pending = () => fetchReactionUsers(message, emoji, false, 3);
  const results = await Promise.all([pending(), pending(), fetchReactionUsers(message, emoji, true, 3)]);
  expect(results.map((users) => users.length)).toEqual([2, 2, 1]);
  expect(service.request).toHaveBeenCalledTimes(2);
  const stale = pending();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
  const fresh = pending();
  const changed = fetchReactionUsers({ ...message }, emoji, false, 3);
  await expect(stale).rejects.toThrow();
  await expect(fresh).resolves.toHaveLength(2);
  await expect(changed).resolves.toHaveLength(2);
  expect(service.request).toHaveBeenCalledTimes(5);
});

test("malformed pages never partially update user records and a bad cursor never leaves the client", async () => {
  const message = load();
  await expect(fetchReactionUsers(message, emoji, false, 100, "../100")).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 200, body: [{ id: "822", username: "partial" }, { id: "../1" }] });
  await expect(fetchReactionUsers(message, emoji, true, 100)).rejects.toThrow();
  expect(getUser("822")).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(1);
});

test("a failed removal restores my reaction without losing a concurrent reaction", async () => {
  const message = load(reaction(emoji.name, 1, { me: true }));
  service.request.mockResolvedValueOnce({ status: 429, body: { message: "Too many requests" } });
  const removal = setReaction(message, emoji, false);
  expect(getMessage(channelId, message.id)?.reactions).toEqual([]);
  emit("MESSAGE_REACTION_ADD", { channel_id: channelId, message_id: message.id, user_id: U.ada.id, emoji });
  await expect(removal).rejects.toMatchObject({ status: 429 });
  expect(getMessage(channelId, message.id)?.reactions).toMatchObject([{ count: 2, me: true, count_details: { normal: 2 } }]);
});

test.each([ME, U.otto])("an old request cannot roll back fresh history after logout and login as $username", async (user) => {
  const message = load();
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  const pending = setReaction(message, emoji);
  emit("LOGOUT", {});
  ready(user);
  loadHistory({ ...message, reactions: [reaction(emoji.name, 3, { me: true })] });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(getMessage(channelId, message.id)?.reactions).toMatchObject([{ count: 3, me: true }]);
});

function archivedStarter() {
  const id = "777";
  emit("THREAD_CREATE", { id, parent_id: guild.ch.help, guild_id: guild.id, type: 11, thread_metadata: { archived: true } });
  return new Writer(id, guild).say(1, "milo", "Forum starter", { id });
}

test("locked posts and archived posts without parent send access never trigger a reopen", async () => {
  const message = archivedStarter();
  emit("THREAD_UPDATE", { id: message.id, thread_metadata: { archived: true, locked: true } });
  await expect(setReaction(message, emoji)).rejects.toThrow();
  emit("THREAD_UPDATE", { id: message.id, thread_metadata: { archived: true, locked: false } });
  emit("CHANNEL_UPDATE", { id: guild.ch.help, permission_overwrites: [{ id: ME.id, type: 1, allow: "0", deny: String(Permissions.SEND_MESSAGES) }] });
  await expect(setReaction(message, emoji)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("an inline reaction reopens a closed post before sending and its echo counts once", async ({ onTestFinished }) => {
  let first = archivedStarter();
  const id = first.id;
  onTestFinished(onReactionChange((channel, message, change) => {
    if (channel === id && message === id) first = change(first);
  }));
  service.request.mockResolvedValueOnce({ status: 200, body: { id, thread_metadata: { archived: false } } });
  service.request.mockResolvedValueOnce({ status: 204 });
  await setReaction(first, emoji, true, false, "Message Inline Button");
  expect(service.request.mock.calls).toEqual([
    ["PATCH", `/channels/${id}`, null, { archived: false }],
    ["PUT", `/channels/${id}/messages/${id}/reactions/${encodeURIComponent(emoji.name)}/@me`, { location: ["Message Inline Button"], type: ["0"] }, undefined],
  ]);
  emit("MESSAGE_REACTION_ADD", { channel_id: id, message_id: id, emoji, user_id: ME.id });
  expect(first.reactions).toMatchObject([{ count: 1, me: true }]);
});

test("losing reaction permission while reopening rolls back the preview and skips the reaction", async ({ onTestFinished }) => {
  let first = archivedStarter();
  onTestFinished(onReactionChange((channel, message, change) => {
    if (channel === first.id && message === first.id) first = change(first);
  }));
  service.request.mockImplementationOnce(async () => {
    emit("CHANNEL_UPDATE", { id: guild.ch.help, permission_overwrites: [{ id: ME.id, type: 1, allow: "0", deny: String(Permissions.ADD_REACTIONS) }] });
    return { status: 200, body: { id: first.id, thread_metadata: { archived: false } } };
  });
  await expect(setReaction(first, emoji)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(first.reactions).toEqual([]);
});

test("a member denied ADD_REACTIONS can join and leave an existing emoji but cannot start another", async () => {
  const message = load();
  deny(Permissions.ADD_REACTIONS);
  await expect(setReaction(message, { id: null, name: "\u{1f44e}" })).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  await setReaction(message, emoji);
  const updated = getMessage(channelId, message.id);
  assert.isDefined(updated);
  expect(updated.reactions).toMatchObject([{ count: 2, me: true }]);
  await setReaction(updated, emoji, false);
  expect(getMessage(channelId, message.id)?.reactions).toMatchObject([{ count: 1, me: false }]);
});

test("revoking history discards an outstanding reactor page and prevents further reads and changes", async () => {
  const message = load();
  const page = fetchReactionUsers(message, emoji, false, 100);
  deny(Permissions.READ_MESSAGE_HISTORY);
  await expect(page).rejects.toThrow();
  await expect(fetchReactionUsers(message, emoji, false, 3)).rejects.toThrow();
  await expect(setReaction(message, emoji)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(1);
});
