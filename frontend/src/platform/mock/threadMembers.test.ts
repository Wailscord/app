import { afterEach, assert, expect, test, vi } from "vitest";
import { ChannelType, type Channel, type Message, type ThreadMember } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import type { PostMessageInput } from "../types";
import type { ThreadMemberListUpdate } from "./memberList";

const now = Date.UTC(2031, 6, 14, 12);
const threadId = "1530000000000000000";

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function open({ publicThread = false, forum = false } = {}) {
  vi.resetModules();
  vi.useFakeTimers({ now });
  vi.stubGlobal("location", new URL("http://localhost/?mock"));
  const { request } = await import("./index");
  const { mockState } = await import("./state");
  const { G } = await import("./fixtures/guilds");
  const { ALL_USERS, ME, U } = await import("./fixtures/users");
  const { on } = await import("./emitter");
  const { gatewaySend } = await import("./gateway");
  const { sendMessage } = await import("./discord");
  const s = mockState();
  const guild = G.lounge;
  guild.properties.owner_id = U.nova.id;
  guild.properties.mfa_level = 0;
  const self = guild.members.find((member) => member.user_id === ME.id);
  assert(self);
  self.roles = [];
  const originalParent = s.channels.get(guild.ch.general);
  const source = guild.threads.find((thread) => thread.name === "Release planning");
  assert(originalParent);
  assert(source?.thread_metadata);
  const parent: Channel = {
    ...structuredClone(originalParent), type: forum ? ChannelType.GUILD_FORUM : ChannelType.GUILD_TEXT,
    permission_overwrites: [{ id: ME.id, type: 1, allow: String(Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES_IN_THREADS), deny: String(Permissions.MANAGE_THREADS) }],
  };
  s.channels.set(parent.id, parent);
  const thread: Channel = {
    ...structuredClone(source), id: threadId, parent_id: parent.id,
    type: publicThread || forum ? ChannelType.PUBLIC_THREAD : ChannelType.PRIVATE_THREAD,
    owner_id: U.kai.id, member_ids_preview: [ME.id, U.kai.id], member_count: 12, message_count: 0, total_message_sent: 0,
    thread_metadata: { ...source.thread_metadata, archived: false, locked: false, invitable: true },
    member: { join_timestamp: "2031-07-01T10:00:00.000Z", flags: 9, muted: true, mute_config: { selected_time_window: 60, end_time: "2031-07-14T13:00:00.000Z" } },
    last_message_id: null,
  };
  s.channels.set(thread.id, thread);
  s.guildOf.set(thread.id, guild);
  s.messages.set(thread.id, []);
  guild.threads.push(thread);
  const events: { t: string; d: unknown }[] = [];
  on("discord:dispatch", (event) => events.push(event as typeof events[number]));
  const change = (method: string, userId = "@me", id = thread.id) => request(method, `/channels/${id}/thread-members/${userId}`, null, null);
  const post = (input: Partial<PostMessageInput>) => request("POST", `/channels/${thread.id}/messages`, null, { content: "", ...input });
  const subscribe = () => gatewaySend(37, { subscriptions: { [guild.id]: { thread_member_lists: [thread.id] } } });
  const manager = () => { parent.permission_overwrites = [{ id: ME.id, type: 1, allow: String(Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES_IN_THREADS | Permissions.MANAGE_THREADS), deny: "0" }]; };
  return { request, s, guild, parent, thread, events, change, post, subscribe, manager, sendMessage, ME, U, G, ALL_USERS };
}

