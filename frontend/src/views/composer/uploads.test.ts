import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import type { SendMessageInput } from "@/platform/types";
import { emit, getDraft, getMessages, setDraft } from "@/stores";
import { deleteFailedMessage, retrySend, sendMessage } from "@/stores/actions/messages";
import { useChatUploads } from "@/stores/chatUploads";
import { slowmodeRemaining } from "@/stores/slowmode";
import { UploadRefused } from "@/platform/uploadRefused";
import { useUIState } from "@/views/uiState";
import { useComposerStore } from "./store";
import { pasteLongText } from "./content";
import { draftFileAction, sendDroppedFiles, sendRecording, submitDraft } from "./submit";

const { upload, send } = vi.hoisted(() => ({ upload: vi.fn(), send: vi.fn() }));
vi.mock("@/platform/native", () => ({
  DiscordService: { uploadAttachments: upload, sendMessage: send },
  AppService: { setLocation: vi.fn(), notify: vi.fn(), setBadge: vi.fn() },
  proxied: (url: string) => url,
}));

const shown = vi.hoisted(() => vi.fn());
vi.mock("./uploadErrors", async (original) => ({ ...await original<object>(), openUploadError: shown }));
const problem = () => shown.mock.lastCall?.[0].help;

const dm: Channel = { id: "101", type: ChannelType.DM, recipient_ids: ["9"] };
const user = { id: "1", username: "me", global_name: null, discriminator: "0", avatar: null };
const reply = { messageId: "77", author: { ...user, id: "9", username: "recipient" }, mention: false };
const file = new File(["test"], "image.png", { type: "image/png" });
const uploaded = [{ id: "0", filename: "image.png", uploaded_filename: "slot/image.png" }];
const tray = useComposerStore.getState;

function ready() {
  emit("READY", { user, session_id: "here", private_channels: [dm], guilds: [] });
}

beforeEach(() => {
  ready();
  upload.mockResolvedValue(uploaded);
  send.mockImplementation(async (id: string, body: SendMessageInput) => ({
    status: 200, body: { id: "201", channel_id: id, author: user, content: body.content, mentions: [] },
  }));
});

afterEach(() => {
  emit("LOGOUT", null);
  useUIState.setState({ replies: {} });
  vi.restoreAllMocks();
  upload.mockReset();
  send.mockReset();
});

test("an invalid batch never truncates the selection or changes the existing tray, text or reply", () => {
  setDraft(dm.id, "unsent");
  useUIState.getState().setReply(dm.id, reply);
  tray().addUploads(dm.id, [file]);
  const original = tray().uploads[dm.id];
  const preview = vi.spyOn(URL, "createObjectURL");
  const large = new File(["x"], "large.txt");
  Object.defineProperty(large, "size", { value: 10 * 1024 * 1024 + 1 });
  tray().addUploads(dm.id, Array(10).fill(file), 10);
  expect(problem()).toContain("10 files");
  tray().addUploads(dm.id, [file, new File([], "empty.txt")], 10);
  expect(problem()).toMatch(/empty/);
  tray().addUploads(dm.id, [file, large], 10);
  expect(problem()).toContain("10 MB");
  expect(preview).not.toHaveBeenCalled();
  expect(tray().uploads[dm.id]).toBe(original);
  expect(getDraft(dm.id)).toBe("unsent");
  expect(useUIState.getState().replies[dm.id]).toBe(reply);
});

