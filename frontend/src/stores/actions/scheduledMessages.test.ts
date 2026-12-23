import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { uploadAttachments } from "@/platform/mock/discord";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME, U } from "@/platform/mock/fixtures/users";
import * as state from "@/platform/mock/state";
import { useComposerStore } from "@/views/composer/store";
import { submitDraft } from "@/views/composer/submit";
import { useUIState } from "@/views/uiState";
import { emit, getDraft, setDraft, storeAccess } from "../index";
import { setDraftTime, useScheduledMessages } from "../scheduledMessages";
import { createPoll } from "./creation";
import { changeScheduledMessage, createScheduledMessage, fetchScheduledMessages } from "./scheduledMessages";

const service = vi.hoisted(() => ({ request: vi.fn(), uploadAttachments: vi.fn(), sendMessage: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const queue = useScheduledMessages.getState;
const tray = useComposerStore.getState;
const channel = { id: G.lounge.ch.general, guild_id: G.lounge.id, type: 0 } as const;
const id = channel.id;
const now = Date.parse("2035-09-10T08:30:00Z");
const time = "2035-09-10T09:00:00.000Z";
const later = "2035-09-10T12:00:00.000Z";

function ready(user = ME) {
  emit("READY", { user, session_id: "schedule", guilds: [{ id: channel.guild_id, owner_id: user.id, channels: [channel] }] });
}

test.each([{ flags: 32 }, { flags: 1 << 26 }, { is_message_request: true }])("a filtered DM cannot receive a scheduled draft: %o", async (patch) => {
  emit("CHANNEL_CREATE", { id: "300", type: 1, recipient_ids: ["2"], ...patch });
  await expect(createScheduledMessage("300", time, { content: "private" })).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  expect(queue().records.size).toBe(0);
});

function queued() {
  const [record] = queue().records.values();
  assert(record);
  return record;
}

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  const mock = state.createState();
  vi.spyOn(state, "mockState").mockReturnValue(mock);
  vi.useFakeTimers({ now });
  service.request.mockImplementation(request);
  service.uploadAttachments.mockImplementation(uploadAttachments);
  ready();
});

afterEach(() => {
  emit("LOGOUT", null);
  useUIState.setState({ replies: {} });
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

test("a rejected scheduled reply retains the upload, mention policy and timestamp for retry without publishing a message", async () => {
  const target = state.mockState().messages.get(id)?.at(-1);
  assert(target);
  const reply = { messageId: target.id, author: target.author, mention: false };
  useUIState.getState().setReply(id, reply);
  setDraft(id, "@silent private caption");
  setDraftTime(id, time);
  tray().addUploads(id, [new File(["sample"], "notes.txt")]);
  service.request.mockResolvedValueOnce({ status: 400, body: { code: 640003 } });
  expect(await submitDraft(channel)).toBe(false);
  expect(queue().drafts.get(id)).toBe(time);
  expect(getDraft(id)).toBe("@silent private caption");
  expect(useUIState.getState().replies[id]).toBe(reply);
  expect(tray().uploads[id]?.[0].filename).toBe("notes.txt");
  expect(tray().uploading[id]).toBeUndefined();
  expect(await submitDraft(channel)).toBe(time);
  const record = queued();
  expect(record.message_preview).toMatchObject({ content: "private caption", flags: 4096,
    attachments: [{ filename: "notes.txt" }], referenced_message: { id: target.id } });
  expect(record.create_args).toMatchObject({ allowed_mentions: { replied_user: false } });
  await changeScheduledMessage(record, { content: "@silent **edited caption**" });
  expect(queued().message_preview).toMatchObject({
    mentions: [], referenced_message: { id: target.id }, content: "**edited caption**", flags: 4096,
    attachments: [{ filename: "notes.txt" }],
  });
  expect(queue().drafts.has(id)).toBe(false);
  expect(getDraft(id)).toBe("");
  expect(useUIState.getState().replies[id]).toBeUndefined();
  expect(tray().uploads[id]).toBeUndefined();
  expect(service.sendMessage).not.toHaveBeenCalled();
  expect(state.mockState().messages.get(id)?.at(-1)).toBe(target);
  expect(storeAccess.getMessages(id)).toEqual([]);
  expect(storeAccess.getMessage(id, record.scheduled_message_id)).toBeUndefined();
});

test("changing the time during upload never falls through to immediate delivery", async () => {
  setDraft(id, "still pending");
  setDraftTime(id, time);
  tray().addUploads(id, [new File(["sample"], "notes.txt")]);
  service.uploadAttachments.mockImplementationOnce((...args: Parameters<typeof uploadAttachments>) => {
    setDraftTime(id);
    return uploadAttachments(...args);
  });
  await submitDraft(channel);
  expect(service.sendMessage).not.toHaveBeenCalled();
  expect(service.request).not.toHaveBeenCalled();
  expect(tray().uploading[id]).toBeUndefined();
  expect(tray().uploads[id]?.[0].filename).toBe("notes.txt");
  expect(getDraft(id)).toBe("still pending");
});

test("a second submit and edits during a pending send do not duplicate or erase drafts", async () => {
  setDraft(id, "first");
  setDraftTime(id, time);
  const first = submitDraft(channel);
  const again = submitDraft(channel);
  setDraft(id, "next");
  setDraftTime(id, later);
  await Promise.all([first, again]);
  expect(queue().records.size).toBe(1);
  expect(queued().create_args.content).toBe("first");
  expect(queue().drafts.get(id)).toBe(later);
  expect(getDraft(id)).toBe("next");
});

test("a late refresh cannot undo an edit or put a sent message back in the queue", async () => {
  await createScheduledMessage(id, time, { content: "first", flags: 4 });
  const original = queued();
  const old = request("GET", "/users/@me/scheduled-messages", null, null);
  service.request.mockReturnValueOnce(new Promise((resolve) => setTimeout(() => resolve(old), 100)));
  const reading = fetchScheduledMessages();
  await changeScheduledMessage(original, { content: "@silent edited" });
  expect(queued().create_args).toMatchObject({ content: "edited", flags: 4100 });
  await expect(changeScheduledMessage(original, "send")).rejects.toThrow();
  await changeScheduledMessage(queued(), { content: "last" });
  await changeScheduledMessage(queued(), { scheduled_timestamp: later });
  expect(queued().send_at_timestamp).toBe(later);
  expect(queued().create_args.flags).toBe(4);
  const sending = changeScheduledMessage(queued(), "send");
  await expect(changeScheduledMessage(queued(), "cancel")).rejects.toThrow();
  await sending;
  await vi.advanceTimersByTimeAsync(100);
  await reading;
  expect(queue().records.size).toBe(0);
  expect(state.mockState().messages.get(id)?.at(-1)?.content).toBe("last");
});

test("unsent polls use scheduled delivery and remain cancelable after channel access is lost", async () => {
  await createPoll(id, {
    question: "Pick one", duration: 1, allowMultiSelect: false,
    answers: [{ text: "A", emoji: { id: null, name: "\u{1F604}" } }, { text: "B", emoji: { id: "123", name: "custom" } }],
  }, time);
  expect(queued().message_preview.poll).toMatchObject({
    question: { text: "Pick one" },
    answers: [
      { answer_id: 1, poll_media: { text: "A", emoji: { id: null, name: "\u{1F604}" } } },
      { answer_id: 2, poll_media: { text: "B", emoji: { id: "123", name: "" } } },
    ],
  });
  expect(storeAccess.getMessages(id)).toEqual([]);
  emit("CHANNEL_DELETE", channel);
  await expect(changeScheduledMessage(queued(), "send")).rejects.toThrow(/channel/i);
  await expect(changeScheduledMessage(queued(), { scheduled_timestamp: later })).rejects.toThrow(/channel/i);
  await changeScheduledMessage(queued(), "cancel");
  await fetchScheduledMessages();
  expect(queue().records.size).toBe(0);
});

test("pending replies cannot cross logins and draft times are restored only to their author", async () => {
  setDraftTime(id, time);
  const posting = createScheduledMessage(id, time, { content: "private" });
  const reading = fetchScheduledMessages();
  emit("LOGOUT", null);
  ready({ ...ME, id: U.kai.id });
  await expect(posting).rejects.toMatchObject({ name: "AbortError" });
  await reading;
  expect(queue().records.size).toBe(0);
  expect(queue().drafts.has(id)).toBe(false);
  await fetchScheduledMessages();
  expect(queue().records.size).toBe(0);
  expect(queue().error).toBeTruthy();
  setDraftTime(id, later);
  emit("LOGOUT", null);
  ready();
  expect(queue().drafts.get(id)).toBe(time);
  await fetchScheduledMessages();
  expect(queued().create_args.content).toBe("private");
});

test("expired times never send immediately and rescheduling respects the original creation date", async () => {
  setDraftTime(id, time);
  setDraft(id, "unsent");
  vi.setSystemTime(new Date(time));
  await expect(submitDraft(channel)).rejects.toThrow(/too soon/);
  expect(getDraft(id)).toBe("unsent");
  expect(service.sendMessage).not.toHaveBeenCalled();
  expect(service.request).not.toHaveBeenCalled();
  await createScheduledMessage(id, later, { content: "test" });
  vi.setSystemTime(new Date("2035-10-09T08:00:00Z"));
  await expect(changeScheduledMessage(queued(), { scheduled_timestamp: "2035-10-10T09:00:01.000Z" })).rejects.toThrow(/too far/);
  await changeScheduledMessage(queued(), { scheduled_timestamp: "2035-10-10T09:00:00.000Z" });
  expect(queued().send_at_timestamp).toBe("2035-10-10T09:00:00.000Z");
});