test("other-user POST and PUT add once, hydrate the gateway delta and preserve self settings and fixture counts", async () => {
  const { thread, s, guild, events, change, ME, U, ALL_USERS } = await open();
  const settings = structuredClone(thread.member);
  const users = structuredClone(ALL_USERS);
  expect(change("POST", U.milo.id).status).toBe(204);
  expect(thread.member_count).toBe(13);
  expect(thread.member).toEqual(settings);
  const member = guild.members.find((member) => member.user_id === U.milo.id);
  expect(events).toContainEqual(expect.objectContaining({ t: "THREAD_MEMBERS_UPDATE", d: expect.objectContaining({
    id: thread.id, guild_id: guild.id, member_count: 13,
    added_members: [expect.objectContaining({ id: thread.id, user_id: U.milo.id, join_timestamp: expect.any(String), flags: 1,
      member: expect.objectContaining({ roles: member?.roles, user: expect.objectContaining({ id: U.milo.id }) }),
      presence: expect.objectContaining({ user: { id: U.milo.id }, guild_id: guild.id }),
    })],
  }) }));
  const added = events.find((event) => event.t === "THREAD_MEMBERS_UPDATE")?.d as { added_members: ThreadMember[] };
  expect(Date.parse(added.added_members[0].join_timestamp)).toBe(now);
  expect(events.some((event) => event.t === "THREAD_MEMBER_UPDATE")).toBe(false);
  expect(s.messages.get(thread.id)).toMatchObject([{ type: 1, author: { id: ME.id }, mentions: [{ id: U.milo.id }] }]);
  expect(thread).toMatchObject({ message_count: 1, total_message_sent: 1 });
  events.length = 0;
  expect(change("PUT", U.milo.id).status).toBe(204);
  expect(events).toEqual([]);
  expect(change("DELETE", U.milo.id).status).toBe(403);
  thread.owner_id = ME.id;
  expect(change("DELETE", U.milo.id).status).toBe(204);
  expect(thread.member_count).toBe(12);
  expect(thread.member).toEqual(settings);
  expect(events).toContainEqual(expect.objectContaining({ t: "THREAD_MEMBERS_UPDATE", d: expect.objectContaining({ member_count: 12, removed_member_ids: [U.milo.id] }) }));
  expect(s.messages.get(thread.id)).toMatchObject([{ type: 1 }, { type: 2, mentions: [{ id: U.milo.id }] }]);
  expect(thread).toMatchObject({ message_count: 2, total_message_sent: 2 });
  events.length = 0;
  expect(change("DELETE", U.milo.id).status).toBe(204);
  expect(events).toEqual([]);
  expect(ALL_USERS).toEqual(users);
});

test.each([false, true])("a public creator has no removal privilege, including forum=%s", async (forum) => {
  const { thread, s, change, manager, ME, U } = await open({ publicThread: true, forum });
  thread.owner_id = ME.id;
  expect(change("DELETE", U.kai.id).status).toBe(403);
  expect(thread.member_count).toBe(12);
  manager();
  expect(change("DELETE", U.kai.id).status).toBe(204);
  expect(thread.member_count).toBe(11);
  expect(s.messages.get(thread.id)?.map((message) => message.type)).toEqual(forum ? [] : [2]);
  expect(change("DELETE", ME.id).status).toBe(403);
  expect(thread.member).toBeDefined();
});

test("private creators and managers can remove but an ordinary joined member cannot", async () => {
  const { change, thread, manager, ME, U } = await open();
  expect(change("DELETE", U.kai.id).status).toBe(403);
  thread.owner_id = ME.id;
  expect(change("DELETE", U.kai.id).status).toBe(204);
  expect(change("POST", U.kai.id).status).toBe(204);
  thread.owner_id = U.kai.id;
  manager();
  expect(change("DELETE", U.kai.id).status).toBe(204);
});

test("removing the creator survives repeated member-list subscriptions until explicitly invited again", async () => {
  const { thread, s, change, subscribe, manager, U, events, post } = await open();
  manager();
  expect(change("DELETE", U.kai.id).status).toBe(204);
  for (let i = 0; i < 2; i++) {
    subscribe();
    vi.advanceTimersByTime(60);
    const update = events.findLast((event) => event.t === "THREAD_MEMBER_LIST_UPDATE")?.d as ThreadMemberListUpdate;
    expect(update.members.some((member) => member.user_id === U.kai.id)).toBe(false);
  }
  expect(s.threadParticipants.get(thread.id)?.has(U.kai.id)).toBe(false);
  expect(thread.member_count).toBe(11);
  expect(post({ content: `<@${U.kai.id}>` }).status).toBe(200);
  subscribe();
  vi.advanceTimersByTime(60);
  const update = events.findLast((event) => event.t === "THREAD_MEMBER_LIST_UPDATE")?.d as ThreadMemberListUpdate;
  expect(update.members.map((member) => member.user_id)).toContain(U.kai.id);
  expect(thread.member_count).toBe(12);
});