test.each([
  ["menu", " raw <@23556789876543210> **bold** \n", "message.txt", " raw <@23556789876543210> **bold** \n", ""],
  ["menu", "First\n```ts\n  const n = 1;\n```\nLast", "message.ts", "  const n = 1;\n", "First\n\nLast"],
  ["menu", "```ts\na``` and ```go\nb```", "message.go", "b", "```ts\na``` and "],
  ["menu", "```../bin\na```", "message.txt", "```../bin\na```", ""],
  ["menu", "```\nuntagged```", "message.txt", "```\nuntagged```", ""],
  ["limit", "preview ```ts\nlet a;```", "message.txt", "preview ```ts\nlet a;```", ""],
] as const)("%s: %s attaches only the reviewed text without sending", async (source, value, filename, content, caption) => {
  setDraft(dm.id, value);
  useUIState.getState().setReply(dm.id, reply);
  tray().addUploads(dm.id, [file]);
  const previous = tray().uploads[dm.id]?.[0];
  draftFileAction(dm, source)?.();
  const files = tray().uploads[dm.id];
  expect.assert(files);
  expect(files[0]).toBe(previous);
  expect(files[1]).toMatchObject({ filename, spoiler: false });
  expect.assert(files[1].file);
  expect(files[1].file.type).toBe("text/plain");
  expect(await files[1].file.text()).toBe(content);
  expect(getDraft(dm.id)).toBe(caption);
  expect(useUIState.getState().replies[dm.id]).toBe(reply);
  expect(upload).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

test("file conversion cannot consume an edited draft, replacement login, or a now-blocked DM", () => {
  expect(draftFileAction(dm, "menu")).toBeUndefined();
  setDraft(dm.id, "my draft");
  const old = draftFileAction(dm, "limit");
  expect.assert(old);
  setDraft(dm.id, "changed");
  old();
  expect(getDraft(dm.id)).toBe("changed");
  expect(tray().uploads[dm.id]).toBeUndefined();
  ready();
  setDraft(dm.id, "my draft");
  old();
  expect(getDraft(dm.id)).toBe("my draft");
  expect(tray().uploads[dm.id]).toBeUndefined();
  const current = draftFileAction(dm, "menu");
  expect.assert(current);
  emit("RELATIONSHIP_ADD", { id: "9", type: 2, user: reply.author });
  current();
  expect(getDraft(dm.id)).toBe("my draft");
  expect(tray().uploadIssues[dm.id]?.retry).toBe(false);
  expect(tray().uploads[dm.id]).toBeUndefined();
});

test("an empty code file or full tray leaves all text intact", () => {
  const value = "before ```js\n``` after";
  setDraft(dm.id, value);
  draftFileAction(dm, "menu")?.();
  expect(problem()).toMatch(/empty/);
  expect(getDraft(dm.id)).toBe(value);
  tray().addUploads(dm.id, Array(10).fill(file));
  const before = tray().uploads[dm.id];
  draftFileAction(dm, "limit")?.();
  expect(tray().uploads[dm.id]).toBe(before);
  expect(problem()).toContain("10 files");
  expect(getDraft(dm.id)).toBe(value);
});

test("clipboard threshold is independent of draft length and preserves the exact pasted bytes", async () => {
  setDraft(dm.id, "existing caption");
  const text = "```md\r\n".padEnd(4000, "x");
  const add = (files: File[]) => tray().addUploads(dm.id, files, 10);
  expect(pasteLongText(text, add)).toBe(false);
  expect(tray().uploads[dm.id]).toBeUndefined();
  expect(pasteLongText(text + "!", add)).toBe(true);
  const attachment = tray().uploads[dm.id]?.[0];
  expect.assert(attachment);
  expect(attachment.filename).toBe("message.txt");
  expect.assert(attachment.file);
  expect(await attachment.file.text()).toBe(text + "!");
  expect(getDraft(dm.id)).toBe("existing caption");
  expect(send).not.toHaveBeenCalled();
});

const chatUploads = () => Object.values(useChatUploads.getState()).filter((item) => item != null);

function pendingUpload() {
  let finish!: (value: typeof uploaded) => void;
  upload.mockImplementationOnce((...args: unknown[]) => new Promise((resolve, reject) => {
    finish = resolve;
    const signal = args[3] as AbortSignal;
    signal.addEventListener("abort", () => reject(signal.reason as Error));
  }));
  return { finish: () => finish(uploaded) };
}

test("sending files empties the box at once and shows the message until the upload is done", async () => {
  const transfer = pendingUpload();
  setDraft(dm.id, "caption");
  useUIState.getState().setReply(dm.id, reply);
  tray().addUploads(dm.id, [file]);
  const sending = submitDraft(dm);
  expect(getDraft(dm.id)).toBe("");
  expect(tray().uploads[dm.id]).toBeUndefined();
  expect(useUIState.getState().replies[dm.id]).toBeUndefined();
  const [message] = getMessages(dm.id);
  expect(message).toMatchObject({ state: "SENDING", content: "caption", type: 19 });
  expect(useChatUploads.getState()[message.id]).toMatchObject({ filenames: ["image.png"], totalBytes: file.size });
  await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce());
  expect(send).not.toHaveBeenCalled();
  transfer.finish();
  await sending;
  expect(send).toHaveBeenCalledExactlyOnceWith(dm.id, expect.objectContaining({ nonce: message.id, content: "caption", attachments: uploaded }));
  expect(getMessages(dm.id).map((m) => [m.id, m.state])).toEqual([["201", undefined]]);
  expect(chatUploads()).toEqual([]);
});

test("canceling an upload puts text, files and reply back, but never over something newer", async () => {
  const answer = { ...reply, messageId: "88" };
  for (const newer of ["nothing", "text", "reply", "logout"]) {
    pendingUpload();
    setDraft(dm.id, "caption");
    useUIState.getState().setReply(dm.id, reply);
    tray().addUploads(dm.id, [file]);
    const sending = submitDraft(dm);
    if (newer === "text") setDraft(dm.id, "newer");
    if (newer === "reply") useUIState.getState().setReply(dm.id, answer);
    await vi.waitFor(() => expect(upload).toHaveBeenCalled());
    chatUploads()[0].cancel?.();
    if (newer === "logout") emit("LOGOUT", null);
    await sending;
    const restored = newer === "nothing";
    expect(getMessages(dm.id)).toEqual([]);
    expect(chatUploads()).toEqual([]);
    expect(getDraft(dm.id)).toBe(restored ? "caption" : newer === "text" ? "newer" : "");
    expect(tray().uploads[dm.id]?.map((item) => item.file)).toEqual(restored ? [file] : undefined);
    if (newer !== "logout") expect(useUIState.getState().replies[dm.id]).toBe(restored ? reply : newer === "reply" ? answer : undefined);
    tray().clearUploads(dm.id);
    setDraft(dm.id, "");
    useUIState.setState({ replies: {} });
    upload.mockClear();
  }
  expect(send).not.toHaveBeenCalled();
});

test("a slow upload holds up neither later text nor another upload", async () => {
  const slow = pendingUpload();
  const submit = (text: string, files: File[] = []) => {
    setDraft(dm.id, text);
    tray().addUploads(dm.id, files);
    return submitDraft(dm);
  };
  const first = submit("slow", [file]);
  await submit("text");
  await submit("fast", [new File(["b"], "b.txt")]);
  expect(send.mock.calls.map(([, body]) => body.content)).toEqual(["text", "fast"]);
  slow.finish();
  await first;
  expect(send.mock.calls.map(([, body]) => body.content)).toEqual(["text", "fast", "slow"]);
});

test("a reconnect during an upload keeps the message with its files for a retry", async () => {
  pendingUpload();
  setDraft(dm.id, "caption");
  tray().addUploads(dm.id, [file]);
  const sending = submitDraft(dm);
  await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce());
  ready();
  await sending;
  const [failed] = getMessages(dm.id);
  expect(failed).toMatchObject({ state: "SEND_FAILED", content: "caption" });
  await retrySend(failed);
  expect(send).toHaveBeenCalledExactlyOnceWith(dm.id, expect.objectContaining({ nonce: failed.id, content: "caption", attachments: uploaded }));
});

