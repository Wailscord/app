import { afterEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { emit, getChannel, getChannelMessages, getMessages, getThreadPreview } from "@/stores";
import { Permissions as P } from "@/utils/permissions";
import { setSpoilerAgreement } from "@/stores/channelAccess";
import { MessageFlags, MessageType } from "@/views/chat/constants";
import { latestActivity, threadCreationRights, visibleThread } from "./browser";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (url: string) => url }));

const parent = { id: "110", guild_id: "100", type: ChannelType.GUILD_TEXT };
const thread = { id: "120", guild_id: "100", parent_id: "110", type: ChannelType.PUBLIC_THREAD, last_message_id: "130" };
const recent = {
  id: "130", channel_id: "120", guild_id: "100", type: MessageType.DEFAULT, author: { id: "2" }, content: "latest",
  mentions: [], mention_roles: [], attachments: [], embeds: [],
};
const read = P.VIEW_CHANNEL | P.READ_MESSAGE_HISTORY;
const create = P.CREATE_PRIVATE_THREADS | P.CREATE_PUBLIC_THREADS;

function ready(grants = read, active: Channel = thread, user = "1") {
  emit("READY", { user: { id: user }, guilds: [{
    id: parent.guild_id, roles: [{ id: parent.guild_id, permissions: String(grants) }],
    channels: [parent], members: [{ user: { id: user }, roles: [] }], threads: [active],
  }] });
}

afterEach(() => emit("LOGOUT", null));

test("the browser orders by activity ahead of creation and treats IDs as snowflakes", () => {
  const older = { ...thread, id: "90", last_message_id: "180000000000000009" };
  const newer = { ...thread, last_message_id: "180000000000000008" };
  const empty = { ...thread, id: "150", last_message_id: null };
  expect([newer, thread, empty, older].sort(latestActivity)).toEqual([older, newer, empty, thread]);
});

test("a private-only creator can start a standalone thread but not attach one to a message", () => {
  ready(P.VIEW_CHANNEL | create);
  expect(threadCreationRights(parent)).toBe("private");
  expect(threadCreationRights(parent, true)).toBeUndefined();
  expect(visibleThread(thread, "100", "110")).toBe(true);
  emit("THREAD_UPDATE", { ...thread, thread_metadata: { archived: true } });
  expect(visibleThread(getChannel(thread.id), "100", "110")).toBe(false);
  ready(read | create);
  expect(threadCreationRights(parent)).toBe("both");
  expect(threadCreationRights(parent, true)).toBe("public");
  emit("CHANNEL_UPDATE", { ...parent, type: ChannelType.GUILD_ANNOUNCEMENT });
  expect(threadCreationRights(parent)).toBe("public");
  emit("CHANNEL_UPDATE", { ...parent, type: ChannelType.GUILD_FORUM });
  expect(threadCreationRights(parent)).toBeUndefined();
  emit("CHANNEL_DELETE", parent);
  expect(threadCreationRights(parent)).toBeUndefined();
});

test("a spoiler thread remains a navigation target but only exposes activity after consent", () => {
  ready();
  emit("THREAD_UPDATE", { ...thread, flags: 2097152 });
  expect(visibleThread(getChannel(thread.id), "100", "110")).toBe(true);
  emit("THREAD_LIST_SYNC", { guild_id: "100", threads: [{ ...thread, flags: 2097152 }], most_recent_messages: [recent] });
  expect(getThreadPreview(thread.id)).toBeUndefined();
  setSpoilerAgreement(thread.id, true);
  emit("MESSAGE_CREATE", recent);
  expect(getThreadPreview(thread.id)?.content).toBe("latest");
  setSpoilerAgreement(thread.id, false);
  expect(getThreadPreview(thread.id)).toBeUndefined();
  expect(visibleThread(getChannel(thread.id), "100", "110")).toBe(true);
  emit("THREAD_UPDATE", { ...thread, flags: 2097152, thread_metadata: { archived: true } });
  expect(visibleThread(getChannel(thread.id), "100", "110")).toBe(true);
});

