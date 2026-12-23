import { afterEach, expect, test, vi } from "vitest";
import { useComposerStore } from "@/views/composer/store";
import { ackChannel, emit, getChannel, getCurrentUserId, getDraft, getLastChannel, getMessages, getPrivateChannels, getTypingUsers, getUser, isFolderExpanded, select, setDraft, setting, toggleFolder } from "./index";
import { openPrivateChannel, startTyping } from "./actions/misc";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, proxied: (u: string) => u }));

function ready(id: string) {
  const user = { id, username: id, discriminator: "0", avatar: null, global_name: null };
  emit("READY", {
    user, guilds: [],
    private_channels: [{ id: "dm", type: 1, recipient_ids: ["other"] }],
    user_settings: { status: { customStatus: { text: id } } },
    cached_messages: { dm: [{ id: "123", channel_id: "dm", content: id, author: user }] },
  });
}

afterEach(() => {
  emit("LOGOUT", null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  request.mockReset();
});

test("logging out drops message history and restores drafts and navigation only for their author", () => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  ready("first");
  setDraft("shared", "unsent");
  toggleFolder("folder");
  select(null, "dm");
  expect(getPrivateChannels().map((c) => c.id)).toEqual(["dm"]);
  expect(getMessages("dm")[0]?.content).toBe("first");
  emit("LOGOUT", null);
  expect(getCurrentUserId()).toBeNull();
  expect(getPrivateChannels()).toEqual([]);
  expect(getMessages("dm")).toEqual([]);
  expect(setting("status", "customStatus")).toBeUndefined();
  ready("second");
  expect(getUser("first")).toBeUndefined();
  expect(getDraft("shared")).toBe("");
  expect(isFolderExpanded("folder")).toBe(false);
  expect(getLastChannel(null)).toBeUndefined();
  setDraft("shared", "different");
  emit("LOGOUT", null);
  ready("first");
  expect(getDraft("shared")).toBe("unsent");
  expect(isFolderExpanded("folder")).toBe(true);
  expect(getLastChannel(null)).toBe("dm");
});

test("no typing or read receipt from the outgoing login is posted under the next one", async () => {
  vi.useFakeTimers();
  ready("first");
  startTyping("dm");
  expect(getTypingUsers("dm")).toEqual(["first"]);
  expect(ackChannel("dm", { force: true, messageId: "123" })).toBe(true);
  emit("LOGOUT", null);
  ready("second");
  await vi.runAllTimersAsync();
  expect(request).not.toHaveBeenCalled();
  expect(getTypingUsers("dm")).toEqual([]);
});

test("a late DM creation cannot open the old conversation in the new login", async () => {
  ready("first");
  request.mockResolvedValueOnce({ status: 200, body: { id: "late", type: 1, recipient_ids: ["new"] } });
  const result = openPrivateChannel("new", false);
  emit("LOGOUT", null);
  ready("second");
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(getChannel("late")).toBeUndefined();
});

test("attachment previews are released on send or logout, including a full tray", () => {
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const file = new File(["preview"], "example.png", { type: "image/png" });
  const composer = useComposerStore.getState();
  composer.addUploads("one", [file]);
  composer.addUploads("two", Array(10).fill(file));
  const uploads = useComposerStore.getState().uploads;
  expect(uploads.two).toHaveLength(10);
  composer.clearUploads("one");
  expect(revoke).toHaveBeenCalledWith(uploads.one?.[0].preview);
  emit("LOGOUT", null);
  expect(useComposerStore.getState().uploads).toEqual({});
  for (const upload of uploads.two ?? []) expect(revoke).toHaveBeenCalledWith(upload.preview);
  expect(revoke).toHaveBeenCalledTimes(11);
});