const forum = { id: "300", type: ChannelType.GUILD_TEXT, guild_id: "200", rate_limit_per_user: 60 };
const post: Channel = { id: "301", type: ChannelType.PUBLIC_THREAD, guild_id: "200", parent_id: "300", rate_limit_per_user: 60 };
const joinServer = (channels: Channel[] = [forum]) => emit("READY", { user, session_id: "here", guilds: [{ id: "200", channels,
  roles: [{ id: "200", permissions: String(1n << 10n | 1n << 11n | 1n << 15n | 1n << 16n | 1n << 38n) }], members: [{ user, roles: [] }] }] });

test("a reconnect that doesn't list the thread keeps the unsent message and its files", async () => {
  joinServer();
  emit("THREAD_CREATE", post);
  pendingUpload();
  setDraft(post.id, "caption");
  tray().addUploads(post.id, [file]);
  const sending = submitDraft(post);
  await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce());
  emit("CONNECTION_CLOSED", null);
  joinServer();
  await sending;
  expect(getMessages(post.id)).toMatchObject([{ state: "SEND_FAILED", content: "caption" }]);
  emit("THREAD_CREATE", post);
  await retrySend(getMessages(post.id)[0]);
  expect(send).toHaveBeenCalledExactlyOnceWith(post.id, expect.objectContaining({ content: "caption", attachments: uploaded }));
  expect(chatUploads()).toEqual([]);
});