test("unopened thread snippets receive edits and deletes without changing history or claiming a loaded page", () => {
  ready();
  emit("THREAD_LIST_SYNC", { guild_id: "100", threads: [thread], most_recent_messages: [recent] });
  expect(getThreadPreview(thread.id)?.content).toBe("latest");
  expect(getChannelMessages(thread.id).ready).toBe(false);
  expect(getMessages(thread.id)).toEqual([]);
  emit("MESSAGE_UPDATE", { id: "130", channel_id: "120", content: "revised" });
  expect(getThreadPreview(thread.id)?.content).toBe("revised");
  emit("MESSAGE_DELETE", { id: "130", channel_id: "120" });
  expect(getThreadPreview(thread.id)).toBeUndefined();
  emit("MESSAGE_CREATE", { ...recent, id: "135" });
  emit("MESSAGE_CREATE", { ...recent, id: "133", content: "late" });
  expect(getThreadPreview(thread.id)?.id).toBe("135");
  emit("MESSAGE_DELETE_BULK", { channel_id: "120", ids: ["133", "135"] });
  expect(getThreadPreview(thread.id)).toBeUndefined();
});

test("sync excludes stale, out-of-scope and personal replies and never falls back to older cached text", () => {
  ready();
  emit("LOAD_MESSAGES_SUCCESS", { channelId: thread.id, kind: "initial", limit: 50, messages: [recent] });
  expect(getThreadPreview(thread.id)?.content).toBe("latest");
  emit("THREAD_UPDATE", { ...thread, last_message_id: "131" });
  const current = { ...recent, id: "131" };
  const sync = { guild_id: "100", threads: [{ ...thread, last_message_id: "131" }] };
  emit("THREAD_LIST_SYNC", { ...sync, most_recent_messages: [recent, { ...current, guild_id: "200" },
    { ...current, flags: MessageFlags.EPHEMERAL }, { ...current, type: MessageType.THREAD_STARTER_MESSAGE }] });
  expect(getThreadPreview(thread.id)).toBeUndefined();
  emit("THREAD_LIST_SYNC", { ...sync, channel_ids: [], threads: [], most_recent_messages: [current] });
  expect(getThreadPreview(thread.id)).toBeUndefined();
  emit("THREAD_LIST_SYNC", { ...sync, most_recent_messages: [current] });
  expect(getThreadPreview(thread.id)?.id).toBe("131");
  emit("LOAD_MESSAGES_SUCCESS", { channelId: thread.id, kind: "initial", limit: 50, messages: [{ ...current, content: "fresh" }] });
  expect(getThreadPreview(thread.id)?.content).toBe("fresh");
  emit("MESSAGE_DELETE", current);
  expect(getThreadPreview(thread.id)).toBeUndefined();
});

test("loss of private membership removes names, member previews and cached text from the browser", () => {
  const privateThread = { ...thread, type: ChannelType.PRIVATE_THREAD, member: { user_id: "1", flags: 0, join_timestamp: "2026-02-01" } };
  ready(read, privateThread);
  emit("MESSAGE_CREATE", recent);
  expect(getThreadPreview(thread.id)?.id).toBe(recent.id);
  emit("THREAD_MEMBERS_UPDATE", { id: thread.id, member_ids_preview: ["1", "2"], member_count: 2 });
  expect(getChannel(thread.id)?.member_ids_preview).toEqual(["1", "2"]);
  emit("THREAD_MEMBERS_UPDATE", { id: thread.id, removed_member_ids: ["1"], member_count: 1 });
  expect(getChannel(thread.id)?.member_ids_preview).toEqual(["2"]);
  expect(visibleThread(getChannel(thread.id), "100", "110")).toBe(false);
  expect(getThreadPreview(thread.id)).toBeUndefined();
  emit("THREAD_MEMBERS_UPDATE", { id: thread.id, added_members: [privateThread.member] });
  expect(visibleThread(getChannel(thread.id), "100", "110")).toBe(true);
  expect(getThreadPreview(thread.id)).toBeUndefined();
});

test("revoking history purges snippets and starting a new login does not restore them", () => {
  ready();
  emit("MESSAGE_CREATE", recent);
  expect(getThreadPreview(thread.id)?.id).toBe(recent.id);
  emit("CHANNEL_UPDATE", { ...parent, permission_overwrites: [{ type: 1, id: "1", allow: "0", deny: String(P.READ_MESSAGE_HISTORY) }] });
  expect(getThreadPreview(thread.id)).toBeUndefined();
  emit("CHANNEL_UPDATE", { ...parent, permission_overwrites: [] });
  expect(getThreadPreview(thread.id)).toBeUndefined();
  emit("MESSAGE_CREATE", recent);
  expect(getThreadPreview(thread.id)?.id).toBe(recent.id);
  ready(read, thread, "3");
  expect(getThreadPreview(thread.id)).toBeUndefined();
});
