import { afterEach, assert, expect, test, vi } from "vitest";
import type { Channel, Message } from "@/discord/types";
import type { SendMessageInput } from "../types";

const now = Date.UTC(2031, 6, 14, 12);

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function open(media = false) {
  vi.resetModules();
  vi.useFakeTimers({ now });
  vi.stubGlobal("location", new URL("http://localhost/?mock"));
  const { request } = await import("./index");
  const { mockState } = await import("./state");
  const { G } = await import("./fixtures/guilds");
  const { ME } = await import("./fixtures/users");
  const { on } = await import("./emitter");
  const { uploadAttachments } = await import("./discord");
  const s = mockState();
  const guild = G.lounge;
  const parent = s.channels.get(guild.ch.help);
  assert(parent);
  if (media) parent.type = 16;
  const events: { t: string; d: unknown }[] = [];
  on("discord:dispatch", (event) => events.push(event as typeof events[number]));
  const create = (message: Partial<SendMessageInput> = { content: "An owned post" }, parentId = parent.id) => {
    const response = request("POST", `/channels/${parentId}/threads`, null, { name: "My post", message });
    expect(response.status).toBe(201);
    return response.body as Channel;
  };
  const reply = (post: Channel) => {
    const response = request("POST", `/channels/${post.id}/messages`, null, { content: "A reply" });
    expect(response.status).toBe(200);
    return response.body as Message;
  };
  const postData = (post: Channel) => {
    const response = request("POST", `/channels/${parent.id}/post-data`, null, { thread_ids: [post.id] });
    expect(response.status).toBe(200);
    const data = response.body as { threads: Record<string, { first_message: Message | null; most_recent_message: Message | null }> };
    return data.threads[post.id];
  };
  const active = () => {
    const data = request("GET", `/guilds/${guild.id}/threads/active`, null, null).body as { threads: Channel[] };
    return data.threads;
  };
  const archived = () => request("GET", `/channels/${parent.id}/threads/archived/public`, null, null).body as { threads: Channel[]; first_messages: Message[] };
  const current = (post: Channel) => request("GET", `/channels/${post.id}`, null, null).body as Channel;
  const removeMessage = (post: Channel, id: string) => request("DELETE", `/channels/${post.id}/messages/${id}`, null, null);
  const removePost = (post: Channel) => request("DELETE", `/channels/${post.id}`, null, null);
  return { request, s, guild, parent, ME, events, create, reply, postData, active, archived, current, removeMessage, removePost, uploadAttachments };
}

test("an owned post without replies starts at zero and can be removed entirely", async () => {
  const { create, postData, removePost, active, s, ME, events } = await open();
  const post = create();
  expect(post).toMatchObject({ owner_id: ME.id, message_count: 0, total_message_sent: 1 });
  expect(postData(post).first_message).toMatchObject({ id: post.id, content: "An owned post" });
  expect(active().some((thread) => thread.id === post.id)).toBe(true);
  expect(removePost(post).status).toBe(200);
  expect(s.channels.has(post.id)).toBe(false);
  expect(s.messages.has(post.id)).toBe(false);
  expect(active().some((thread) => thread.id === post.id)).toBe(false);
  expect(events.at(-1)).toMatchObject({ t: "THREAD_DELETE", d: { id: post.id } });
});

test("replies count independently of the starter, whose deletion preserves the post and replies", async () => {
  const { create, reply, postData, removeMessage, active, s, events, current } = await open();
  const post = create();
  const first = reply(post);
  vi.advanceTimersByTime(1);
  const second = reply(post);
  expect(current(post).message_count).toBe(2);
  expect(current(post).total_message_sent).toBe(3);
  expect(postData(post).most_recent_message?.id).toBe(second.id);
  expect(removeMessage(post, post.id).status).toBe(204);
  expect(current(post).message_count).toBe(2);
  expect(postData(post)).toMatchObject({ first_message: null, most_recent_message: { id: second.id } });
  expect(s.messages.get(post.id)?.map((message) => message.id)).toEqual([first.id, second.id]);
  expect(active().some((thread) => thread.id === post.id)).toBe(true);
  expect(events.at(-1)).toMatchObject({ t: "MESSAGE_DELETE", d: { id: post.id, channel_id: post.id } });
  expect(events.some((event) => event.t === "THREAD_DELETE")).toBe(false);
});