test("slowmode runs during an upload but ends when the message isn't sent", async () => {
  joinServer();
  const transfer = pendingUpload();
  send.mockResolvedValueOnce({ status: 500, body: {} });
  tray().addUploads(forum.id, [file]);
  const sending = submitDraft(forum);
  expect(slowmodeRemaining(forum)).toBeGreaterThan(0);
  await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce());
  transfer.finish();
  await sending;
  expect(slowmodeRemaining(forum)).toBe(0);
  await retrySend(getMessages(forum.id)[0]);
  expect(upload).toHaveBeenCalledOnce();
  expect(slowmodeRemaining(forum)).toBeGreaterThan(0);
});

test("leaving the server stops its uploads", async () => {
  joinServer();
  pendingUpload();
  tray().addUploads(forum.id, [file]);
  const sending = submitDraft(forum);
  await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce());
  emit("GUILD_DELETE", { id: "200", unavailable: true });
  expect(chatUploads()).toHaveLength(1);
  emit("GUILD_DELETE", { id: "200" });
  await sending;
  expect(chatUploads()).toEqual([]);
  expect(send).not.toHaveBeenCalled();
});

test("a refused file explains why and stays in the chat, a dropped file is sent without the tray", async () => {
  upload.mockRejectedValueOnce(new UploadRefused(40005));
  setDraft(dm.id, "keep");
  tray().addUploads(dm.id, [file]);
  const kept = tray().uploads[dm.id];
  await sendDroppedFiles(dm.id, [file]);
  expect(shown).toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  const [failed] = getMessages(dm.id);
  expect(failed.state).toBe("SEND_FAILED");
  deleteFailedMessage(failed);
  expect(chatUploads()).toEqual([]);
  await sendDroppedFiles(dm.id, [file]);
  expect(send).toHaveBeenCalledExactlyOnceWith(dm.id, expect.objectContaining({ content: "", attachments: uploaded }));
  expect(tray().uploads[dm.id]).toBe(kept);
  expect(getDraft(dm.id)).toBe("keep");
});

test("read, upload and incomplete upload failures keep the edited files, text and reply until a retry works", async () => {
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  vi.spyOn(file, "arrayBuffer").mockRejectedValueOnce(new Error("unreadable"));
  upload.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([]);
  setDraft(dm.id, "caption");
  useUIState.getState().setReply(dm.id, reply);
  tray().addUploads(dm.id, [file]);
  const image = tray().uploads[dm.id]?.[0];
  expect.assert(image);
  tray().updateUpload(dm.id, image.id, { filename: "test.png", description: "drawing", spoiler: true });
  await submitDraft(dm);
  setDraft(dm.id, "next");
  for (let i = 0; i < 3; i++) {
    const [failed] = getMessages(dm.id);
    expect(failed).toMatchObject({ state: "SEND_FAILED", content: "caption" });
    expect(send).not.toHaveBeenCalled();
    expect(chatUploads()).toHaveLength(1);
    await retrySend(failed);
  }
  expect(upload).toHaveBeenLastCalledWith(dm.id, [{ name: "test.png", description: "drawing", spoiler: true, contentType: "image/png", data: "dGVzdA==" }],
    expect.objectContaining({ kind: "message", account_id: user.id, session_id: "here", audience: { type: 1, recipientIds: ["9"] } }), expect.any(AbortSignal));
  expect(send.mock.calls[0][1]).toMatchObject({ content: "caption", message_reference: { message_id: "77" }, allowed_mentions: { replied_user: false }, attachments: uploaded });
  expect(getDraft(dm.id)).toBe("next");
  expect(chatUploads()).toEqual([]);
  expect(tray().uploads[dm.id]).toBeUndefined();
  expect(revoke).toHaveBeenCalledExactlyOnceWith(image.preview);
});

