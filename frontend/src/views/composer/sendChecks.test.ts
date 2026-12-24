import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel, type Sticker } from "@/discord/types";
import type { SendMessageInput } from "@/platform/types";
import { emit, getChannel, getDraft, getMessages, setDraft } from "@/stores";
import { sendMessage } from "@/stores/actions/messages";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { indexStickerPacks } from "@/stores/stickerAccess";
import { slowmodeRemaining } from "@/stores/slowmode";
import { useUIState } from "@/views/uiState";
import { useSendWarning } from "./sendChecks";
import { useComposerStore } from "./store";
import { submitDraft } from "./submit";
import { textShortcut } from "./textShortcuts";
import { findTrigger } from "./autocomplete/trigger";

const { send, request } = vi.hoisted(() => ({ send: vi.fn(), request: vi.fn() }));
vi.mock("@/platform/native", () => ({
  DiscordService: { sendMessage: send, request },
  AppService: { setLocation: vi.fn(), notify: vi.fn(), setBadge: vi.fn() },
  proxied: (url: string) => url,
}));

const user = { id: "1", username: "me", global_name: null, discriminator: "0", avatar: null };
const thread: Channel = { id: "30", type: ChannelType.PUBLIC_THREAD, guild_id: "10", parent_id: "20", name: "talk", owner_id: "1", member_count: 1234,
  member: { id: "30", user_id: "1", join_timestamp: "2026-01-01T00:00:00Z", flags: 0 } } as Channel;
const dm: Channel = { id: "101", type: ChannelType.DM, recipient_ids: ["9"] };
const slow: Channel = { id: "40", type: ChannelType.GUILD_TEXT, guild_id: "11", name: "slow", rate_limit_per_user: 30 };
const text: Channel = { id: "20", type: ChannelType.GUILD_TEXT, guild_id: "10", name: "general", rate_limit_per_user: 30 };

beforeEach(() => {
  emit("READY", { user, session_id: "here", private_channels: [dm], guilds: [{
    id: "10", owner_id: "1", name: "Studio", roles: [{ id: "10", name: "@everyone", permissions: "0" }], channels: [text], threads: [thread],
    emojis: [], stickers: [], features: [], members: [{ user, user_id: "1", roles: [] }],
  }, {
    id: "11", owner_id: "9", name: "Other", roles: [{ id: "11", name: "@everyone", permissions: String(1 << 10 | 1 << 11 | 1 << 16) }], channels: [slow], threads: [],
    emojis: [], stickers: [], features: [], members: [{ user, user_id: "1", roles: [] }],
  }] });
  send.mockImplementation(async (id: string, body: SendMessageInput) => ({
    status: 200, body: { id: "201", channel_id: id, author: user, content: body.content, mentions: [], attachments: [], type: 0 },
  }));
});
afterEach(() => { emit("LOGOUT", null); send.mockReset(); request.mockReset(); });

const live = (id: string) => {
  const channel = getChannel(id);
  if (!channel) throw new Error("missing channel");
  return channel;
};
const warning = () => useSendWarning.getState().open;

test("a mass mention waits for an answer and keeps the draft when declined", async () => {
  setDraft(thread.id, "hello @everyone");
  const sending = submitDraft(live(thread.id));
  expect(warning()?.body).toContain("1,000");
  warning()?.answer(false);
  expect(await sending).toBe(false);
  expect(send).not.toHaveBeenCalled();
  expect(getDraft(thread.id)).toBe("hello @everyone");
  const again = submitDraft(live(thread.id));
  warning()?.answer(true);
  await again;
  expect(send).toHaveBeenCalledOnce();
});

test("a mention inside code or a direct message needs no answer, a leaked token does", async () => {
  setDraft(thread.id, "`@everyone`");
  await submitDraft(live(thread.id));
  setDraft(dm.id, "@everyone");
  await submitDraft(live(dm.id));
  expect(send).toHaveBeenCalledTimes(2);
  setDraft(dm.id, `mfa.${"a".repeat(24)}`);
  const sending = submitDraft(live(dm.id));
  expect(warning()).toBeDefined();
  warning()?.answer(false);
  expect(await sending).toBe(false);
});

test("the text leaves the message box at once, and a failed message stays in the chat", async () => {
  let answer: (value: unknown) => void = () => undefined;
  send.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  const reply = { messageId: "77", author: user, mention: true };
  useUIState.getState().setReply(dm.id, reply);
  setDraft(dm.id, "hello");
  const sending = submitDraft(live(dm.id));
  expect(getDraft(dm.id)).toBe("");
  expect(useUIState.getState().replies[dm.id]).toBeUndefined();
  setDraft(dm.id, "next");
  answer({ status: 500, body: {} });
  await sending;
  expect(getDraft(dm.id)).toBe("next");
  expect(getMessages(dm.id)).toEqual([expect.objectContaining({ content: "hello", state: "SEND_FAILED" })]);
});

