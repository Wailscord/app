import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import type { MenuEntry } from "@/components/common";
import { ChannelType } from "@/discord/types";
import { beginTabs, useChannelTabs } from "@/router/channelTabs";
import { ChannelFlags, emit, getChannel, getChannelOverrides, getMessage, getReadState, GuildFlags, hasUnread } from "@/stores";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { idFromTimestamp } from "@/utils/snowflake";
import { markMessageUnread } from "@/views/chat/message/actions";
import { ChannelListActions, useChannelListActions } from "./channelListActions";
import { useOpenInNewTab } from "./openInNewTab";

const { request, report } = vi.hoisted(() => ({ request: vi.fn(), report: vi.fn<(task: Promise<void>) => void>() }));
vi.mock("@/platform/native", () => ({ DiscordService: { request }, proxied: (url: string) => url }));
vi.mock("./notifications", () => ({ report }));

const now = Date.UTC(2026, 9, 1);
const latest = idFromTimestamp(now);
const guild = "100", category = "101", room = "102", thread = "103", dm = "104";
const enabled = GuildFlags.OPT_IN_CHANNELS_ON;
const selected = ChannelFlags.OPT_IN_ENABLED;
const pinned = selected | ChannelFlags.FAVORITED | ChannelFlags.UNREADS_ONLY_MENTIONS;
const settingsPath = `/users/@me/guilds/${guild}/settings`;

function settings(parent: number, child: number, flags: number = enabled) {
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: guild, flags, channel_overrides: [
    { channel_id: category, flags: parent }, { channel_id: room, flags: child },
  ] });
}

function ready(bucket = 1, account = "1", tabs = 0) {
  const permissions = Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY;
  emit("READY", {
    user: { id: account }, session_id: "local", auth_session_id_hash: "owner", guilds: [{
      id: guild, features: ["COMMUNITY"], joined_at: "2025-01-01", roles: [{ id: guild, permissions: String(permissions) }],
      members: [{ user_id: account, roles: [] }], channels: [
        { id: category, guild_id: guild, type: ChannelType.GUILD_CATEGORY },
        { id: room, guild_id: guild, type: ChannelType.GUILD_TEXT, parent_id: category, last_message_id: latest },
      ], threads: [{ id: thread, guild_id: guild, type: ChannelType.PUBLIC_THREAD, parent_id: room, last_message_id: latest }],
    }], private_channels: [{ id: dm, type: ChannelType.DM, recipient_ids: ["9"], last_message_id: latest }],
    read_state: { entries: [room, thread, dm].map((id) => ({ id, last_message_id: latest, mention_count: 0 })) },
    apex_experiments: { assignments: { 1: { [account]: { assignments: [
      [murmurhash3("2026-08-mark-channel-unread"), bucket], [murmurhash3("2026-12-desktop-channel-tabs"), tabs],
    ] } } } },
  });
  settings(0, 0);
}

function menu(id = room) {
  let entries: ChannelListActions = {};
  function Probe() {
    entries = useChannelListActions(getChannel(id));
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return entries;
}

async function choose(entry: MenuEntry | undefined) {
  assert(entry?.type === "item" && entry.action);
  report.mockClear();
  entry.action();
  await report.mock.lastCall?.[0];
}

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(now);
  request.mockReset().mockResolvedValue({ status: 204 });
  ready();
});
afterEach(() => { emit("LOGOUT", null); vi.restoreAllMocks(); });

test("a detached tab menu cannot open a replacement channel or bypass revoked access", async () => {
  ready(1, "1", 1);
  beginTabs("/channels/@me", false, false);
  let entry: MenuEntry | undefined;
  function Probe() {
    entry = useOpenInNewTab(getChannel(room));
    return null;
  }
  renderToStaticMarkup(<Probe />);
  const { activeId, tabs } = useChannelTabs.getState();
  emit("CHANNEL_UPDATE", { id: room, parent_id: null });
  await choose(entry);
  expect(useChannelTabs.getState().tabs).toEqual(tabs);

  renderToStaticMarkup(<Probe />);
  await choose(entry);
  expect(useChannelTabs.getState().activeId).toBe(activeId);
  expect(useChannelTabs.getState().tabs.map(tab => tab.path)).toEqual(["/channels/@me", `/channels/${guild}/${room}`]);
  emit("GUILD_ROLE_UPDATE", { guild_id: guild, role: { id: guild, permissions: "0" } });
  const revoked = useChannelTabs.getState().tabs;
  await choose(entry);
  expect(useChannelTabs.getState().tabs).toEqual(revoked);
  expect(request).not.toHaveBeenCalled();
});

test("adding and removing a channel or category preserves unrelated flags and unpins only the target", async () => {
  settings(0, ChannelFlags.UNREADS_ONLY_MENTIONS);
  expect(menu().visibility?.id).toBe("opt-into-channel");
  await choose(menu().visibility);
  expect(getChannelOverrides(guild)[room].flags).toBe(selected | ChannelFlags.UNREADS_ONLY_MENTIONS);
  settings(0, pinned);
  await choose(menu().visibility);
  expect(getChannelOverrides(guild)[room].flags).toBe(ChannelFlags.UNREADS_ONLY_MENTIONS);
  expect(menu(category).visibility?.id).toBe("opt-into-category");
  await choose(menu(category).visibility);
  expect(getChannelOverrides(guild)[category].flags).toBe(selected);
  await choose(menu(category).visibility);
  expect(getChannelOverrides(guild)[category].flags).toBe(0);
});

