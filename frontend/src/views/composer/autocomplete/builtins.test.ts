import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import type { SendMessageInput } from "@/platform/types";
import { emit, getDraft, getMessages, getNick, mergeSettingsLocal, setDraft } from "@/stores";
import { setDraftTime } from "@/stores/scheduledMessages";
import { Permissions as P } from "@/utils/permissions";
import { MessageFlags } from "@/views/chat/constants";
import { useUIState } from "@/views/uiState";
import { submitDraft } from "../submit";
import { builtinCommands } from "./builtins";
import { commandArguments } from "./commands";
import { queryMentions } from "./queries";
import { runBuiltin } from "./runBuiltin";

const { request, sendMessage } = vi.hoisted(() => ({ request: vi.fn(), sendMessage: vi.fn() }));
vi.mock("@/platform/native", () => ({
  DiscordService: { request, requestWithOptions: request, sendMessage },
  AppService: { setLocation: vi.fn(), notify: vi.fn(), setBadge: vi.fn() },
  proxied: (url: string) => url,
}));

const me = { id: "100000000000000001", username: "me" };
const friend = { id: "100000000000000002", username: "lena", discriminator: "0", global_name: null, avatar: null };
const other = { id: "100000000000000003", username: "other" };
const room = { id: "301", type: ChannelType.GUILD_TEXT, guild_id: "300" };
const dm = { id: "401", type: ChannelType.DM, recipient_ids: [friend.id] };
const group = { id: "402", type: ChannelType.GROUP_DM, recipient_ids: [other.id] };
const write = P.VIEW_CHANNEL | P.SEND_MESSAGES;
const threadRights = P.READ_MESSAGE_HISTORY | P.CREATE_PUBLIC_THREADS | P.SEND_MESSAGES_IN_THREADS;
const body = { name: "message", type: 3, value: "private :smile:" };
const recipient = { name: "user", type: 6, value: friend.id };

function ready(grants = 0n, private_channels: Channel[] = []) {
  emit("READY", { user: me, users: [friend, other], private_channels, guilds: [{
    id: room.guild_id, roles: [{ id: room.guild_id, permissions: String(write | grants) }],
    channels: [room], members: [{ user: me, roles: [] }, { user: friend, roles: [] }],
  }] });
  emit("LOAD_MESSAGES_SUCCESS", { channelId: room.id, kind: "initial", limit: 50, messages: [] });
}

beforeEach(() => {
  sendMessage.mockImplementation(async (id: string, input: SendMessageInput) => ({
    status: 200, body: { id: "501", channel_id: id, author: me, content: input.content, tts: input.tts, mentions: [] },
  }));
});
afterEach(() => {
  emit("LOGOUT", null);
  useUIState.setState({ replies: {}, sidePanels: {} });
  vi.resetAllMocks();
});

test("/msg finds another conversation without mixing in the sender or blocked users", () => {
  ready(0n, [dm, group]);
  const results = () => queryMentions(group, "len", 10, "recipient").users.map(({ user }) => user.id);
  expect(results()).toEqual([friend.id]);
  expect(queryMentions(group, "me", 10, "recipient").users).toEqual([]);
  emit("RELATIONSHIP_ADD", { id: friend.id, type: 2 });
  expect(results()).toEqual([]);
});

test("/msg delivers only to the selected DM and leaves both conversation drafts alone", async () => {
  ready(0n, [dm]);
  setDraft(dm.id, "unsent DM");
  setDraft(room.id, "unrelated draft");
  const [command] = builtinCommands(room, "msg");
  const args = commandArguments(command, new Map([["user", `<@${friend.id}>`], ["message", body.value]]));
  if ("message" in args) throw new Error(args.message);
  await runBuiltin(room, "msg", args.options);
  expect(sendMessage).toHaveBeenCalledExactlyOnceWith(dm.id, expect.objectContaining({ content: "private \u{1f604}", location: "private_message_command" }));
  expect(request).not.toHaveBeenCalled();
  expect(getMessages(room.id)).toEqual([]);
  expect(getDraft(room.id)).toBe("unrelated draft");
  expect(getDraft(dm.id)).toBe("unsent DM");
});

test.each([group, { ...dm, recipient_ids: [other.id] }, { ...dm, recipient_ids: [friend.id, other.id] },
  { ...dm, is_message_request: true }, { ...dm, recipients: [other] }])("rejects an incorrect DM response %# before sending", async (channel) => {
  ready();
  request.mockResolvedValue({ status: 200, body: channel });
  await expect(runBuiltin(room, "msg", [recipient, body])).rejects.toThrow(t("3XaE95"));
  expect(sendMessage).not.toHaveBeenCalled();
  expect(getMessages(room.id)).toEqual([]);
});