test("invitable toggles reject an ordinary member and constrain REST and mention invitations", async () => {
  const { thread, request, post, change, s, manager, ME, U } = await open();
  const patch = () => request("PATCH", `/channels/${thread.id}`, null, { invitable: false });
  expect(patch().status).toBe(403);
  expect(thread.thread_metadata?.invitable).toBe(true);
  thread.owner_id = ME.id;
  expect(patch().status).toBe(200);
  thread.owner_id = U.kai.id;
  expect(change("POST", U.milo.id).status).toBe(403);
  post({ content: `<@${U.milo.id}>` });
  expect(s.threadParticipants.get(thread.id)?.has(U.milo.id) ?? false).toBe(false);
  expect(thread.member_count).toBe(12);
  thread.owner_id = ME.id;
  expect(change("POST", U.milo.id).status).toBe(204);
  thread.owner_id = U.kai.id;
  manager();
  expect(change("POST", U.nova.id).status).toBe(204);
});

test("invitations require thread send permission rather than the parent send bit", async () => {
  const { parent, thread, change, post, events, ME, U } = await open();
  parent.permission_overwrites = [{ id: ME.id, type: 1, allow: String(Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES), deny: String(Permissions.MANAGE_THREADS | Permissions.SEND_MESSAGES_IN_THREADS) }];
  expect(change("POST", U.milo.id).status).toBe(403);
  expect(post({ content: `<@${U.milo.id}>` }).status).toBe(403);
  expect(events).toEqual([]);
  expect(thread.member_count).toBe(12);
  parent.permission_overwrites[0].allow = String(Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES_IN_THREADS);
  parent.permission_overwrites[0].deny = String(Permissions.MANAGE_THREADS | Permissions.SEND_MESSAGES);
  expect(change("POST", U.milo.id).status).toBe(204);
});

test("unknown, foreign and parent-inaccessible users cannot be invited through REST or mentions", async () => {
  const { parent, guild, thread, change, post, s, ME, U } = await open();
  const foreign = U.otto;
  guild.members = guild.members.filter((member) => member.user_id !== foreign.id);
  const member = guild.members.find((member) => member.user_id === U.milo.id);
  assert(member);
  member.roles = [];
  parent.permission_overwrites?.push({ id: U.milo.id, type: 1, allow: "0", deny: String(Permissions.VIEW_CHANNEL) });
  expect(change("POST", "999999999999999999").status).toBe(404);
  expect(change("POST", foreign.id).status).toBe(404);
  expect(change("POST", U.milo.id).status).toBe(403);
  expect(post({ content: `<@${foreign.id}> <@${U.milo.id}> <@999999999999999999>` }).status).toBe(200);
  expect(s.threadParticipants.get(thread.id)).toEqual(new Set([ME.id, U.kai.id]));
  expect(thread.member_count).toBe(12);
  parent.permission_overwrites?.push({ id: ME.id, type: 1, allow: "0", deny: String(Permissions.VIEW_CHANNEL) });
  parent.permission_overwrites = parent.permission_overwrites?.filter((overwrite, index, list) => overwrite.id !== ME.id || index === list.length - 1);
  expect(change("POST", U.nova.id).status).toBe(403);
});

test("membership rejects missing, nonthread, media and mismatched guild or parent channels", async () => {
  const { s, thread, parent, change, G, U } = await open();
  expect(change("POST", U.milo.id, "999999999999999999").status).toBe(404);
  expect(change("POST", U.milo.id, parent.id).status).toBe(404);
  thread.type = ChannelType.MEDIA_THREAD;
  expect(change("POST", U.milo.id).status).toBe(404);
  thread.type = ChannelType.PRIVATE_THREAD;
  thread.guild_id = G.rust.id;
  expect(change("POST", U.milo.id).status).toBe(404);
  thread.guild_id = parent.guild_id;
  thread.parent_id = G.rust.ch.general;
  expect(change("POST", U.milo.id).status).toBe(404);
  thread.parent_id = parent.id;
  s.guildOf.delete(parent.id);
  expect(change("POST", U.milo.id).status).toBe(404);
});

