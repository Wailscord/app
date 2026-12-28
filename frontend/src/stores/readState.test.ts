import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { APIResponse } from "@/platform/types";
import { DiscordService } from "@/platform/native";
import { markMessageUnread } from "@/views/chat/message/actions";
import { emit, getChannel, getGuild, getUser, select } from "./index";
import { bulkAck, unreadChannelIds } from "./actions/channels";
import "./actions/messages";
import * as phoneModule from "@/platform/phone";
import { showPane } from "@/router/panes";
import * as rs from "./readState";

vi.mock("@/platform/native", () => ({
  DiscordService: { request: vi.fn(async () => ({ status: 200, body: { token: "t1" } })), fetchMessages: vi.fn(), gatewaySend: vi.fn(async () => undefined) },
  AppService: { setLocation: vi.fn(async () => undefined) },
  proxied: (u: string) => u,
}));

const request = vi.mocked(DiscordService.request);

const user = (id: string) => ({ id, username: id, discriminator: "0", global_name: null, avatar: null });
const id = (ms: number) => ((BigInt(ms) - 1420070400000n) << 22n).toString();
const T0 = Date.UTC(2026, 0, 1);

function ready(overrides: { muted?: boolean; channelMuted?: boolean; ackAt?: number; mentions?: number } = {}) {
  emit("READY", {
    user: user("me"),
    users: [user("other")],
    guilds: [
      {
        id: "g",
        data_mode: "full",
        joined_at: new Date(T0 - 1000).toISOString(),
        properties: { id: "g", name: "G", icon: null, owner_id: "other", features: [] },
        roles: [{ id: "g", name: "@everyone", color: 0, hoist: false, position: 0, permissions: String(1n << 10n | 1n << 16n), managed: false, mentionable: false }],
        channels: [
          { id: "c1", type: 0, guild_id: "g", last_message_id: id(T0 + 5000) },
          { id: "c2", type: 0, guild_id: "g", last_message_id: id(T0 + 1000) },
        ],
        threads: [],
        emojis: [],
        stickers: [],
      },
    ],
    merged_members: [[{ user_id: "me", roles: [], joined_at: new Date(T0 - 1000).toISOString() }]],
    private_channels: [{ id: "dm", type: 1, recipient_ids: ["other"], last_message_id: id(T0 + 3000) }],
    read_state: {
      entries: [
        { id: "c1", last_message_id: id(overrides.ackAt ?? T0), mention_count: overrides.mentions ?? 0 },
        { id: "c2", last_message_id: id(T0 + 1000), mention_count: 0 },
        { id: "dm", last_message_id: id(T0 + 3000), mention_count: 0 },
      ],
      partial: false,
    },
    user_guild_settings: {
      entries: [
        {
          guild_id: "g",
          muted: overrides.muted ?? false,
          mute_config: null,
          message_notifications: 0,
          channel_overrides: overrides.channelMuted === true ? [{ channel_id: "c1", muted: true, mute_config: null, message_notifications: 3 }] : [],
        },
      ],
      partial: false,
    },
  });
}

function incoming(ms: number, mention = true, author = "other") {
  emit("MESSAGE_CREATE", {
    id: id(T0 + ms), channel_id: "c1", guild_id: "g", author: user(author), content: "",
    mentions: mention ? [user("me")] : [], mention_roles: [], mention_everyone: false, type: 0,
  });
}

function startFailingAck() {
  request.mockImplementationOnce(() => new Promise<APIResponse>((resolve) => setTimeout(resolve, 1, { status: 500, body: {} })));
  rs.ackChannel("c1", { immediate: true });
  vi.advanceTimersByTime(0);
}

