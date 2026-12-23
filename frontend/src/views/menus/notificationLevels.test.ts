import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { G } from "@/platform/mock/fixtures/guilds";
import { userGuildSettingsFixture } from "@/platform/mock/fixtures/settings";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { mockState } from "@/platform/mock/state";
import {
  ChannelFlags, GuildFlags, MessageNotifications, UnreadSetting, emit, getChannel, getSettings, getSortedRoles, notifyNewForumPosts,
  mergeSettingsLocal, resolveUnreadSetting, resolvedMessageNotifications,
} from "@/stores";
import { setForumPostAlerts, updateChannelOverrideSettings, updateGuildNotificationSettings } from "@/stores/actions/channels";
import { Permissions } from "@/utils/permissions";
import { activityPatch, canSetActivityAlerts, hasOverride, levelPatch, notificationLevels, overrideTargets, selectedLevel } from "./notificationLevels";

vi.mock("@/platform/native", () => ({ DiscordService: { request: (...args: Parameters<typeof request>) => request(...args) }, AppService: {}, proxied: (url: string) => url }));

const { id, ch } = G.lounge;

beforeEach(() => {
  mockState().guildSettings = userGuildSettingsFixture();
  emit("READY", { ...buildSnapshot(mockState()), notification_settings: { flags: 16 } });
});
afterEach(() => { emit("LOGOUT", null); });

test("removing a muted override restores category alerts without unpinning or opting out", async () => {
  const channel = getChannel(ch.general);
  assert(channel);
  const [all, hybrid] = notificationLevels(true);
  await updateGuildNotificationSettings(id, (flags) => levelPatch(flags, hybrid, true, false));
  expect(getSettings(id).flags).toBe(GuildFlags.OPT_IN_CHANNELS_OFF | GuildFlags.UNREADS_ALL_MESSAGES);
  expect(resolvedMessageNotifications(channel)).toBe(MessageNotifications.ONLY_MENTIONS);
  expect(resolveUnreadSetting(channel)).toBe(UnreadSetting.ALL_MESSAGES);
  await updateChannelOverrideSettings(id, ch.cat_text, (flags) => levelPatch(flags, all, true, true));
  const keep = ChannelFlags.FAVORITED | ChannelFlags.OPT_IN_ENABLED;
  await updateChannelOverrideSettings(id, ch.general, { muted: true, flags: keep });
  await updateChannelOverrideSettings(id, ch.general, (flags) => ({ ...levelPatch(flags, hybrid, true, true), muted: false }));
  expect(getSettings(id).channel_overrides[ch.general]).toMatchObject({ muted: false, flags: keep | ChannelFlags.UNREADS_ALL_MESSAGES });
  expect(resolvedMessageNotifications(channel)).toBe(MessageNotifications.ONLY_MENTIONS);
  await updateChannelOverrideSettings(id, ch.general, (flags) => levelPatch(flags, { setting: MessageNotifications.NULL }, true, true));
  const saved = getSettings(id).channel_overrides;
  expect(hasOverride(saved[ch.general], true)).toBe(false);
  expect(saved[ch.general].flags).toBe(keep);
  expect(saved[ch.cat_archive].collapsed).toBe(true);
  expect(resolvedMessageNotifications(channel)).toBe(MessageNotifications.ALL_MESSAGES);
});

test("forum alerts inherit a category until explicitly changed and survive resetting message overrides", async () => {
  const forum = getChannel(ch.help);
  assert(forum);
  expect(notifyNewForumPosts(forum)).toBe(false);
  await updateChannelOverrideSettings(id, ch.cat_community, { message_notifications: MessageNotifications.ALL_MESSAGES });
  expect(notifyNewForumPosts(forum)).toBe(true);
  const keep = ChannelFlags.FAVORITED | ChannelFlags.OPT_IN_ENABLED;
  await updateChannelOverrideSettings(id, ch.help, { flags: keep });
  await setForumPostAlerts(id, ch.help, false);
  expect(notifyNewForumPosts(forum)).toBe(false);
  await setForumPostAlerts(id, ch.help, true);
  await updateChannelOverrideSettings(id, ch.help, (flags) => levelPatch(flags, { setting: MessageNotifications.NULL }, true, true));
  expect(getSettings(id).channel_overrides[ch.help].flags).toBe(keep | ChannelFlags.NEW_FORUM_THREADS_ON);
  expect(hasOverride(getSettings(id).channel_overrides[ch.help], true)).toBe(false);
  emit("CHANNEL_UPDATE", { id: ch.help, permission_overwrites: [{ id, type: 0, allow: "0", deny: String(Permissions.VIEW_CHANNEL) }] });
  await expect(setForumPostAlerts(id, ch.help, false)).rejects.toThrow();
  expect(notifyNewForumPosts(forum)).toBe(true);
});