test("archived membership operations fail without unarchiving; locked removal and leave do not require speech", async () => {
  const { thread, change, manager, events, U } = await open();
  assert(thread.thread_metadata);
  thread.thread_metadata.archived = true;
  manager();
  for (const [method, target] of [["POST", "@me"], ["DELETE", "@me"], ["PUT", U.milo.id], ["DELETE", U.kai.id]]) {
    expect(change(method, target)).toMatchObject({ status: 400, body: { code: 50083 } });
  }
  expect(thread.thread_metadata.archived).toBe(true);
  expect(events).toEqual([]);
  thread.thread_metadata.archived = false;
  thread.thread_metadata.locked = true;
  expect(change("DELETE", U.kai.id).status).toBe(204);
  expect(change("DELETE").status).toBe(204);
  expect(change("POST").status).toBe(204);
});

test("a locked ordinary member cannot invite, while a private creator can still remove", async () => {
  const { thread, change, ME, U } = await open();
  assert(thread.thread_metadata);
  thread.thread_metadata.locked = true;
  thread.owner_id = ME.id;
  expect(change("POST", U.milo.id).status).toBe(403);
  expect(change("DELETE", U.kai.id).status).toBe(204);
  expect(change("DELETE").status).toBe(204);
  expect(change("PUT").status).toBe(204);
});

test("private mentions add only distinct allowed users, never roles, everyone or escaped mentions", async () => {
  const { thread, post, s, U, ME } = await open();
  const content = `<@${U.milo.id}> <@!${U.milo.id}> \\<@${U.nova.id}> <@&${U.nova.id}> @everyone @here`;
  expect(post({ content }).status).toBe(200);
  expect(thread.member_count).toBe(13);
  expect(s.threadParticipants.get(thread.id)).toEqual(new Set([ME.id, U.kai.id, U.milo.id]));
  expect(s.messages.get(thread.id)?.map((message) => message.type)).toEqual([0, 1]);
  expect(thread).toMatchObject({ message_count: 2, total_message_sent: 2 });
  expect(post({ content: `<@${U.nova.id}>`, allowed_mentions: { parse: [] } }).status).toBe(200);
  expect(post({ content: `<@${U.nova.id}>`, allowed_mentions: { users: [] } }).status).toBe(200);
  expect(thread.member_count).toBe(13);
  expect(post({ content: `<@${U.nova.id}> <@${U.milo.id}>`, allowed_mentions: { users: [U.milo.id] } }).status).toBe(200);
  expect(thread.member_count).toBe(13);
  expect(post({ content: `\\\\<@${U.nova.id}>`, allowed_mentions: { parse: ["users"] } }).status).toBe(200);
  expect(thread.member_count).toBe(14);
  expect(s.messages.get(thread.id)?.filter((message) => message.type === 1).map((message) => message.mentions[0].id)).toEqual([U.milo.id, U.nova.id]);
});

test("reply mentions do not silently reinvite a departed author", async () => {
  const { thread, post, s, U } = await open();
  const first = post({ content: "An earlier message" }).body as Message;
  const stored = s.messages.get(thread.id)?.find((message) => message.id === first.id);
  assert(stored);
  stored.author = U.milo;
  const reply = post({ content: "A reply without an invitation", message_reference: { channel_id: thread.id, message_id: first.id } });
  expect(reply.status).toBe(200);
  expect((reply.body as Message).mentions.map((user) => user.id)).toEqual([U.milo.id]);
  expect(s.threadParticipants.get(thread.id)?.has(U.milo.id)).toBe(false);
  expect(thread.member_count).toBe(12);
  expect(s.messages.get(thread.id)?.map((message) => message.type)).toEqual([0, 19]);
});