test("inherited listing unfollows only the parent, including when the child is explicitly pinned", async () => {
  settings(pinned, pinned);
  const { visibility } = menu();
  expect(visibility?.id).toBe("opt-out-category");
  await choose(visibility);
  expect(request).toHaveBeenCalledExactlyOnceWith("PATCH", settingsPath, null, {
    channel_overrides: { [category]: { flags: ChannelFlags.UNREADS_ONLY_MENTIONS } },
  });
  expect(getChannelOverrides(guild)[room].flags).toBe(pinned);
});

test("a stale choice cannot switch between direct and inherited changes or re-enable filtering", async () => {
  const direct = menu().visibility;
  settings(selected, 0);
  await choose(direct);
  const inherited = menu().visibility;
  settings(0, 0);
  await choose(inherited);
  settings(0, selected);
  await choose(direct);
  settings(0, 0, GuildFlags.OPT_IN_CHANNELS_OFF);
  await choose(direct);
  expect(menu().visibility).toBeUndefined();
  expect(request).not.toHaveBeenCalled();
});

test.each(["move", "guild", "denied", "preview", "pending", "account", "deleted"])("stale channel actions reject %s", async (change) => {
  settings(selected, 0);
  const { visibility, unread } = menu();
  switch (change) {
    case "move":
      emit("CHANNEL_CREATE", { id: "105", type: ChannelType.GUILD_CATEGORY, guild_id: guild });
      emit("CHANNEL_UPDATE", { id: room, parent_id: "105" });
      break;
    case "guild": emit("CHANNEL_UPDATE", { id: room, guild_id: "500" }); break;
    case "denied": emit("GUILD_ROLE_UPDATE", { guild_id: guild, role: { id: guild, permissions: "0" } }); break;
    case "preview": useRolePreviewStore.setState({ byGuild: new Map([[guild, { userId: "1", roleIds: [] }]]) }); break;
    case "pending": emit("GUILD_MEMBER_UPDATE", { guild_id: guild, user_id: "1", pending: true }); break;
    case "account": ready(1, "2"); break;
    case "deleted": emit("CHANNEL_DELETE", { id: room }); break;
  }
  await choose(visibility);
  await choose(unread);
  expect(request).not.toHaveBeenCalled();
});

test("inaccessible or foreign categories cannot be unfollowed through a visible child", async () => {
  settings(selected, 0);
  const { visibility } = menu();
  emit("CHANNEL_UPDATE", { id: category, permission_overwrites: [{ id: guild, type: 0, deny: String(Permissions.VIEW_CHANNEL), allow: "0" }] });
  await choose(visibility);
  expect(menu().visibility).toBeUndefined();
  emit("CHANNEL_UPDATE", { id: category, guild_id: "500", permission_overwrites: [] });
  await choose(visibility);
  expect(menu().visibility).toBeUndefined();
  expect(request).not.toHaveBeenCalled();
});

test("the experiment uses the latest read cursor without fabricating a cached message or accepting another id", async () => {
  ready(0);
  expect(menu().unread).toBeUndefined();
  ready(2);
  expect(menu().unread).toBeUndefined();
  ready();
  const channel = getChannel(room);
  assert(channel);
  await markMessageUnread(channel, idFromTimestamp(now - 1000), "latest");
  await markMessageUnread(channel, latest);
  expect(request).not.toHaveBeenCalled();
  const { unread } = menu();
  expect(unread?.id).toBe("mark-channel-unread");
  await choose(unread);
  expect(request).toHaveBeenCalledExactlyOnceWith("POST", `/channels/${room}/messages/${idFromTimestamp(now - 1)}/ack`, null, { manual: true, mention_count: 0 });
  expect(hasUnread(room)).toBe(true);
  expect(getMessage(room, latest)).toBeUndefined();
  expect(menu().unread).toBeUndefined();
});

test("a cached predecessor and the last mention are used for a read DM", async () => {
  const previous = idFromTimestamp(now - 1000);
  const messages = [latest, previous].map((id) => ({ id, channel_id: dm, author: { id: "9" }, mentions: [], mention_roles: [], type: 0 }));
  emit("LOAD_MESSAGES_SUCCESS", { channelId: dm, messages, kind: "initial", limit: 50 });
  await choose(menu(dm).unread);
  expect(request).toHaveBeenCalledExactlyOnceWith("POST", `/channels/${dm}/messages/${previous}/ack`, null, { manual: true, mention_count: 1 });
  expect(getReadState(dm).mentionCount).toBe(1);
});

test("a new mention or later cursor invalidates an open Mark Unread action", async () => {
  const { unread } = menu();
  emit("MESSAGE_ACK", { channel_id: room, message_id: latest, mention_count: 1 });
  expect(menu().unread).toBeUndefined();
  await choose(unread);
  const next = idFromTimestamp(now + 1000);
  emit("PASSIVE_UPDATE_V2", { guild_id: guild, updated_channels: [{ id: room, last_message_id: next }] });
  emit("MESSAGE_ACK", { channel_id: room, message_id: next });
  await choose(unread);
  expect(request).not.toHaveBeenCalled();
});

test("no category, request, resource, empty channel, expired custom-list history or unjoined thread is marked unread", () => {
  expect(menu(category).unread).toBeUndefined();
  expect(menu(thread).visibility).toBeUndefined();
  expect(menu(thread).unread).toBeUndefined();
  emit("CHANNEL_UPDATE", { id: dm, is_message_request: true });
  expect(menu(dm).unread).toBeUndefined();
  emit("CHANNEL_UPDATE", { id: room, flags: 128 });
  expect(menu().unread).toBeUndefined();
  emit("CHANNEL_UPDATE", { id: room, flags: 0 });
  for (const last_message_id of [null, idFromTimestamp(now - 8 * 86_400_000)]) {
    emit("PASSIVE_UPDATE_V2", { guild_id: guild, updated_channels: [{ id: room, last_message_id }] });
    expect(menu().unread).toBeUndefined();
  }
});