test("expired mutes and unrelated flags do not create rows, modern unread-only preferences do", () => {
  const base = getSettings(id).channel_overrides[ch.botspam];
  const expired = { ...base, mute_config: { selected_time_window: 900, end_time: "2000-01-01T00:00:00Z" } };
  expect(hasOverride(base, false)).toBe(true);
  expect(hasOverride(expired, true)).toBe(false);
  const unread = { ...expired, flags: ChannelFlags.UNREADS_ONLY_MENTIONS };
  expect(hasOverride(unread, true)).toBe(true);
  expect(hasOverride(unread, false)).toBe(false);
  const mentions = selectedLevel(MessageNotifications.ONLY_MENTIONS, false, true);
  assert(mentions);
  const saved = { ...unread, ...levelPatch(unread.flags, mentions, false, true) };
  expect(saved.flags).toBe(ChannelFlags.UNREADS_ONLY_MENTIONS);
  expect(hasOverride(saved, false)).toBe(true);
});

test("the override picker keeps muted chats but omits voice rooms, hidden categories and revoked channels", () => {
  const ids = overrideTargets(id).map((item) => item.channel.id);
  expect(ids).toContain(ch.botspam);
  expect(ids).toContain(ch.cat_info);
  expect(ids).not.toContain(ch.vc_general);
  expect(ids).not.toContain(ch.staff);
  const deny = [{ id, type: 0, allow: "0", deny: String(Permissions.VIEW_CHANNEL) }];
  emit("CHANNEL_UPDATE", { ...getChannel(ch.cat_info), permission_overwrites: deny });
  expect(overrideTargets(id).some((item) => item.channel.id === ch.cat_info)).toBe(false);
  expect(overrideTargets(id).find((item) => item.channel.id === ch.announcements)?.category).toBeUndefined();
  emit("CHANNEL_UPDATE", { ...getChannel(ch.announcements), permission_overwrites: deny });
  expect(overrideTargets(id).some((item) => item.channel.id === ch.announcements)).toBe(false);
  emit("GUILD_DELETE", { id, unavailable: true });
  expect(overrideTargets(id)).toEqual([]);
});

test("activity alerts preserve inbox and other guild data and recheck moderator access at save time", () => {
  expect(canSetActivityAlerts(id)).toBe(false);
  const role = getSortedRoles(id).find((r) => r.name === "Moderator");
  assert(role);
  emit("GUILD_MEMBER_UPDATE", { guild_id: id, user: ME, roles: [role.id] });
  const guilds = {
    [id]: { channels: { [ch.general]: { collapsedInInbox: true } }, disableRaidAlertPush: true },
    [G.cafe.id]: { disableRaidAlertNag: true },
  };
  mergeSettingsLocal({ guilds: { guilds } });
  const patch = activityPatch(id, "disableRaidAlertNag", false);
  expect(patch.guilds.guilds).toEqual({ ...guilds, [id]: { ...guilds[id], disableRaidAlertNag: true } });
  mergeSettingsLocal(patch);
  expect(activityPatch(id, "disableRaidAlertPush", true).guilds.guilds[id]).toMatchObject({ disableRaidAlertNag: true, disableRaidAlertPush: false });
  emit("GUILD_MEMBER_UPDATE", { guild_id: id, user: ME, roles: [] });
  expect(() => activityPatch(id, "disableRaidAlertPush", true)).toThrow();
});