test("repeat mentions do not duplicate membership or system messages, but a removed user can be invited again", async () => {
  const { thread, post, change, s, ME, U } = await open();
  thread.owner_id = ME.id;
  const settings = structuredClone(thread.member);
  expect(post({ content: `<@${U.milo.id}>` }).status).toBe(200);
  expect(post({ content: `<@${U.milo.id}>` }).status).toBe(200);
  expect(thread.member_count).toBe(13);
  expect(change("DELETE", U.milo.id).status).toBe(204);
  expect(post({ content: `<@${U.milo.id}> <@${U.milo.id}>` }).status).toBe(200);
  expect(thread.member_count).toBe(13);
  expect(thread.member).toEqual(settings);
  expect(s.messages.get(thread.id)?.map((message) => message.type)).toEqual([0, 1, 0, 2, 0, 1]);
  const messages = s.messages.get(thread.id) ?? [];
  expect(messages.map((message) => message.id)).toEqual(messages.map((message) => message.id).toSorted((a, b) => BigInt(a) < BigInt(b) ? -1 : 1));
});

test("self leave and join share deltas without recipient system messages or resetting existing settings", async () => {
  const { thread, change, s, request, events, ME, U } = await open({ publicThread: true });
  expect(change("DELETE").status).toBe(204);
  expect(thread.member).toBeUndefined();
  expect(thread.member_count).toBe(11);
  expect(s.threadParticipants.get(thread.id)?.has(U.kai.id)).toBe(true);
  expect(change("DELETE").status).toBe(204);
  expect(change("PUT").status).toBe(204);
  expect(thread.member_count).toBe(12);
  expect(events).toContainEqual(expect.objectContaining({ t: "THREAD_MEMBERS_UPDATE", d: expect.objectContaining({ added_members: [expect.objectContaining({ user_id: ME.id, member: expect.objectContaining({ user: expect.objectContaining({ id: ME.id }) }) })] }) }));
  expect(request("PATCH", `/channels/${thread.id}/thread-members/@me/settings`, null, { flags: 8, muted: true }).status).toBe(200);
  const settings = structuredClone(thread.member);
  expect(change("POST").status).toBe(204);
  expect(thread.member).toEqual(settings);
  expect(s.messages.get(thread.id)).toEqual([]);
  expect(change("POST", ME.id).status).toBe(403);
});

test("public mentions never invite others, while sending auto-joins and unarchives an unlocked thread", async () => {
  const { thread, change, post, s, U, ME } = await open({ publicThread: true });
  expect(change("DELETE").status).toBe(204);
  assert(thread.thread_metadata);
  thread.thread_metadata.archived = true;
  expect(post({ content: `<@${U.milo.id}>` }).status).toBe(200);
  expect(thread.thread_metadata.archived).toBe(false);
  expect(thread.member).toBeDefined();
  expect(thread.member_count).toBe(12);
  expect(s.threadParticipants.get(thread.id)).toEqual(new Set([U.kai.id, ME.id]));
  expect(s.messages.get(thread.id)?.map((message) => message.type)).toEqual([0]);
});

test("an accepted initial private-thread message uses the same restricted invitation machinery", async () => {
  const { request, parent, s, U, ME } = await open();
  const response = request("POST", `/channels/${parent.id}/threads`, null, {
    name: "Initial invitation", type: ChannelType.PRIVATE_THREAD, invitable: false,
    message: { content: `<@${U.milo.id}> <@${U.nova.id}>`, allowed_mentions: { users: [U.milo.id] } },
  });
  expect(response.status).toBe(201);
  const created = response.body as Channel;
  expect(created).toMatchObject({ member_count: 2, message_count: 2, total_message_sent: 2, thread_metadata: { invitable: false } });
  expect(s.threadParticipants.get(created.id)).toEqual(new Set([ME.id, U.milo.id]));
  expect(s.messages.get(created.id)).toMatchObject([
    { type: 0, mentions: [{ id: U.milo.id }] },
    { type: 1, mentions: [{ id: U.milo.id }] },
  ]);
});

test("failed input never mutates membership or unarchives a private thread", async () => {
  const { thread, post, s, U, ME } = await open();
  assert(thread.thread_metadata);
  thread.thread_metadata.archived = true;
  expect(post({ content: `<@${U.milo.id}>`, attachments: [{ id: "0", filename: "lost.png", uploaded_filename: "missing" }] }).status).toBe(400);
  expect(post({ content: "" }).status).toBe(400);
  expect(post({ content: `<@${U.milo.id}>`, message_reference: { type: 1, channel_id: thread.id, message_id: "999999999999999999" } }).status).toBe(404);
  expect(thread.thread_metadata.archived).toBe(true);
  expect(thread.member_count).toBe(12);
  expect(s.messages.get(thread.id)).toEqual([]);
  expect(s.threadParticipants.has(thread.id)).toBe(false);
  delete thread.member;
  expect(post({ content: `<@${U.milo.id}>` }).status).toBe(403);
  expect(thread.member_ids_preview).toEqual([ME.id, U.kai.id]);
});