test("a second submit cannot duplicate a pending upload or erase a newer draft in either channel", async () => {
  setDraft(dm.id, "first");
  useUIState.getState().setReply(dm.id, reply);
  tray().addUploads(dm.id, [file]);
  const next = new File(["new"], "next.txt");
  const nextReply = { messageId: "88", author: reply.author, mention: true };
  upload.mockImplementationOnce(async () => {
    await submitDraft(dm);
    tray().addUploads(dm.id, [next]);
    tray().addUploads("102", [file]);
    setDraft("102", "another channel");
    setDraft(dm.id, "next");
    useUIState.getState().setReply(dm.id, nextReply);
    return uploaded;
  });
  await submitDraft(dm);
  expect(upload).toHaveBeenCalledOnce();
  expect(send).toHaveBeenCalledExactlyOnceWith(dm.id, expect.objectContaining({ content: "first", message_reference: expect.objectContaining({ message_id: "77" }) }));
  expect(tray().uploads[dm.id]?.map((u) => u.file)).toEqual([next]);
  expect(useUIState.getState().replies[dm.id]).toBe(nextReply);
  expect(getDraft(dm.id)).toBe("next");
  expect(getDraft("102")).toBe("another channel");
  expect(tray().uploads["102"]?.[0].file).toBe(file);
});

test("a deleted message or a logout stops an outstanding upload even if the same account signs back in", async () => {
  for (const action of ["delete", "logout"]) {
    tray().addUploads(dm.id, [file]);
    const pending = submitDraft(dm);
    if (action === "delete") {
      deleteFailedMessage(getMessages(dm.id)[0]);
    } else {
      emit("LOGOUT", null);
      ready();
      setDraft(dm.id, "fresh");
    }
    await pending;
    expect(send).not.toHaveBeenCalled();
    expect(chatUploads()).toEqual([]);
    expect(getMessages(dm.id)).toEqual([]);
  }
  expect(getDraft(dm.id)).toBe("fresh");
});

test("an attachment-only reply retries failed HTTP and transport sends with the same upload, nonce and mention policy", async () => {
  send.mockResolvedValueOnce({ status: 403, body: { code: 50013 } }).mockRejectedValueOnce(new Error("offline"));
  setDraft(dm.id, "@silent");
  useUIState.getState().setReply(dm.id, reply);
  tray().addUploads(dm.id, [file]);
  await submitDraft(dm);
  const [failed] = getMessages(dm.id);
  expect(failed).toMatchObject({ state: "SEND_FAILED", failureCode: 50013, content: "", flags: 4096 });
  expect(getMessages(dm.id)[1]).toMatchObject({ content: "You don't have permission to do that here.", author: { username: "Clyde" }, flags: 64 });
  const original = structuredClone(send.mock.calls[0][1]);
  expect(original).toMatchObject({ attachments: uploaded, allowed_mentions: { replied_user: false }, message_reference: { message_id: "77" }, nonce: failed.id });
  await expect(retrySend(failed)).rejects.toThrow("offline");
  const again = getMessages(dm.id).find((m) => m.id === failed.id);
  expect.assert(again);
  const retry = retrySend(again);
  await expect(retrySend(again)).resolves.toBeNull();
  await retry;
  expect(upload).toHaveBeenCalledOnce();
  expect(send.mock.calls.map((call) => call[1])).toEqual([original, original, original]);
  const sent = getMessages(dm.id).filter((m) => m.author.username === user.username);
  expect(sent.map((m) => m.id)).toEqual(["201"]);
  expect(sent[0].pendingSend).toBeUndefined();
  await expect(retrySend(again)).resolves.toBeNull();
});

