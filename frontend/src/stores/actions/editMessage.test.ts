import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import type { Message } from "@/discord/types";
import { request } from "@/platform/mock";
import { previewMessage } from "@/platform/mock/discord";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME, U } from "@/platform/mock/fixtures/users";
import { file, image } from "@/platform/mock/fixtures/kit";
import { patchAttachment } from "@/views/chat/message/attachmentEdits";
import * as state from "@/platform/mock/state";
import { MessageFlags } from "@/views/chat/constants";
import { emit, getMessage } from "../index";
import { editMessage } from "./messages";

const transport = vi.hoisted(() => vi.fn<typeof request>());
vi.mock("@/platform/native", () => ({ DiscordService: { request: transport }, proxied: (s: string) => s }));

const channelId = G.lounge.ch.general;
const messageId = "123456789012345679";

beforeEach(() => {
  const mock = state.createState();
  transport.mockReset().mockImplementation(request);
  vi.spyOn(state, "mockState").mockReturnValue(mock);
  emit("READY", { user: ME, guilds: [{ id: G.lounge.id, roles: [{ id: G.lounge.id, permissions: "68608" }], channels: [mock.channels.get(channelId)] }] });
});

afterEach(() => {
  emit("LOGOUT", null);
  vi.restoreAllMocks();
});

function load(message: Message) {
  state.mockState().messages.get(channelId)?.push(message);
  emit("LOAD_MESSAGES_SUCCESS", { channelId, kind: "initial", limit: 50, messages: [structuredClone(message)] });
}

test.each([true, false])("editing a reply preserves its author notification (%s) and parses the new mentions", async (notify) => {
  const target = state.mockState().messages.get(channelId)?.find((m) => m.author.id !== U.nova.id && m.author.id !== ME.id);
  assert(target);
  load(previewMessage(channelId, {
    content: "first", message_reference: { channel_id: channelId, message_id: target.id },
    allowed_mentions: notify ? undefined : { replied_user: false },
  }, messageId));
  await editMessage(channelId, messageId, `**<@${U.nova.id}>**`);
  const saved = getMessage(channelId, messageId);
  expect(saved?.mentions.map((u) => u.id)).toEqual(notify ? [target.author.id, U.nova.id] : [U.nova.id]);
  expect(saved?.referenced_message?.id).toBe(target.id);
  await editMessage(channelId, messageId, "no explicit mention");
  expect(getMessage(channelId, messageId)?.mentions.map((u) => u.id)).toEqual(notify ? [target.author.id] : []);
});

test("editing an announcement caption keeps its gallery and other components intact", async () => {
  const gallery = { type: 12, id: 82733, items: [{ media: { url: "attachment://image.png" } }] };
  const caption = { type: 10, id: 82744, content: "caption" };
  const credit = { type: 10, id: 99, content: "credit" };
  load({ ...previewMessage(channelId, { content: "", flags: MessageFlags.IS_COMPONENTS_V2 }, messageId), components: [gallery, caption, credit] });
  await editMessage(channelId, messageId, "__new caption__");
  expect(getMessage(channelId, messageId)).toMatchObject({ content: "", components: [gallery, { ...caption, content: "__new caption__" }, credit] });
  await editMessage(channelId, messageId, "");
  expect(getMessage(channelId, messageId)?.components).toEqual([gallery, credit]);
  await editMessage(channelId, messageId, "another caption");
  expect(getMessage(channelId, messageId)?.components).toEqual([gallery, { ...caption, content: "another caption" }, credit]);
});

test("file-only edits retain sibling order, metadata and hidden thumbnails without sending their URLs", async () => {
  const poster = image("poster.jpg", 270, 180, { flags: 2 });
  const photo = image("sunset.png", 800, 600, { flags: 32, description: "before" });
  const archive = file("music.zip", "https://cdn.discordapp.com/music.zip", 555, "application/zip", { description: "keep" });
  const original = { ...previewMessage(channelId, { content: "evening" }, messageId), attachments: [poster, photo, archive] };
  load(original);
  await patchAttachment(original, photo, { description: "Sunset over the bay", spoiler: true });
  expect(transport).toHaveBeenCalledExactlyOnceWith("PATCH", `/channels/${channelId}/messages/${messageId}`, null, {
    attachments: [{ id: poster.id }, { id: photo.id, description: "Sunset over the bay", is_spoiler: true }, { id: archive.id }],
  });
  const edited = getMessage(channelId, messageId);
  assert(edited);
  expect(edited.content).toBe("evening");
  expect(edited.attachments).toEqual([poster, { ...photo, description: "Sunset over the bay", flags: 40 }, archive]);
  await patchAttachment(edited, edited.attachments[1], { description: "", spoiler: false });
  const current = getMessage(channelId, messageId);
  assert(current);
  expect(current.attachments[1]).toMatchObject({ description: "", flags: 32 });
  await patchAttachment(current, archive, null);
  expect(transport).toHaveBeenLastCalledWith("PATCH", `/channels/${channelId}/messages/${messageId}`, null, { attachments: [{ id: poster.id }, { id: photo.id }] });
  expect(getMessage(channelId, messageId)?.attachments).toEqual([poster, { ...photo, description: "" }]);
});

test("an attachment cannot be changed through an old selection, after switching accounts, or by exceeding Discord’s description limit", async () => {
  const photo = image("day.jpg", 480, 320);
  const original = { ...previewMessage(channelId, { content: "Hello" }, messageId), attachments: [photo] };
  load(original);
  await expect(patchAttachment(original, photo, { description: "a".repeat(1025), spoiler: true })).rejects.toThrow();
  emit("MESSAGE_UPDATE", { channel_id: channelId, id: messageId, attachments: [{ ...photo, url: "replacement" }] });
  await expect(patchAttachment(original, photo, null)).rejects.toThrow();
  emit("READY", { user: U.nova, guilds: [] });
  load(original);
  await expect(patchAttachment(original, photo, null)).rejects.toThrow();
  expect(transport).not.toHaveBeenCalled();
});

test("a pending edit cannot modify a message after switching accounts", async () => {
  const original = previewMessage(channelId, { content: "private" }, messageId);
  emit("READY", { user: U.nova, guilds: [] });
  load(original);
  await expect(editMessage(channelId, messageId, "stale")).rejects.toThrow();
  expect(transport).not.toHaveBeenCalled();
});