test("private invitations from SendMessage happen only after the accepted message acknowledgement", async () => {
  const { thread, s, sendMessage, events, U, ME } = await open();
  const settings = structuredClone(thread.member);
  const pending = sendMessage(thread.id, { content: `<@${U.milo.id}> <@${U.milo.id}>`, nonce: "invite-message" });
  expect(s.threadParticipants.has(thread.id)).toBe(false);
  expect(events).toEqual([]);
  await vi.advanceTimersByTimeAsync(300);
  expect((await pending).status).toBe(200);
  expect(thread.member_count).toBe(13);
  expect(thread.member).toEqual(settings);
  expect(s.threadParticipants.get(thread.id)).toEqual(new Set([ME.id, U.kai.id, U.milo.id]));
  expect(s.messages.get(thread.id)).toMatchObject([
    { type: 0, nonce: "invite-message", mentions: [{ id: U.milo.id }] },
    { type: 1, mentions: [{ id: U.milo.id }] },
  ]);
  expect(events.filter((event) => event.t === "MESSAGE_CREATE")).toMatchObject([
    { d: { type: 0, nonce: "invite-message" } }, { d: { type: 1 } },
  ]);
});

test("a delayed send uses current permissions and cannot resurrect a deleted thread", async () => {
  const { thread, parent, sendMessage, s, request, U, ME, events } = await open();
  const denied = sendMessage(thread.id, { content: `<@${U.milo.id}>` });
  parent.permission_overwrites = [{ id: ME.id, type: 1, allow: String(Permissions.VIEW_CHANNEL), deny: String(Permissions.SEND_MESSAGES_IN_THREADS | Permissions.MANAGE_THREADS) }];
  await vi.advanceTimersByTimeAsync(300);
  expect((await denied).status).toBe(403);
  expect(events).toEqual([]);
  parent.permission_overwrites[0].allow = String(Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES_IN_THREADS);
  parent.permission_overwrites[0].deny = String(Permissions.MANAGE_THREADS);
  const deleted = sendMessage(thread.id, { content: `<@${U.milo.id}>` });
  expect(request("DELETE", `/channels/${thread.id}`, null, null).status).toBe(200);
  await vi.advanceTimersByTimeAsync(300);
  expect((await deleted).status).toBe(404);
  expect(s.channels.has(thread.id)).toBe(false);
  expect(s.messages.has(thread.id)).toBe(false);
  expect(s.threadParticipants.has(thread.id)).toBe(false);
  expect(events.filter((event) => event.t !== "THREAD_DELETE")).toEqual([]);
});

test("queued snapshots use current participants and permissions, and thread deletion clears participant state", async () => {
  const { thread, parent, change, subscribe, manager, request, s, events, ME, U } = await open();
  manager();
  subscribe();
  expect(change("DELETE", U.kai.id).status).toBe(204);
  vi.advanceTimersByTime(60);
  const update = events.findLast((event) => event.t === "THREAD_MEMBER_LIST_UPDATE")?.d as ThreadMemberListUpdate;
  expect(update.members.map((member) => member.user_id)).toEqual([ME.id]);
  events.length = 0;
  subscribe();
  parent.permission_overwrites = [{ id: ME.id, type: 1, allow: "0", deny: String(Permissions.VIEW_CHANNEL) }];
  vi.advanceTimersByTime(60);
  expect(events).toEqual([]);
  expect(request("DELETE", `/channels/${thread.id}`, null, null).status).toBe(200);
  expect(s.threadParticipants.has(thread.id)).toBe(false);
  vi.advanceTimersByTime(300);
  expect(events.map((event) => event.t)).toEqual(["THREAD_DELETE"]);
});
