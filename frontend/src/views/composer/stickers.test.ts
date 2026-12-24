import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { ME, U } from "@/platform/mock/fixtures/users";
import { emit, getDraft, getMessages, getStickers, setDraft } from "@/stores";
import { setDraftTime, useScheduledMessages } from "@/stores/scheduledMessages";
import { Permissions } from "@/utils/permissions";
import { useUIState } from "@/views/uiState";
import { useComposerStore } from "./store";
import { submitDraft } from "./submit";

const service = vi.hoisted(() => ({
  sendMessage: vi.fn(), request: vi.fn(), loadFrecencySettings: vi.fn(), updateFrecencySettings: vi.fn(),
}));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const room = { id: "101", guild_id: "100", type: ChannelType.GUILD_TEXT };
const source = "200";
const user = { ...ME, premium_type: 2, perks: { active_perks_bitmask: ["8"] } };
const reply = { messageId: "77", author: U.ada, mention: false };
const write = Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES;
const queue = useScheduledMessages.getState;
const tray = useComposerStore.getState;

function ready() {
  emit("READY", { user, guilds: [
    { id: room.guild_id, name: "Chat", channels: [room], members: [{ user, roles: [] }],
      roles: [{ id: room.guild_id, permissions: String(write | Permissions.USE_EXTERNAL_STICKERS) }] },
    { id: source, name: "Art", members: [{ user, roles: [] }], stickers: [
      { id: "301", guild_id: source, name: "Wave", type: 2, format_type: 1, tags: "wave", description: null, available: true },
    ] },
  ] });
}

beforeEach(() => {
  ready();
  setDraft(room.id, "unsent text");
  useUIState.getState().setReply(room.id, reply);
  tray().addUploads(room.id, [new File(["draft"], "notes.txt")]);
  service.loadFrecencySettings.mockResolvedValue({});
  service.updateFrecencySettings.mockResolvedValue(undefined);
  service.sendMessage.mockResolvedValue({ status: 200, body: { id: "900", channel_id: room.id, author: user, content: "", mentions: [] } });
});

afterEach(() => {
  emit("LOGOUT", null);
  useUIState.setState({ replies: {} });
  vi.resetAllMocks();
});

test("only an accepted immediate sticker reply updates usage, without submitting unrelated text or files", async () => {
  const [sticker] = getStickers(source);
  const sending = submitDraft(room, { sticker });
  expect(service.sendMessage).toHaveBeenCalledExactlyOnceWith(room.id, expect.objectContaining({
    content: "", sticker_ids: [sticker.id], attachments: undefined, message_reference: expect.objectContaining({ message_id: reply.messageId }),
    allowed_mentions: expect.objectContaining({ replied_user: false }),
  }));
  expect(service.loadFrecencySettings).not.toHaveBeenCalled();
  await sending;
  await vi.waitFor(() => expect(service.updateFrecencySettings).toHaveBeenCalledExactlyOnceWith(user.id, {
    stickerFrecency: { stickers: { [sticker.id]: expect.objectContaining({ totalUses: 1 }) } },
  }));
  expect(getDraft(room.id)).toBe("unsent text");
  expect(tray().uploads[room.id]?.[0].filename).toBe("notes.txt");
  expect(useUIState.getState().replies[room.id]).toBeUndefined();
});

test.each(["rejected", "reauthenticated", "reconnected"])("a %s send does not write sticker history, and a new reply stays", async (outcome) => {
  if (outcome === "rejected") service.sendMessage.mockResolvedValueOnce({ status: 403, body: { code: 50013 } });
  const sending = submitDraft(room, { sticker: getStickers(source)[0] });
  if (outcome === "reauthenticated") emit("AUTH_SESSION_CHANGE", {});
  if (outcome === "reconnected") {
    ready();
    useUIState.getState().setReply(room.id, reply);
  }
  await expect(sending).resolves.toBe(outcome === "rejected" ? undefined : false);
  expect(service.sendMessage).toHaveBeenCalledOnce();
  expect(service.loadFrecencySettings).not.toHaveBeenCalled();
  expect(useUIState.getState().replies[room.id]).toBe(outcome === "reconnected" ? reply : undefined);
});

test.each([false, true])("permission loss, grant loss and replaced stickers block submission (scheduled: %s)", async (scheduled) => {
  const [sticker] = getStickers(source);
  const timestamp = scheduled ? new Date(Date.now() + 3_600_000).toISOString() : undefined;
  if (timestamp) setDraftTime(room.id, timestamp);
  emit("GUILD_ROLE_UPDATE", { guild_id: room.guild_id, role: { id: room.guild_id, permissions: String(write) } });
  await expect(submitDraft(room, { sticker })).resolves.toBe(false);
  emit("GUILD_ROLE_UPDATE", { guild_id: room.guild_id, role: { id: room.guild_id, permissions: String(write | Permissions.USE_EXTERNAL_STICKERS) } });
  emit("USER_UPDATE", { id: user.id, perks: { active_perks_bitmask: ["0"] } });
  await expect(submitDraft(room, { sticker })).resolves.toBe(false);
  emit("USER_UPDATE", user);
  emit("GUILD_STICKERS_UPDATE", { guild_id: source, stickers: [{ ...sticker, name: "Edited" }] });
  await expect(submitDraft(room, { sticker })).resolves.toBe(false);
  expect(service.sendMessage).not.toHaveBeenCalled();
  expect(service.request).not.toHaveBeenCalled();
  expect(service.loadFrecencySettings).not.toHaveBeenCalled();
  expect(queue().drafts.get(room.id)).toBe(timestamp);
  expect(getDraft(room.id)).toBe("unsent text");
  expect(tray().uploads[room.id]?.[0].filename).toBe("notes.txt");
  expect(useUIState.getState().replies[room.id]).toBe(reply);
});

test("queueing a sticker once neither posts nor counts it, and preserves a newer schedule and draft", async () => {
  const [sticker] = getStickers(source);
  const timestamp = new Date(Date.now() + 3_600_000).toISOString();
  const later = new Date(Date.now() + 7_200_000).toISOString();
  setDraftTime(room.id, timestamp);
  service.request.mockResolvedValueOnce({ status: 200, body: {
    user_id: user.id, scheduled_message_id: "800", send_at_timestamp: timestamp, create_args: { channel_id: room.id },
  } });
  const first = submitDraft(room, { sticker });
  const duplicate = submitDraft(room, { sticker });
  setDraftTime(room.id, later);
  setDraft(room.id, "next");
  await expect(duplicate).resolves.toBe(false);
  await expect(first).resolves.toBe(timestamp);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("POST", "/users/@me/scheduled-messages", null, expect.objectContaining({
    channel_id: room.id, content: "", scheduled_timestamp: timestamp, sticker_ids: [sticker.id], attachments: [],
    message_reference: expect.objectContaining({ message_id: reply.messageId }),
  }));
  expect(queue().records.has("800")).toBe(true);
  expect(queue().drafts.get(room.id)).toBe(later);
  expect(getDraft(room.id)).toBe("next");
  expect(tray().uploads[room.id]?.[0].filename).toBe("notes.txt");
  expect(getMessages(room.id)).toEqual([]);
  expect(service.sendMessage).not.toHaveBeenCalled();
  expect(service.loadFrecencySettings).not.toHaveBeenCalled();
});