test("a failed DM never leaves a retry or the private text in the source channel", async () => {
  ready();
  request.mockResolvedValueOnce({ status: 200, body: dm });
  sendMessage.mockResolvedValueOnce({ status: 403, body: { code: 50007 } });
  await expect(runBuiltin(room, "msg", [recipient, body])).rejects.toThrow(t("3XaE95"));
  expect(request).toHaveBeenCalledExactlyOnceWith("POST", "/users/@me/channels", null, { recipients: [friend.id] });
  expect(sendMessage).toHaveBeenCalledExactlyOnceWith(dm.id, expect.objectContaining({ content: "private \u{1f604}" }));
  expect(getMessages(room.id)).toEqual([]);
  expect(getMessages(dm.id)).toEqual([]);
});

test.each(["logout", "block", "lose access"])("/msg is cancelled on %s while opening the DM", async (change) => {
  ready();
  request.mockResolvedValueOnce({ status: 200, body: dm });
  const sending = runBuiltin(room, "msg", [recipient, body]);
  if (change === "logout") {
    emit("LOGOUT", null);
    ready();
  } else if (change === "block") emit("RELATIONSHIP_ADD", { id: friend.id, type: 2 });
  else emit("CHANNEL_DELETE", room);
  await expect(sending).rejects.toThrow();
  expect(sendMessage).not.toHaveBeenCalled();
});

test.each(["/msg @lena secret", "@silent /msg secret", "  /MSG<@100000000000000002> secret", "/msg: lena secret", "/ban member"])(
  "never treats pasted or unavailable commands as ordinary text: %s", async (draft) => {
    ready();
    mergeSettingsLocal({ textAndImages: { useLegacyChatInput: true } });
    setDraft(room.id, draft);
    expect(builtinCommands(room, "msg")).toEqual([]);
    await expect(submitDraft(room)).rejects.toThrow(t("exOQVY"));
    expect(sendMessage).not.toHaveBeenCalled();
    expect(getDraft(room.id)).toBe(draft);
  },
);

test("TTS respects server and client permission changes, scheduled drafts and DMs", async () => {
  ready(0n, [dm]);
  await expect(runBuiltin(room, "tts", [body])).rejects.toThrow(t("IYKTTc"));
  ready(P.SEND_TTS_MESSAGES, [dm]);
  expect(builtinCommands(dm, "tts")).toEqual([]);
  setDraftTime(room.id, "2030-01-02T03:04:00.000Z");
  expect(builtinCommands(room, "tts")).toEqual([]);
  setDraftTime(room.id);
  await runBuiltin(room, "tts", [body]);
  mergeSettingsLocal({ textAndImages: { enableTtsCommand: false } });
  await expect(runBuiltin(room, "tts", [body])).rejects.toThrow(t("IYKTTc"));
  expect(sendMessage).toHaveBeenCalledExactlyOnceWith(room.id, expect.objectContaining({ tts: true, content: "private \u{1f604}" }));
});

test("text commands convert emoji, keep reply settings and enforce the final message length", async () => {
  ready();
  useUIState.getState().setReply(room.id, { messageId: "67", author: friend, mention: false });
  setDraft(room.id, "/spoiler :smile:");
  await submitDraft(room);
  expect(sendMessage).toHaveBeenCalledExactlyOnceWith(room.id, expect.objectContaining({
    content: "||\u{1f604}||", message_reference: expect.objectContaining({ message_id: "67" }), allowed_mentions: expect.objectContaining({ replied_user: false }),
  }));
  expect(getDraft(room.id)).toBe("");
  await expect(runBuiltin(room, "me", [{ ...body, value: "x".repeat(2000) }])).rejects.toThrow(/2000/);
  expect(sendMessage).toHaveBeenCalledOnce();
});

test("nickname feedback stays local and reflects the name accepted by the server", async () => {
  ready(P.CHANGE_NICKNAME);
  request.mockResolvedValueOnce({ status: 200, body: { nick: "Lynn" } });
  await runBuiltin(room, "nick", [{ name: "new_nick", type: 3, value: "Lynn" }]);
  expect(getNick(room.guild_id, me.id)).toBe("Lynn");
  expect(getMessages(room.id)).toMatchObject([{ content: t("gz+HRq", { nick: "Lynn" }), flags: MessageFlags.EPHEMERAL }]);
  expect(sendMessage).not.toHaveBeenCalled();
});

test("a thread starter is never delivered to the parent or an unrelated thread", async () => {
  ready(threadRights);
  const thread = { type: ChannelType.PUBLIC_THREAD, id: "500", parent_id: room.id, guild_id: room.guild_id };
  const args = [{ name: "name", type: 3, value: "Topic" }, body];
  request.mockResolvedValueOnce({ status: 200, body: { ...thread, id: "502", parent_id: "302" } });
  await expect(runBuiltin(room, "thread", args)).rejects.toThrow(t("IYKTTc"));
  request.mockResolvedValueOnce({ status: 200, body: thread });
  await runBuiltin(room, "thread", args);
  expect(sendMessage).toHaveBeenCalledExactlyOnceWith(thread.id, expect.objectContaining({ location: "thread_creation", content: "private \u{1f604}" }));
  expect(getMessages(room.id)).toEqual([]);
});
