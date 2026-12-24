import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { addHook } from "@/extensions/hooks";
import { emit, getDraft, getMessages, setDraft } from "@/stores";
import { retrySend } from "@/stores/actions/messages";
import { useChatUploads } from "@/stores/chatUploads";
import { unbase64 } from "@/utils/mediaBytes";
import { murmurhash3 } from "@/utils/murmurhash";
import { uploadFiles } from "./fileTransfer";
import { useComposerStore } from "./store";
import { submitDraft } from "./submit";

const native = vi.hoisted(() => ({
  openAttachmentInput: vi.fn(), writeAttachmentChunk: vi.fn(), cancelAttachmentInput: vi.fn(),
  uploadAttachments: vi.fn(), sendMessage: vi.fn(),
}));
vi.mock("@/platform/native", () => ({ DiscordService: native, isMock: false, proxied: (s: string) => s,
  AppService: { setLocation: vi.fn(), setBadge: vi.fn(), notify: vi.fn() } }));

const dm: Channel = { id: "105", type: ChannelType.GROUP_DM, recipient_ids: ["8", "9"] };
const id = dm.id, chunk = 1 << 20;
const user = { id: "1", username: "local", premium_type: 2 };
const tray = useComposerStore.getState;
const returned = [{ id: "0", filename: "one.bin", uploaded_filename: "key/a" }];

function ready() {
  emit("READY", { user, guilds: [], private_channels: [dm], session_id: "test", apex_experiments: {
    assignments: { 1: { 1: { assignments: [[murmurhash3("2026-09-nitro-file-upload-rollout"), 1]] } } },
  } });
}

beforeEach(() => {
  ready();
  native.openAttachmentInput.mockResolvedValue("handle");
  native.cancelAttachmentInput.mockResolvedValue(undefined);
  native.uploadAttachments.mockResolvedValue(returned);
});
afterEach(() => { emit("LOGOUT", null); vi.restoreAllMocks(); vi.resetAllMocks(); });

const first = () => new File([new Uint8Array(chunk), "end"], "one.bin");

test("one sequential input covers every file in order without ever reading the entire movie", async () => {
  const file = first(), small = new File(["tail"], "text.txt");
  const entire = vi.spyOn(file, "arrayBuffer");
  let release!: () => void, started!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const firstWrite = new Promise<void>(resolve => { started = resolve; });
  const progress: number[] = [];
  native.writeAttachmentChunk.mockImplementationOnce(() => { started(); return gate; });
  native.uploadAttachments.mockResolvedValue([...returned, { id: "1", filename: "text.txt", uploaded_filename: "key/b" }]);
  const result = uploadFiles(dm, [{ file }, { file: small, spoiler: true }], "command", {
    check() {}, signal: new AbortController().signal, advance: bytes => progress.push(bytes),
  });
  await firstWrite;
  expect(native.writeAttachmentChunk).toHaveBeenCalledOnce();
  expect(progress).toEqual([]);
  release();
  expect((await result).map(item => item.uploaded_filename)).toEqual(["key/a", "key/b"]);
  expect(entire).not.toHaveBeenCalled();
  const [, files, scope] = native.uploadAttachments.mock.calls[0];
  expect(files).toMatchObject([{ name: "one.bin", size: chunk + 3 }, { name: "text.txt", size: 4, spoiler: true }]);
  expect(files.some((f: object) => "data" in f || "path" in f || "file" in f || "local" in f)).toBe(false);
  expect(scope).toMatchObject({ account_id: user.id, session_id: "test", input: "handle", kind: "command", audience: { recipientIds: ["8", "9"] } });
  const writes = native.writeAttachmentChunk.mock.calls;
  expect(writes.map(([key, offset]) => [key, offset])).toEqual([["handle", 0], ["handle", chunk], ["handle", chunk + 3]]);
  expect(unbase64(writes[0][2]).length).toBe(chunk);
  expect(writes.slice(1).map(row => atob(row[2]))).toEqual(["end", "tail"]);
  expect(progress).toEqual([chunk, chunk + 3, chunk + 7]);
});

test.each(["cancel", "failed write", "recipients", "replacement login", "short file"])("%s stops a partial transfer before message delivery", async cause => {
  const file = first();
  if (cause === "short file") vi.spyOn(file, "slice").mockReturnValueOnce(new Blob(["x"]));
  tray().addUploads(id, [file]);
  setDraft(id, "caption");
  native.writeAttachmentChunk.mockImplementationOnce(() => {
    if (cause === "failed write") throw new Error("private");
    if (cause === "cancel") Object.values(useChatUploads.getState())[0]?.cancel?.();
    if (cause === "recipients") emit("CHANNEL_UPDATE", { ...dm, recipient_ids: ["8", "10"] });
    if (cause === "replacement login") ready();
  });
  await submitDraft(dm);
  expect(native.writeAttachmentChunk).toHaveBeenCalledTimes(cause === "short file" ? 0 : 1);
  expect(native.cancelAttachmentInput).toHaveBeenCalledWith("handle");
  expect(native.sendMessage).not.toHaveBeenCalled();
  expect(tray().uploading[id]).toBeUndefined();
  if (cause === "cancel") {
    expect(getMessages(id)).toEqual([]);
    expect(tray().uploads[id]?.[0].file).toBe(file);
    expect(getDraft(id)).toBe("caption");
  } else {
    expect(getMessages(id)).toMatchObject([{ state: "SEND_FAILED", content: "caption" }]);
    expect(getDraft(id)).toBe("");
    native.sendMessage.mockResolvedValue({ status: 200, body: { id: "201", channel_id: id, author: user, content: "caption", mentions: [] } });
    await retrySend(getMessages(id)[0]);
    expect(native.sendMessage).toHaveBeenCalledOnce();
  }
});

test("1 GB uses bounded reads even when canceled immediately, one more byte never opens a transfer", async () => {
  const file = new File(["small"], "huge.bin");
  Object.defineProperty(file, "size", { value: 1 << 30, configurable: true });
  const controller = new AbortController();
  const slice = vi.spyOn(file, "slice").mockImplementation(() => { controller.abort(); return new Blob(); });
  const options = { signal: controller.signal, check() {} };
  await expect(uploadFiles(dm, [{ file }], "message", options)).rejects.toMatchObject({ name: "AbortError" });
  expect(slice).toHaveBeenCalledExactlyOnceWith(0, chunk);
  expect(native.openAttachmentInput).toHaveBeenCalledWith("1", "test", id, 1 << 30, expect.any(AbortSignal));
  expect(native.writeAttachmentChunk).not.toHaveBeenCalled();
  Object.defineProperty(file, "size", { value: (1 << 30) + 1 });
  await expect(uploadFiles(dm, [{ file }], "message", { ...options, signal: new AbortController().signal })).rejects.toThrow(/1 GB/);
  expect(native.openAttachmentInput).toHaveBeenCalledOnce();
});

test("extensions rename files of messages but not voice messages", async () => {
  const stop = addHook("test", "upload.filename", (name, { file }) => `${file.size}-${name}`);
  const options = { check() {}, signal: new AbortController().signal };
  try {
    await uploadFiles(dm, [{ file: new File(["tail"], "a.txt"), filename: "b.txt" }], "message", options);
    await uploadFiles(dm, [{ file: new File(["tail"], "voice.ogg") }], "voice", options);
  } finally {
    stop();
  }
  expect(native.uploadAttachments.mock.calls.map(([, [sent]]) => sent.name)).toEqual(["4-b.txt", "voice.ogg"]);
});