const recording = {
  file: new File(["test"], "voice-message.webm", { type: "audio/webm" }),
  duration_secs: 1.25, waveform: "AGT/",
};
const voiceSlot = { id: "0", filename: recording.file.name, uploaded_filename: "slot/voice-message.webm", original_content_type: recording.file.type };

test("voice messages honor the reply and mention choice without consuming the text draft or tray", async () => {
  tray().addUploads(dm.id, [file]);
  setDraft(dm.id, "draft");
  useUIState.getState().setReply(dm.id, reply);
  upload.mockResolvedValueOnce([voiceSlot]);
  await sendRecording(dm.id, recording, "555", new AbortController().signal);
  expect(upload).toHaveBeenCalledWith(dm.id, [{ name: recording.file.name, contentType: "audio/webm", data: "dGVzdA==" }],
    expect.objectContaining({ kind: "voice" }), expect.any(AbortSignal));
  const [, body] = send.mock.calls[0];
  expect(body).toMatchObject({ content: "", flags: 8192, nonce: "555" });
  expect(body.attachments).toEqual([{ ...voiceSlot, duration_secs: 1.25, waveform: "AGT/" }]);
  expect(body.message_reference).toEqual({ channel_id: dm.id, message_id: "77" });
  expect(body.allowed_mentions).toMatchObject({ replied_user: false });
  expect(getDraft(dm.id)).toBe("draft");
  expect(tray().uploads[dm.id]?.[0].file).toBe(file);
  expect(useUIState.getState().replies[dm.id]).toBeUndefined();
});

test("changing a reply during upload cancels the voice send and preserves the new target", async () => {
  upload.mockImplementationOnce(async () => {
    useUIState.getState().setReply(dm.id, reply);
    return [voiceSlot];
  });
  await expect(sendRecording(dm.id, recording, "5", new AbortController().signal)).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
  expect(useUIState.getState().replies[dm.id]).toBe(reply);
});

test("cancel or a new DM block during voice upload prevents sending", async () => {
  const controller = new AbortController();
  upload.mockImplementationOnce(async () => { controller.abort(); return [voiceSlot]; });
  await expect(sendRecording(dm.id, recording, "1", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  upload.mockImplementationOnce(async () => {
    emit("RELATIONSHIP_ADD", { id: "9", type: 2, user: { ...user, id: "9" } });
    return [voiceSlot];
  });
  await expect(sendRecording(dm.id, recording, "2", new AbortController().signal)).rejects.toThrow(/blocked/i);
  expect(send).not.toHaveBeenCalled();
});

test("voice permission is checked separately from attachment permission", async () => {
  const room = { id: "201", type: ChannelType.GUILD_TEXT, guild_id: "200" };
  emit("READY", { user, session_id: "here", guilds: [{ id: "200", channels: [room], roles: [{ id: "200", permissions: "35840" }], members: [{ user, roles: [] }] }] });
  await expect(sendRecording(room.id, recording, "3", new AbortController().signal)).rejects.toThrow(/voice messages/i);
  expect(upload).not.toHaveBeenCalled();
});

test("deleted and logged-out sends cannot be retried from stale menus", async () => {
  send.mockResolvedValue({ status: 0, body: { message: "offline" } });
  await sendMessage(dm.id, "", { attachments: uploaded });
  const [removed] = getMessages(dm.id);
  deleteFailedMessage(removed);
  await expect(retrySend(removed)).resolves.toBeNull();
  await sendMessage(dm.id, "", { attachments: uploaded });
  const [failed] = getMessages(dm.id);
  emit("LOGOUT", null);
  ready();
  await expect(retrySend(failed)).resolves.toBeNull();
  expect(send).toHaveBeenCalledTimes(2);
});