describe("read states", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    request.mockClear();
    vi.mocked(DiscordService.fetchMessages).mockReset();
  });

  afterEach(() => {
    emit("LOGOUT", null);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const history = (ms: number, flags = 0) => ({
    channel_id: "c1", guild_id: "g", author: user("other"), mentions: [], mention_roles: [], type: 0, id: id(T0 + ms), flags,
  });

  test("a cold load and older pages move NEW back to the first unread history message without an ack", () => {
    ready({ mentions: 2 });
    select("g", "c1");
    rs.channelSelected("c1");
    const state = rs.getReadState("c1");
    expect(state.oldestUnreadMessageId).toBeNull();
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", kind: "initial", limit: 2, messages: [history(5000), history(4000)] });
    expect(state.oldestUnreadMessageId).toBe(id(T0 + 4000));
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", kind: "before", limit: 4, messages: [history(3000), history(2000), history(1000, 64), history(0)] });
    expect(state).toMatchObject({ oldestUnreadMessageId: id(T0 + 2000), ackMessageId: id(T0), mentionCount: 2 });
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", kind: "around", around: id(T0 + 4000), limit: 2, messages: [history(5000), history(4000)] });
    expect(state.oldestUnreadMessageId).toBe(id(T0 + 2000));
    expect(request).not.toHaveBeenCalled();
  });

  test("NEW stays at the first unread message after older messages leave the list", () => {
    ready();
    select("g", "c1");
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", kind: "around", around: id(T0), limit: 4, messages: [history(3000), history(2000), history(1000), history(0)] });
    const state = rs.getReadState("c1");
    expect(state.oldestUnreadMessageId).toBe(id(T0 + 1000));
    emit("TRIM_MESSAGES", { channelId: "c1", start: 3, end: 4 });
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", kind: "after", limit: 2, messages: [history(4000)] });
    expect(state.oldestUnreadMessageId).toBe(id(T0 + 1000));
    rs.channelSelected("c1");
    expect(state.oldestUnreadMessageId).toBe(id(T0 + 1000));
  });

  test("NEW moves on after the user read the message it was at", () => {
    ready();
    select("g", "c1");
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", kind: "initial", limit: 50, messages: [history(1000), history(0)] });
    const state = rs.getReadState("c1");
    expect(state.oldestUnreadMessageId).toBe(id(T0 + 1000));
    state.ackMessageId = id(T0 + 1000);
    emit("MESSAGE_CREATE", history(2000));
    rs.channelSelected("c1");
    expect(state.oldestUnreadMessageId).toBe(id(T0 + 2000));
  });

  test("the authoritative page replaces a cached unread boundary, but not a newer remote read", () => {
    emit("READY", {
      user: user("me"), users: [user("other")], guilds: [],
      private_channels: [{ id: "dm", type: 1, recipient_ids: ["other"], last_message_id: id(T0 + 5000) }],
      read_state: { entries: [{ id: "dm", last_message_id: id(T0), mention_count: 1 }] },
      cached_messages: { dm: [{ ...history(5000), channel_id: "dm", guild_id: undefined }] },
    });
    select(null, "dm");
    rs.channelSelected("dm");
    const state = rs.getReadState("dm");
    expect(state.oldestUnreadMessageId).toBe(id(T0 + 5000));
    const messages = [5000, 4000, 3000, 2000].map((ms) => ({ ...history(ms), channel_id: "dm", guild_id: undefined }));
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "dm", kind: "initial", limit: 4, messages });
    expect(state.oldestUnreadMessageId).toBe(id(T0 + 2000));
    emit("MESSAGE_ACK", { channel_id: "dm", message_id: id(T0 + 5000) });
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "dm", kind: "initial", limit: 4, messages });
    expect(state).toMatchObject({ oldestUnreadMessageId: null, ackMessageId: id(T0 + 5000), mentionCount: 0 });
    expect(request).not.toHaveBeenCalled();
  });

  test("a channel is unread when its last message is newer than the ack", () => {
    ready();
    expect(rs.hasUnread("c1")).toBe(true);
    expect(rs.hasUnread("c2")).toBe(false);
    expect(rs.getGuildUnreadState("g")).toEqual({ unread: true, mentionCount: 0, highImportanceMentionCount: 0 });
  });

  test("muted channels and guilds do not light up but still count mentions", () => {
    ready({ channelMuted: true, mentions: 2 });
    expect(rs.getGuildUnreadState("g")).toEqual({ unread: false, mentionCount: 2, highImportanceMentionCount: 2 });
    ready({ muted: true });
    expect(rs.getGuildUnreadState("g").unread).toBe(false);
  });

  test("mentions and DMs increment the mention count", () => {
    ready();
    emit("MESSAGE_CREATE", { id: id(T0 + 9000), channel_id: "c2", guild_id: "g", author: user("other"), content: "", mentions: [user("me")], mention_roles: [], mention_everyone: false, type: 0 });
    expect(rs.getMentionCount("c2")).toBe(1);
    emit("MESSAGE_CREATE", { id: id(T0 + 9500), channel_id: "dm", author: user("other"), content: "", mentions: [], mention_roles: [], mention_everyone: false, type: 0 });
    expect(rs.getPrivateMentionCount()).toBe(1);
  });

  test("private replies cannot move read cursors or enter a manual ack", async () => {
    ready();
    const channel = getChannel("dm");
    if (!channel) throw new Error("Missing DM");
    const dm = { channel_id: "dm", author: user("other"), mentions: [], mention_roles: [], type: 0 };
    const previous = id(T0 + 3000);
    const target = id(T0 + 5000);
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "dm", messages: [{ ...dm, id: previous }], kind: "initial", limit: 50 });
    emit("MESSAGE_CREATE", { ...dm, id: id(T0 + 4000), flags: 192 });
    expect(rs.hasUnread("dm")).toBe(false);
    expect(getChannel("dm")?.last_message_id).toBe(previous);
    emit("MESSAGE_CREATE", { ...dm, id: target });
    emit("MESSAGE_CREATE", { ...dm, id: id(T0 + 6000), flags: 64 });
    expect(rs.getPrivateMentionCount()).toBe(1);
    expect(rs.getReadState("dm").lastMessageId).toBe(target);
    await markMessageUnread(channel, id(T0 + 6000));
    expect(request).not.toHaveBeenCalled();
    await markMessageUnread(channel, target);
    expect(request).toHaveBeenCalledExactlyOnceWith("POST", `/channels/dm/messages/${previous}/ack`, null, { manual: true, mention_count: 1 });
    rs.channelSelected("dm");
    expect(rs.getReadState("dm").oldestUnreadMessageId).toBe(target);
  });

  test("hidden conversations leave the home badge without losing the unread cursor", () => {
    ready();
    emit("MESSAGE_CREATE", { id: id(T0 + 9500), channel_id: "dm", author: user("other"), content: "", mentions: [], mention_roles: [], type: 0 });
    expect(rs.getPrivateMentionCount()).toBe(1);
    emit("CHANNEL_UPDATE", { id: "dm", flags: 1 << 26 });
    expect(rs.getPrivateMentionCount()).toBe(0);
    emit("CHANNEL_UPDATE", { id: "dm", flags: 32 });
    expect(rs.getPrivateMentionCount()).toBe(0);
    emit("CHANNEL_UPDATE", { id: "dm", flags: 0 });
    expect(rs.getPrivateMentionCount()).toBe(1);
    emit("CHANNEL_DELETE", { id: "dm" });
    expect(rs.getPrivateMentionCount()).toBe(0);
  });

  test("a failed ack restores low importance unless either batch contains a ping", async () => {
    ready();
    emit("NOTIFICATION_SETTINGS_UPDATE", { flags: 32 });
    emit("MESSAGE_ACK", { channel_id: "c1", message_id: id(T0 + 5000), flags: 9 });
    incoming(6000, false);
    expect(rs.getReadState("c1")).toMatchObject({ flags: 13, mentionCount: 1 });
    startFailingAck();
    expect(rs.getReadState("c1")).toMatchObject({ flags: 9, mentionCount: 0 });
    incoming(7000, false);
    await vi.advanceTimersByTimeAsync(1);
    expect(rs.getReadState("c1")).toMatchObject({ flags: 13, mentionCount: 2 });
    startFailingAck();
    incoming(8000);
    await vi.advanceTimersByTimeAsync(1);
    expect(rs.getReadState("c1")).toMatchObject({ flags: 9, mentionCount: 3 });
    startFailingAck();
    incoming(9000, false);
    await vi.advanceTimersByTimeAsync(1);
    expect(rs.getGuildUnreadState("g")).toMatchObject({ mentionCount: 4, highImportanceMentionCount: 4 });
  });

  test("a manual unread counts explicit mentions but not ordinary all-message traffic", async () => {
    ready();
    const channel = getChannel("c1");
    if (!channel) throw new Error("Missing channel");
    emit("NOTIFICATION_SETTINGS_UPDATE", { flags: 32 });
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", messages: [], kind: "initial", limit: 50 });
    incoming(6000, false);
    incoming(7000, false);
    incoming(8000);
    await markMessageUnread(channel, id(T0 + 7000));
    expect(request).toHaveBeenCalledWith("POST", `/channels/c1/messages/${id(T0 + 6000)}/ack`, null, { manual: true, mention_count: 1 });
    expect(rs.getGuildUnreadState("g")).toMatchObject({ mentionCount: 1, highImportanceMentionCount: 1 });
  });

  test("a phone reads the selected channel only after its list makes way", async () => {
    const phone = vi.spyOn(phoneModule, "isPhone").mockReturnValue(true);
    showPane("list");
    ready();
    select("g", "c1");
    const message = { id: id(T0 + 5000), channel_id: "c1", guild_id: "g", author: user("other"), mentions: [], mention_roles: [], type: 0 };
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", messages: [message], kind: "initial", limit: 50 });
    rs.setAtBottom("c1", true);
    expect(rs.isChatFocused()).toBe(false);
    expect(rs.hasUnread("c1")).toBe(true);
    showPane("page");
    expect(rs.isChatFocused()).toBe(true);
    expect(rs.hasUnread("c1")).toBe(false);
    phone.mockRestore();
  });

  test("a thread beside its channel is read at the bottom until its panel closes", async () => {
    ready();
    const thread = { id: id(T0 + 2000), type: 11, guild_id: "g", parent_id: "c2", last_message_id: id(T0 + 5000), thread_metadata: { archived: false } };
    emit("THREAD_CREATE", thread);
    const message = { ...history(5000), channel_id: thread.id };
    select("g", "c2");
    emit("LOAD_MESSAGES_SUCCESS", { channelId: thread.id, messages: [message], kind: "initial", limit: 50 });
    rs.setAtBottom(thread.id, true);
    expect(rs.hasUnread(thread.id)).toBe(true);
    const close = rs.openSideThread(thread.id);
    rs.setAtBottom(thread.id, false);
    rs.ackSelected();
    expect(rs.hasUnread(thread.id)).toBe(true);
    rs.setAtBottom(thread.id, true);
    expect(rs.hasUnread(thread.id)).toBe(false);
    await vi.advanceTimersByTimeAsync(rs.ACK_DEBOUNCE_MS);
    expect(request).toHaveBeenCalledExactlyOnceWith("POST", `/channels/${thread.id}/messages/${message.id}/ack`, null, expect.anything());
    rs.setWindowFocused(false);
    emit("MESSAGE_CREATE", { ...message, id: id(T0 + 6000) });
    expect(rs.hasUnread(thread.id)).toBe(true);
    rs.setWindowFocused(true);
    expect(rs.hasUnread(thread.id)).toBe(false);
    close();
    emit("MESSAGE_CREATE", { ...message, id: id(T0 + 7000) });
    expect(rs.hasUnread(thread.id)).toBe(true);
    rs.setAtBottom(thread.id, false);
  });

  test("an unfocused window reads the open channel only with the setting on and while it is visible", () => {
    const page = { visibilityState: "visible" };
    vi.stubGlobal("document", page);
    try {
      ready({ ackAt: T0 + 5000 });
      select("g", "c1");
      emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", messages: [], kind: "initial", limit: 50 });
      rs.setAtBottom("c1", true);
      rs.setWindowFocused(false);
      incoming(6000);
      expect(rs.hasUnread("c1")).toBe(true);
      rs.setAlwaysMarkRead(true);
      expect(rs.hasUnread("c1")).toBe(false);
      incoming(7000);
      expect(rs.getReadState("c1")).toMatchObject({ ackMessageId: id(T0 + 7000), mentionCount: 0 });
      page.visibilityState = "hidden";
      incoming(8000);
      expect(rs.hasUnread("c1")).toBe(true);
      page.visibilityState = "visible";
      rs.ackSelected();
      expect(rs.hasUnread("c1")).toBe(false);
      rs.setAtBottom("c1", false);
      incoming(9000);
      expect(rs.hasUnread("c1")).toBe(true);
    } finally {
      rs.setAlwaysMarkRead(false);
      rs.setWindowFocused(true);
      vi.unstubAllGlobals();
    }
  });

  test("a manual ack echo keeps the divider between messages in the same millisecond", async () => {
    ready({ ackAt: T0 + 5000 });
    const channel = getChannel("c1");
    if (!channel) throw new Error("Missing channel");
    const previous = id(T0 + 5000);
    const target = String(BigInt(previous) + 1n);
    const message = { channel_id: "c1", guild_id: "g", author: user("other"), mentions: [], mention_roles: [], type: 0 };
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", messages: [{ ...message, id: previous }], kind: "initial", limit: 50 });
    emit("MESSAGE_CREATE", { ...message, id: target });
    select("g", "c1");
    rs.setAtBottom("c1", true);
    await markMessageUnread(channel, target);
    emit("MESSAGE_ACK", { channel_id: "c1", message_id: previous, manual: true });
    rs.setAtBottom("c1", true);
    await vi.advanceTimersByTimeAsync(rs.ACK_DEBOUNCE_MS);
    expect(rs.hasUnread("c1")).toBe(true);
    expect(rs.getReadState("c1").oldestUnreadMessageId).toBe(target);
    expect(request).toHaveBeenCalledExactlyOnceWith("POST", `/channels/c1/messages/${previous}/ack`, null, { manual: true, mention_count: 0 });
  });

  test("a partial READY keeps low badges until an ack or an own message", () => {
    ready();
    emit("READY", {
      user: user("me"), guilds: [{ id: "g", data_mode: "partial" }],
      read_state: { partial: true, entries: [{ id: "c1", last_message_id: id(T0), mention_count: 5, flags: 5 }] },
    });
    expect(rs.getChannelUnreadState("c1")).toMatchObject({ mentionCount: 5, highImportanceMentionCount: 0 });
    emit("MESSAGE_ACK", { channel_id: "c1", message_id: id(T0 + 4000), mention_count: 2, manual: true });
    expect(rs.getChannelUnreadState("c1")).toMatchObject({ mentionCount: 2, highImportanceMentionCount: 2 });
    emit("MESSAGE_ACK", { channel_id: "c1", message_id: id(T0 + 5000), mention_count: 1, flags: 13 });
    incoming(6000, false, "me");
    expect(rs.getReadState("c1")).toMatchObject({ flags: 9, mentionCount: 0 });
  });

  test("own messages ack the channel locally", () => {
    ready();
    emit("MESSAGE_CREATE", { id: id(T0 + 9000), channel_id: "c1", guild_id: "g", author: user("me"), content: "", mentions: [], mention_roles: [], mention_everyone: false, type: 0 });
    expect(rs.hasUnread("c1")).toBe(false);
  });

  test.each([200, 403])("an inbox ack excludes later unread mentions and rolls back only its own interval (%i)", async (status) => {
    ready();
    incoming(6000);
    incoming(7000);
    const messages = [6000, 7000].map((ms) => ({
      id: id(T0 + ms), channel_id: "c1", guild_id: "g", author: user("other"), content: "",
      mentions: [user("me")], mention_roles: [], mention_everyone: false, type: 0,
      timestamp: new Date(T0 + ms).toISOString(), edited_timestamp: null, tts: false, attachments: [], embeds: [], pinned: false,
    }));
    request.mockResolvedValueOnce({ status, body: {} });
    expect(rs.ackThrough(messages[0], messages)).toBe(true);
    expect(rs.getReadState("c1")).toMatchObject({ ackMessageId: id(T0 + 6000), mentionCount: 1, unreadCount: 1, oldestUnreadMessageId: id(T0 + 7000) });
    expect(rs.ackThrough(messages[0], messages)).toBe(false);
    expect(rs.ackThrough({ ...messages[0], id: id(T0 + 9000) }, messages)).toBe(false);
    incoming(8000);
    await vi.advanceTimersByTimeAsync(0);
    expect(request).toHaveBeenCalledExactlyOnceWith("POST", `/channels/c1/messages/${id(T0 + 6000)}/ack`, null, expect.any(Object));
    const ok = status === 200;
    expect(rs.getReadState("c1")).toMatchObject({
      ackMessageId: ok ? id(T0 + 6000) : id(T0), mentionCount: ok ? 2 : 3, unreadCount: ok ? 2 : 3,
      oldestUnreadMessageId: id(T0 + (ok ? 7000 : 6000)),
    });
    expect(rs.hasUnread("c1")).toBe(true);
  });

  test("acks are debounced 3 s and post token, last_viewed and flags", async () => {
    ready();
    rs.ackChannel("c1");
    expect(rs.hasUnread("c1")).toBe(false);
    expect(DiscordService.request).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(rs.ACK_DEBOUNCE_MS);
    expect(DiscordService.request).toHaveBeenCalledWith("POST", `/channels/c1/messages/${id(T0 + 5000)}/ack`, null, {
      token: null,
      last_viewed: undefined,
      flags: 1,
    });
  });

  test.each([0, 403, 500])("status %i restores unread badges and allows an explicit retry", async (status) => {
    ready({ mentions: 2 });
    request.mockResolvedValueOnce({ status, body: {} });
    rs.ackChannel("c1", { immediate: true });
    expect(rs.getGuildUnreadState("g")).toEqual({ unread: false, mentionCount: 0, highImportanceMentionCount: 0 });
    await vi.advanceTimersByTimeAsync(0);
    expect(rs.getGuildUnreadState("g")).toEqual({ unread: true, mentionCount: 2, highImportanceMentionCount: 2 });
    rs.ackChannel("c1", { immediate: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(request).toHaveBeenCalledTimes(2);
    expect(rs.hasUnread("c1")).toBe(false);
  });

  test("a rejected ack restores counts without discarding later messages or mentions", async () => {
    ready({ mentions: 2 });
    incoming(6000);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    request.mockRejectedValueOnce(new Error("offline"));
    rs.ackChannel("c1");
    vi.advanceTimersByTime(0);
    incoming(7000);
    await vi.advanceTimersByTimeAsync(0);
    expect(rs.getReadState("c1")).toMatchObject({
      ackMessageId: id(T0), lastMessageId: id(T0 + 7000), oldestUnreadMessageId: id(T0 + 6000),
      unreadCount: 2, mentionCount: 4,
    });
  });

  test("a failed POST transfers its rollback to the next debounced batch", async () => {
    ready({ mentions: 2 });
    startFailingAck();
    incoming(6000, false);
    rs.ackChannel("c1");
    incoming(7000);
    rs.ackChannel("c1");
    await vi.advanceTimersByTimeAsync(rs.ACK_DEBOUNCE_MS - 1);
    expect(request).toHaveBeenCalledTimes(1);
    expect(rs.hasUnread("c1")).toBe(false);
    request.mockResolvedValueOnce({ status: 403, body: {} });
    await vi.advanceTimersByTimeAsync(1);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[1][1]).toBe(`/channels/c1/messages/${id(T0 + 7000)}/ack`);
    expect(rs.getReadState("c1")).toMatchObject({ ackMessageId: id(T0), mentionCount: 3, unreadCount: 2 });
  });

  test.each([200, 500])("an older failure cannot undo a later POST that finishes first with %i", async (status) => {
    ready({ mentions: 1 });
    startFailingAck();
    incoming(6000);
    request.mockResolvedValueOnce({ status, body: {} });
    rs.ackChannel("c1");
    await vi.advanceTimersByTimeAsync(0);
    expect(rs.getReadState("c1").ackMessageId).toBe(id(T0 + (status === 200 ? 6000 : 5000)));
    await vi.advanceTimersByTimeAsync(1);
    expect(rs.getReadState("c1")).toMatchObject(status === 200
      ? { ackMessageId: id(T0 + 6000), mentionCount: 0 }
      : { ackMessageId: id(T0), mentionCount: 2 });
  });

  test("a gateway confirmation protects just the messages it covered", async () => {
    ready({ mentions: 2 });
    startFailingAck();
    incoming(6000);
    rs.ackChannel("c1");
    emit("MESSAGE_ACK", { channel_id: "c1", message_id: id(T0 + 5000) });
    expect(rs.hasUnread("c1")).toBe(false);
    request.mockResolvedValueOnce({ status: 500, body: {} });
    await vi.advanceTimersByTimeAsync(1);
    expect(rs.getReadState("c1")).toMatchObject({ ackMessageId: id(T0 + 5000), mentionCount: 1, unreadCount: 1 });
  });

  test.each(["manual", "gateway", "own", "logout"])("%s supersedes both queued and in-flight acks", async (event) => {
    ready({ mentions: 2 });
    startFailingAck();
    incoming(6000, false);
    rs.ackChannel("c1");
    if (event === "logout") {
      emit("LOGOUT", null);
      ready({ ackAt: T0 + 7000 });
    } else if (event === "own") incoming(7000, false, "me");
    else if (event === "manual") emit("MESSAGE_ACK", { channel_id: "c1", message_id: id(T0 + 1000), manual: true, mention_count: 3 });
    else emit("MESSAGE_ACK", { channel_id: "c1", message_id: id(T0 + 7000) });
    await vi.advanceTimersByTimeAsync(rs.ACK_DEBOUNCE_MS);
    expect(request).toHaveBeenCalledTimes(1);
    expect(rs.getReadState("c1")).toMatchObject(event === "manual"
      ? { ackMessageId: id(T0 + 1000), mentionCount: 3 }
      : { ackMessageId: id(T0 + 7000), mentionCount: 0 });
  });

  test("late channels use the saved cursor for messages and pins before the first live dispatch", () => {
    ready({ ackAt: T0 + 5000 });
    emit("READY_SUPPLEMENTAL", { lazy_private_channels: [
      { id: "dm", type: 1, recipient_ids: ["other"], last_message_id: id(T0 + 3500), last_pin_timestamp: new Date(T0).toISOString() },
    ] });
    expect(rs.hasUnread("dm")).toBe(true);
    expect(rs.hasUnreadPins("dm")).toBe(true);
    emit("GUILD_CREATE", {
      id: "new", joined_at: new Date(T0).toISOString(), properties: { name: "New", owner_id: "me" },
      channels: { op: "full_sync", items: [{ id: "text", type: 0, last_message_id: id(T0 + 2000) }] },
      threads: [{ id: "post", parent_id: "text", type: 11, member: { join_timestamp: new Date(T0 + 2000).toISOString() }, last_message_id: id(T0 + 3000) }],
    });
    expect(unreadChannelIds("new")).toEqual(["text", "post"]);
    emit("PASSIVE_UPDATE_V2", { guild_id: "new", updated_channels: [{ id: "text", last_pin_timestamp: new Date(T0 + 4000).toISOString() }] });
    expect(rs.hasUnreadPins("text")).toBe(true);
    expect(rs.hasUnread("text")).toBe(true);
    expect(getChannel("text")?.last_message_id).toBe(id(T0 + 2000));
    emit("PASSIVE_UPDATE_V2", { guild_id: "new", updated_channels: [{ id: "text", last_message_id: id(T0 + 6000) }] });
    expect(getChannel("text")?.last_pin_timestamp).toBe(new Date(T0 + 4000).toISOString());
    emit("PASSIVE_UPDATE_V2", { guild_id: "new", updated_channels: [{ id: "text", last_pin_timestamp: null }] });
    expect(rs.hasUnreadPins("text")).toBe(false);
    expect(getChannel("text")?.last_pin_timestamp).toBeNull();
  });

  test("server and channel mute expiry invalidate cached unread badges without more traffic", () => {
    ready();
    const until = (ms: number) => ({ muted: true, mute_config: { end_time: new Date(Date.now() + ms).toISOString() } });
    emit("USER_GUILD_SETTINGS_UPDATE", {
      guild_id: "g", ...until(1000), channel_overrides: [{ channel_id: "c1", ...until(2000) }],
    });
    expect(rs.getGuildUnreadState("g").unread).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(rs.getGuildUnreadState("g").unread).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(rs.getGuildUnreadState("g").unread).toBe(true);
    expect(rs.getChannelUnreadState("c1").unread).toBe(true);
  });

  test("a partial reconnect retains unchanged channels and applies deletions, member roles and new cursors", () => {
    ready({ ackAt: T0 + 5000 });
    emit("GUILD_EMOJIS_UPDATE", { guild_id: "g", emojis: [{ id: "1" }, { id: "2" }] });
    emit("READY", {
      user: user("me"),
      guilds: [{
        id: "g", data_mode: "partial", properties: null, member_count: 7,
        partial_updates: {
          channels: [{ id: "c3", type: 0, name: "new" }], deleted_channel_ids: ["c2"],
          roles: [{ id: "g", permissions: "0" }, { id: "r", permissions: "1024" }],
          emojis: [{ id: "3" }], deleted_emoji_ids: ["1"],
        },
        channel_updates: [{ id: "c1", last_message_id: id(T0 + 6000) }],
      }],
      merged_members: [[{ user_id: "me", roles: ["r"] }]],
      read_state: { entries: [], partial: true },
    });
    expect(getGuild("g")).toMatchObject({ name: "G", member_count: 7, emojis: [{ id: "2" }, { id: "3" }] });
    expect(getChannel("c1")?.last_message_id).toBe(id(T0 + 6000));
    expect(getChannel("c2")).toBeUndefined();
    expect(getChannel("c3")?.guild_id).toBe("g");
    expect(unreadChannelIds("g")).toEqual(["c1"]);
    emit("PASSIVE_UPDATE_V2", { guild_id: "g", updated_members: [{ user: user("me"), roles: [] }, { user: user("late"), roles: [] }] });
    expect(getUser("late")?.username).toBe("late");
    expect(unreadChannelIds("g")).toEqual([]);
    emit("READY", { user: user("new"), guilds: [{ id: "g", data_mode: "partial" }], read_state: { entries: [], partial: true } });
    expect(getChannel("c1")).toBeUndefined();
    expect(rs.hasUnread("c1")).toBe(false);
  });

  test("synced thread mutes affect badges, replacements cancel earlier expiry and leaving cancels the badge", () => {
    ready({ ackAt: T0 + 5000 });
    const member = (ms: number) => ({
      id: "post", flags: 3, join_timestamp: new Date(T0).toISOString(), muted: true,
      mute_config: { end_time: new Date(Date.now() + ms).toISOString() },
    });
    emit("THREAD_LIST_SYNC", {
      guild_id: "g", threads: [{ id: "post", type: 11, parent_id: "c1", last_message_id: id(T0 + 8000) }],
      members: [member(1000)],
    });
    expect(rs.getGuildUnreadState("g").unread).toBe(false);
    emit("THREAD_MEMBERS_UPDATE", { id: "post", added_members: [{ ...member(2000), user_id: "me" }] });
    vi.advanceTimersByTime(1000);
    expect(rs.getChannelUnreadState("post").unread).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(rs.getGuildUnreadState("g").unread).toBe(true);
    expect(rs.getChannelUnreadState("post").unread).toBe(true);
    emit("THREAD_MEMBERS_UPDATE", { id: "post", removed_member_ids: ["me"] });
    expect(rs.getGuildUnreadState("g").unread).toBe(false);
  });

  test("mark server read covers joined threads and skips channels that lose access", async () => {
    ready({ mentions: 2 });
    const topic = { guild_id: "g", parent_id: "c1", type: 11, last_message_id: id(T0 + 5000) };
    emit("THREAD_CREATE", { ...topic, id: "thread", member: { join_timestamp: new Date(T0).toISOString() } });
    emit("THREAD_CREATE", { ...topic, id: "other" });
    emit("PASSIVE_UPDATE_V2", { guild_id: "g", updated_channels: [{ id: "c2", last_message_id: id(T0 + 7000) }] });
    const unread = unreadChannelIds("g");
    expect(unread).toEqual(["c1", "c2", "thread"]);
    emit("CHANNEL_UPDATE", { id: "c2", permission_overwrites: [{ id: "g", type: 0, allow: "0", deny: "1024" }] });
    await bulkAck(unread);
    expect(request).toHaveBeenCalledWith("POST", "/read-states/ack-bulk", null, { read_states: [
      { channel_id: "c1", message_id: id(T0 + 5000), read_state_type: 0 },
      { channel_id: "thread", message_id: id(T0 + 5000), read_state_type: 0 },
    ] });
    expect(rs.getGuildUnreadState("g")).toEqual({ unread: false, mentionCount: 0, highImportanceMentionCount: 0 });
    expect(rs.hasUnread("c2")).toBe(true);
    expect(unreadChannelIds("g")).toEqual([]);
  });

  test("a failed folder ack restores only unconfirmed channels and keeps new mentions", async () => {
    ready({ mentions: 2 });
    emit("PASSIVE_UPDATE_V2", { guild_id: "g", updated_channels: [{ id: "c2", last_message_id: id(T0 + 7000) }] });
    request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
    const saving = bulkAck(unreadChannelIds("g"));
    expect(rs.getGuildUnreadState("g")).toEqual({ unread: false, mentionCount: 0, highImportanceMentionCount: 0 });
    incoming(6000);
    emit("MESSAGE_ACK", { channel_id: "c2", message_id: id(T0 + 7000) });
    await expect(saving).rejects.toThrow("Denied");
    expect(rs.getReadState("c1")).toMatchObject({ ackMessageId: id(T0), mentionCount: 3, unreadCount: 1 });
    expect(unreadChannelIds("g")).toEqual(["c1"]);
  });

  test("a bulk failure rolls back any absorbed debounce without sending a stale POST", async () => {
    ready();
    rs.ackChannel("c1");
    incoming(6000);
    request.mockRejectedValueOnce(new Error("offline"));
    await expect(bulkAck(unreadChannelIds("g"))).rejects.toThrow("offline");
    await vi.advanceTimersByTimeAsync(rs.ACK_DEBOUNCE_MS);
    expect(request).toHaveBeenCalledTimes(1);
    expect(rs.getReadState("c1")).toMatchObject({ ackMessageId: id(T0), mentionCount: 1 });
  });

  const summary = (ms: number) => emit("PASSIVE_UPDATE_V2", { guild_id: "g", updated_channels: [{ id: "c1", last_message_id: id(T0 + ms) }] });
  const ackedIds = () => request.mock.calls.map(([, path]) => path.split("/").at(-2));

  test("messages the client learns about by loading them are read too, and a later summary changes nothing", async () => {
    ready({ ackAt: T0 + 5000 });
    select("g", "c1");
    rs.channelSelected("c1");
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", kind: "initial", limit: 50, messages: [history(8000), history(5000)] });
    expect(rs.hasUnread("c1")).toBe(true);
    rs.setAtBottom("c1", true);
    await vi.advanceTimersByTimeAsync(rs.ACK_DEBOUNCE_MS);
    expect(ackedIds()).toEqual([id(T0 + 8000)]);
    select("g", "c2");
    summary(8000);
    expect(rs.hasUnread("c1")).toBe(false);
  });

  test("a summary with newer messages for the open channel loads and reads them", async () => {
    ready({ ackAt: T0 + 5000 });
    select("g", "c1");
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", kind: "initial", limit: 50, messages: [history(5000)] });
    rs.setAtBottom("c1", true);
    vi.mocked(DiscordService.fetchMessages).mockResolvedValue({ status: 200, body: [history(9000)] });
    summary(9000);
    expect(rs.hasUnread("c1")).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(DiscordService.fetchMessages).toHaveBeenCalledExactlyOnceWith("c1", expect.objectContaining({ after: id(T0 + 5000) }));
    rs.setAtBottom("c1", true);
    await vi.advanceTimersByTimeAsync(rs.ACK_DEBOUNCE_MS);
    expect(ackedIds()).toEqual([id(T0 + 9000)]);
  });

  test("the first message of an empty open channel is loaded before it is read", async () => {
    ready({ ackAt: T0 + 5000 });
    select("g", "c1");
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", kind: "initial", limit: 50, messages: [] });
    rs.setAtBottom("c1", true);
    vi.mocked(DiscordService.fetchMessages).mockResolvedValue({ status: 200, body: [history(9000)] });
    summary(9000);
    expect(rs.hasUnread("c1")).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(DiscordService.fetchMessages).toHaveBeenCalledOnce();
    rs.setAtBottom("c1", true);
    await vi.advanceTimersByTimeAsync(rs.ACK_DEBOUNCE_MS);
    expect(ackedIds()).toEqual([id(T0 + 9000)]);
  });

  test("messages that failed to load stay unread until they load", async () => {
    ready({ ackAt: T0 + 5000 });
    select("g", "c1");
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", kind: "initial", limit: 50, messages: [history(5000)] });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(DiscordService.fetchMessages).mockResolvedValueOnce({ status: 500, body: {} });
    summary(9000);
    await vi.advanceTimersByTimeAsync(0);
    rs.setAtBottom("c1", true);
    rs.setWindowFocused(true);
    await vi.advanceTimersByTimeAsync(rs.ACK_DEBOUNCE_MS);
    expect(rs.hasUnread("c1")).toBe(true);
    expect(request).not.toHaveBeenCalled();
    vi.mocked(DiscordService.fetchMessages).mockResolvedValue({ status: 200, body: [history(9000)] });
    summary(9000);
    await vi.advanceTimersByTimeAsync(0);
    rs.setAtBottom("c1", true);
    await vi.advanceTimersByTimeAsync(rs.ACK_DEBOUNCE_MS);
    expect(ackedIds()).toEqual([id(T0 + 9000)]);
  });

  test("a channel whose last message was deleted can be read", async () => {
    ready();
    select("g", "c1");
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", kind: "initial", limit: 50, messages: [history(4000), history(0)] });
    rs.setAtBottom("c1", true);
    await vi.advanceTimersByTimeAsync(rs.ACK_DEBOUNCE_MS);
    expect(rs.hasUnread("c1")).toBe(false);
    expect(DiscordService.fetchMessages).not.toHaveBeenCalled();
  });

  test("a page of older messages doesn't count as the newest", () => {
    ready();
    select("g", "c1");
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", kind: "around", around: id(T0), limit: 2, messages: [history(7000), history(0)] });
    expect(rs.getReadState("c1").lastMessageId).toBe(id(T0 + 5000));
  });

  test("opening a channel again reads it after a failed attempt or a manual unread", async () => {
    ready();
    select("g", "c1");
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", kind: "initial", limit: 50, messages: [history(5000), history(0)] });
    request.mockResolvedValueOnce({ status: 500, body: {} });
    rs.setAtBottom("c1", true);
    await vi.advanceTimersByTimeAsync(rs.ACK_DEBOUNCE_MS);
    expect(rs.hasUnread("c1")).toBe(true);
    const reopen = () => { rs.setAtBottom("c1", false); select("g", "c2"); select("g", "c1"); rs.channelSelected("c1"); rs.setAtBottom("c1", true); };
    reopen();
    await vi.advanceTimersByTimeAsync(rs.ACK_DEBOUNCE_MS);
    expect(rs.hasUnread("c1")).toBe(false);
    emit("MESSAGE_ACK", { channel_id: "c1", message_id: id(T0), manual: true });
    rs.setAtBottom("c1", true);
    expect(rs.hasUnread("c1")).toBe(true);
    reopen();
    expect(rs.hasUnread("c1")).toBe(false);
  });

  test("a failed auto-ack restores the arriving ping and does not retry on viewport updates", async () => {
    ready({ ackAt: T0 + 5000 });
    select("g", "c1");
    emit("LOAD_MESSAGES_SUCCESS", { channelId: "c1", messages: [], kind: "initial", limit: 50 });
    rs.setAtBottom("c1", true);
    request.mockResolvedValueOnce({ status: 500, body: {} });
    incoming(6000);
    expect(rs.hasUnread("c1")).toBe(false);
    await vi.advanceTimersByTimeAsync(rs.ACK_DEBOUNCE_MS);
    rs.setAtBottom("c1", false);
    rs.setAtBottom("c1", true);
    rs.setWindowFocused(true);
    await vi.advanceTimersByTimeAsync(rs.ACK_DEBOUNCE_MS);
    expect(request).toHaveBeenCalledTimes(1);
    expect(rs.getReadState("c1")).toMatchObject({ ackMessageId: id(T0 + 5000), mentionCount: 1, unreadCount: 1, oldestUnreadMessageId: id(T0 + 6000) });
    incoming(7000);
    await vi.advanceTimersByTimeAsync(rs.ACK_DEBOUNCE_MS);
    expect(request).toHaveBeenCalledTimes(2);
    expect(rs.hasUnread("c1")).toBe(false);
  });
});
