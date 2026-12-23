import { afterEach, assert, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { AttachmentFlags, MessageFlags } from "@/views/chat/constants";

async function open(media = false) {
  vi.resetModules();
  vi.useFakeTimers({ now: Date.UTC(2031, 6, 14, 12) });
  vi.stubGlobal("location", new URL("http://localhost/?mock"));
  const { request } = await import("../index");
  const { mockState } = await import("../state");
  const { G } = await import("../fixtures/guilds");
  const { STICKER_PACKS } = await import("../fixtures/expression");
  const { uploadAttachments } = await import("../discord");
  const { on } = await import("../emitter");
  const state = mockState(), guild = G.lounge;
  const parent = state.channels.get(guild.ch.help);
  assert(parent);
  if (media) parent.type = ChannelType.GUILD_MEDIA;
  const url = `/channels/${parent.id}`;
  const post = (message: unknown) => request("POST", `${url}/threads`, { use_nested_fields: ["true"] }, { name: "Garden", message });
  const card = (id: string) => request("POST", `${url}/post-data`, null, { thread_ids: [id] }).body;
  const events: unknown[] = [];
  on("discord:dispatch", (event) => events.push(event));
  return { state, guild, parent, sticker: STICKER_PACKS[0].stickers[0], uploadAttachments, post, card, events };
}

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a silent sticker-only post has a real starter and no replies", async () => {
  const { sticker, post, card } = await open();
  const flags = MessageFlags.SUPPRESS_NOTIFICATIONS;
  const response = post({ content: "", sticker_ids: [sticker.id], flags });
  expect(response.status).toBe(201);
  const thread = response.body as Channel;
  expect(thread).toMatchObject({ message_count: 0, total_message_sent: 1 });
  expect(card(thread.id)).toMatchObject({ threads: { [thread.id]: { first_message: {
    id: thread.id, content: "", flags, sticker_items: [{ id: sticker.id, name: sticker.name, format_type: sticker.format_type }],
  } } } });
});

test("the media cover flag belongs to the starter and never leaks into the stored upload", async () => {
  const { parent, uploadAttachments, post, card, state } = await open(true);
  const [file] = uploadAttachments(parent.id, [{ name: "photo.png", contentType: "image/png", data: "YWJj" }]);
  const first = post({ content: "", attachments: [{ ...file, is_thumbnail: true }] });
  const second = post({ content: "", attachments: [file] });
  expect([first.status, second.status]).toEqual([201, 201]);
  const id = (first.body as Channel).id;
  expect(card(id)).toMatchObject({ threads: { [id]: { first_message: {
    attachments: [{ filename: "photo.png", flags: AttachmentFlags.IS_THUMBNAIL }],
  } } } });
  const plain = state.messages.get((second.body as Channel).id)?.[0].attachments[0];
  expect(plain?.filename).toBe("photo.png");
  expect((plain?.flags ?? 0) & AttachmentFlags.IS_THUMBNAIL).toBe(0);
});

test("rejected stickers, flags and uploads never create a thread, starter or gateway event", async () => {
  const { state, guild, parent, uploadAttachments, sticker, post, events } = await open();
  const file = { name: "photo.png", contentType: "image/png", data: "YWJj" };
  const [upload] = uploadAttachments(parent.id, [file]);
  const foreign = uploadAttachments(guild.ch.general, [file]);
  const cover = { ...upload, is_thumbnail: true };
  const before = [guild.threads.length, state.channels.size, state.guildOf.size, state.messages.size];
  for (const invalid of [{ sticker_ids: [sticker.id, sticker.id] }, { sticker_ids: ["123"] }, { sticker_ids: sticker.id },
    { flags: MessageFlags.IS_GUILD_OFFICIAL }, { attachments: [cover] }, { attachments: [null] }, { attachments: foreign },
    { attachments: [{ ...upload, uploaded_filename: "missing" }] }]) {
    expect(post({ content: "Still invalid", ...invalid }).status).toBe(400);
  }
  parent.type = ChannelType.GUILD_MEDIA;
  expect(post({ attachments: [{ ...cover, is_spoiler: true }] }).status).toBe(400);
  expect(post({ attachments: [upload, { ...cover, id: "1" }] }).status).toBe(400);
  expect([guild.threads.length, state.channels.size, state.guildOf.size, state.messages.size]).toEqual(before);
  expect(events).toEqual([]);
});