test("the text stays if the chat never showed the message", async () => {
  setDraft(text.id, "hello");
  useRolePreviewStore.getState().byGuild.set("10", { userId: "1", roleIds: [] });
  const sending = submitDraft(live(text.id));
  await expect(sending).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
  expect(getDraft(text.id)).toBe("hello");
});

test("messages go out in the order they were written, also after one fails", async () => {
  const answers: ((value: unknown) => void)[] = [];
  send.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
  const texts = () => send.mock.calls.map(([, body]) => (body as SendMessageInput).content);
  const all = ["one", "two", "three"].map((content) => {
    setDraft(dm.id, content);
    return submitDraft(live(dm.id));
  });
  expect(getMessages(dm.id).map(({ content }) => content)).toEqual(["one", "two", "three"]);
  expect(texts()).toEqual(["one"]);
  answers[0]({ status: 500, body: {} });
  await vi.waitFor(() => expect(texts()).toEqual(["one", "two"]));
  answers[1]({ status: 200, body: { id: "202", channel_id: dm.id, author: user, content: "two", mentions: [], attachments: [], type: 0 } });
  await vi.waitFor(() => expect(texts()).toEqual(["one", "two", "three"]));
  answers[2]({ status: 500, body: {} });
  await Promise.all(all);
});

test("a failed message survives a new session and a jump to old messages, but not another account", async () => {
  let answer: (value: unknown) => void = () => undefined;
  send.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  setDraft(dm.id, "hello");
  const sending = submitDraft(live(dm.id));
  const reconnect = (me: typeof user) => emit("READY", { user: me, session_id: "again", private_channels: [dm], guilds: [] });
  reconnect(user);
  answer({ status: 500, body: {} });
  await sending;
  const failed = () => getMessages(dm.id).filter((message) => message.state === "SEND_FAILED").map(({ content }) => content);
  expect(failed()).toEqual(["hello"]);
  emit("LOAD_MESSAGES_SUCCESS", { channelId: dm.id, kind: "around", around: "150", limit: 2, messages: [{ id: "150", channel_id: dm.id, author: user, content: "old", mentions: [] }] });
  expect(failed()).toEqual(["hello"]);
  reconnect({ ...user, id: "2" });
  expect(getMessages(dm.id)).toEqual([]);
});

test("a rejected send explains itself", async () => {
  send.mockResolvedValue({ status: 403, body: { code: 240000 } });
  await sendMessage(dm.id, "hi").catch(() => {});
  const notes = () => getMessages(dm.id).filter((message) => message.author.username === "Clyde");
  expect(notes()).toHaveLength(1);
});

test("a slowmode rejection starts the wait Discord returned and holds the next message", async () => {
  send.mockResolvedValue({ status: 429, body: { code: 20016, retry_after: 12 } });
  await sendMessage(slow.id, "hi").catch(() => {});
  expect(slowmodeRemaining(live(slow.id))).toBeGreaterThan(11_000);
  setDraft(slow.id, "again");
  expect(await submitDraft(live(slow.id))).toBe(false);
  expect(send).toHaveBeenCalledOnce();
  expect(getDraft(slow.id)).toBe("again");
});

test("a sticker attached to text goes out with it and is then gone", async () => {
  const sticker: Sticker = { id: "749054660769218631", pack_id: "7", name: "Wave", description: null, tags: "wave", type: 1, format_type: 3 };
  indexStickerPacks([{ id: "7", name: "Wumpus", stickers: [sticker] }]);
  useComposerStore.getState().attachSticker(dm.id, sticker);
  setDraft(dm.id, "hi");
  await submitDraft(live(dm.id));
  expect(send.mock.lastCall?.[1]).toMatchObject({ content: "hi", sticker_ids: [sticker.id] });
  expect(useComposerStore.getState().stickers[dm.id]).toBeUndefined();
});

test("a typed replacement edits the last own message instead of sending", async () => {
  await sendMessage(dm.id, "helo wolrd");
  request.mockResolvedValue({ status: 200, body: { id: "201", channel_id: dm.id, author: user, content: "hello wolrd", type: 0, attachments: [] } });
  const shortcut = textShortcut(live(dm.id), "s/helo/hello");
  await shortcut?.();
  expect(request).toHaveBeenCalledWith("PATCH", "/channels/101/messages/201", null, expect.objectContaining({ content: "hello wolrd" }));
  expect(textShortcut(live(dm.id), "yes/no/maybe")).toBeUndefined();
});

test("free text follows @game and @time, but not inside code", () => {
  expect(findTrigger("play @game half life", 20)).toMatchObject({ type: "games", query: "half life", start: 5 });
  expect(findTrigger("@time tomorrow 5pm", 18)).toMatchObject({ type: "timestamps", query: "tomorrow 5pm" });
  expect(findTrigger("`@time 5pm", 10)).toBeNull();
  expect(findTrigger("+:hear", 6)).toMatchObject({ type: "reactions", query: "hear" });
  expect(findTrigger("ok +:hear", 9)?.type).not.toBe("reactions");
});