test("deleting an individual reply decrements once without changing the starter", async () => {
  const { create, reply, removeMessage, postData, current } = await open();
  const post = create();
  const message = reply(post);
  expect(removeMessage(post, message.id).status).toBe(204);
  expect(current(post).message_count).toBe(0);
  expect(current(post).last_message_id).toBe(post.id);
  expect(postData(post).first_message?.id).toBe(post.id);
  expect(removeMessage(post, message.id).status).toBe(404);
  expect(current(post).message_count).toBe(0);
});

test("full post deletion clears all server indexes and does not deliver queued reply events", async () => {
  const { request, create, reply, removePost, postData, active, s, guild, events } = await open();
  const post = create();
  reply(post);
  s.readStates.set(post.id, { id: post.id, last_message_id: post.id, mention_count: 0 });
  expect(removePost(post).status).toBe(200);
  expect(s.channels.has(post.id)).toBe(false);
  expect(s.messages.has(post.id)).toBe(false);
  expect(s.guildOf.has(post.id)).toBe(false);
  expect(s.readStates.has(post.id)).toBe(false);
  expect(guild.threads.some((thread) => thread.id === post.id)).toBe(false);
  expect(active().some((thread) => thread.id === post.id)).toBe(false);
  expect(postData(post)).toBeUndefined();
  expect(request("GET", `/channels/${post.id}`, null, null).status).toBe(404);
  vi.advanceTimersByTime(300);
  expect(events.filter((event) => event.t === "MESSAGE_CREATE")).toEqual([]);
  expect(events.filter((event) => event.t === "THREAD_DELETE")).toMatchObject([{ d: { id: post.id } }]);
});

test("archived first-message responses never promote a reply and deleted fixtures stay deleted", async () => {
  const { archived, removeMessage, removePost, s } = await open();
  const post = archived().threads[0];
  assert(post);
  expect(post.message_count).toBe(1);
  expect(removeMessage(post, post.id).status).toBe(204);
  const result = archived();
  expect(result.threads.some((thread) => thread.id === post.id)).toBe(true);
  expect(result.first_messages.some((message) => message.channel_id === post.id)).toBe(false);
  expect(s.messages.get(post.id)?.[0].id).not.toBe(post.id);
  expect(removePost(post).status).toBe(200);
  expect(archived().threads.some((thread) => thread.id === post.id)).toBe(false);
});

test("media attachment posts use the same starter-only and full deletion behavior", async () => {
  const { parent, uploadAttachments, create, reply, removeMessage, removePost, postData, s, current } = await open(true);
  const attachments = uploadAttachments(parent.id, [{ name: "photo.png", contentType: "image/png", data: "aW1hZ2U=" }]);
  const post = create({ content: "", attachments });
  expect(post.message_count).toBe(0);
  expect(postData(post).first_message?.attachments[0]).toMatchObject({ filename: "photo.png", content_type: "image/png" });
  const message = reply(post);
  expect(current(post).message_count).toBe(1);
  expect(removeMessage(post, post.id).status).toBe(204);
  expect(postData(post).first_message).toBeNull();
  expect(current(post).message_count).toBe(1);
  expect(s.messages.get(post.id)?.map((item) => item.id)).toEqual([message.id]);
  expect(removePost(post).status).toBe(200);
  expect(s.channels.has(post.id)).toBe(false);
  expect(s.messages.has(post.id)).toBe(false);
});

test("ordinary threads and channel messages keep their existing message semantics", async () => {
  const { create, reply, removeMessage, request, guild, s, current } = await open();
  const thread = create({ content: "Initial thread message" }, guild.ch.general);
  expect(thread.message_count).toBe(1);
  const message = reply(thread);
  expect(current(thread).message_count).toBe(2);
  expect(removeMessage(thread, thread.id).status).toBe(204);
  expect(current(thread).message_count).toBe(1);
  expect(s.messages.get(thread.id)?.map((item) => item.id)).toEqual([message.id]);
  const dm = s.privateChannels.find((channel) => channel.type === 1);
  assert(dm);
  const response = request("POST", `/channels/${dm.id}/messages`, null, { content: "Still a DM" });
  expect(response.status).toBe(200);
  const sent = response.body as Message;
  expect(request("DELETE", `/channels/${dm.id}/messages/${sent.id}`, null, null).status).toBe(204);
  expect(s.channels.has(dm.id)).toBe(true);
});
