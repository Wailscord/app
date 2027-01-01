import type { ReactNode } from "react";
import type { MenuEntry } from "@/components/common";
import type { Channel, ChannelOverride } from "@/discord/types";
import { ChannelType } from "@/discord/types";
import { t, tx } from "@/i18n";
import {
  getChannel, getChannelOverrides, getForumParent, getGuild, getSettings, guildMessageNotifications, hasJoinedThread,
  GuildFlags, isArchivedThread, isChannelMuted, isForumLike, isMuted, isOptInEnabled, isThread, MessageNotifications,
  notifyNewForumPosts, resolvedMessageNotifications, resolveUnreadSetting,
  supportsChannelOptIn, ThreadMemberFlags, threadNotificationSetting, UnreadSetting, useNewNotifications,
} from "@/stores";
import { refreshed } from "@/stores/copyRefresh";
import { joinThread, leaveThread, muteSettings, setForumPostAlerts, updateChannelOverrideSettings, updateGuildNotificationSettings, updateThreadSettings } from "@/stores/actions/channels";
import { setShowAllChannels } from "@/views/guilds/browseChannels";
import { showActionError } from "./alert";
import { openGuildNotifications } from "./GuildNotifications";
import {
  GUILD_LEVELS, NOTIFY_HIGHLIGHTS_DISABLED, NOTIFY_HIGHLIGHTS_ENABLED, levelPatch, notificationLevels, selectedLevel, supportsHybrid, type NotificationLevel,
} from "./notificationLevels";
import { muteDurationEntries, muteEndText } from "./shared";

export function report(promise: Promise<unknown>) {
  void promise.catch(showActionError);
}

export function showAllChannelsEntries(guildId: string): MenuEntry[] {
  if (!supportsChannelOptIn(guildId)) return [];
  const checked = !isOptInEnabled(guildId);
  return [{
    type: "checkbox",
    id: "opt-in",
    label: t("FB2ZZV"),
    checked,
    action: () => report(setShowAllChannels(guildId, !checked)),
  }];
}

export function hideMutedEntry(guildId: string, hidden: boolean): MenuEntry {
  return {
    type: "checkbox",
    id: "hide-muted-channels",
    label: t("UwOLJO"),
    checked: hidden,
    action: () => report(updateGuildNotificationSettings(guildId, { hide_muted_channels: !hidden })),
  };
}

export function guildMuteEntry(guildId: string): MenuEntry {
  const s = getSettings(guildId);
  if (isMuted(guildId)) {
    return {
      type: "item",
      id: "unmute-guild",
      label: t("De0BTC"),
      subtext: muteEndText(s.mute_config),
      action: () => report(updateGuildNotificationSettings(guildId, { muted: false })),
    };
  }
  return {
    type: "item",
    id: "mute-guild",
    label: t("vRzp7P"),
    action: () => report(updateGuildNotificationSettings(guildId, muteSettings(-1))),
    children: muteDurationEntries((seconds) => report(updateGuildNotificationSettings(guildId, muteSettings(seconds)))),
  };
}

export function guildNotificationEntry(guildId: string): MenuEntry {
  const s = getSettings(guildId);
  const level = guildMessageNotifications(s);
  const update = (patch: Parameters<typeof updateGuildNotificationSettings>[1]) => report(updateGuildNotificationSettings(guildId, patch));
  const highlightsOff = s.notify_highlights === NOTIFY_HIGHLIGHTS_DISABLED;
  const modern = useNewNotifications();
  const levels = notificationLevels(modern);
  const selected = selectedLevel(level, modern, (s.flags & GuildFlags.UNREADS_ALL_MESSAGES) !== 0);
  return {
    type: "item",
    id: "guild-notifications",
    label: t("h850Ss"),
    subtext: selected?.label(),
    action: () => openGuildNotifications(guildId),
    children: [
      {
        type: "group",
        items: levels.map((l) => ({
          type: "radio",
          id: `${l.setting}-${l.allUnreads === true}`,
          label: l.label(),
          checked: selected === l,
          action: () => update((flags) => levelPatch(flags, l, modern, false)),
        })),
      },
      {
        type: "group",
        items: [
          { type: "checkbox", id: "suppress-everyone", label: tx("OWiWAp"), checked: s.suppress_everyone, action: () => update({ suppress_everyone: !s.suppress_everyone }) },
          { type: "checkbox", id: "suppress-roles", label: t(refreshed("O/QdoD", "kCNWUf")), checked: s.suppress_roles, action: () => update({ suppress_roles: !s.suppress_roles }) },
          {
            type: "checkbox",
            id: "suppress-highlights",
            label: t(refreshed("gPuteJ", "FMsZuY")),
            checked: highlightsOff,
            action: () => update({ notify_highlights: highlightsOff ? NOTIFY_HIGHLIGHTS_ENABLED : NOTIFY_HIGHLIGHTS_DISABLED }),
          },
          { type: "checkbox", id: "mute-events", label: t("ONG3Yz"), checked: s.mute_scheduled_events, action: () => update({ mute_scheduled_events: !s.mute_scheduled_events }) },
        ],
      },
      {
        type: "group",
        items: [{ type: "checkbox", id: "mobile-push", label: t(refreshed("h1DL66", "A+F2ZF")), checked: s.mobile_push, action: () => update({ mobile_push: !s.mobile_push }) }],
      },
    ],
  };
}

export function threadMembershipEntry(thread: Channel, location: string): MenuEntry | undefined {
  if (isArchivedThread(thread) || getGuild(thread.guild_id)?.joined_at === null) return;
  const post = getForumParent(thread);
  if (hasJoinedThread(thread)) {
    return { type: "item", id: "leave-thread", label: t(post ? "2LsZdT" : "fa/84m"), action: () => report(leaveThread(thread, location)) };
  }
  return { type: "item", id: "join-thread", label: t(post ? "ihLPiO" : "10kukS"), action: () => report(joinThread(thread, location)) };
}

function threadLevels(thread: Channel): MenuEntry[] {
  const current = threadNotificationSetting(thread);
  const disabled = !hasJoinedThread(thread) && (isArchivedThread(thread) || getGuild(thread.guild_id)?.joined_at === null);
  const levels = [ThreadMemberFlags.ALL_MESSAGES, ThreadMemberFlags.ONLY_MENTIONS, ThreadMemberFlags.NO_MESSAGES];
  return levels.map((flags, index) => ({
    type: "radio", id: `thread-${flags}`, label: GUILD_LEVELS[index].label(), checked: flags === current, disabled,
    action: () => report(updateThreadSettings(thread, { flags })),
  }));
}

export function notificationBellEntries(channel: Channel): MenuEntry[] {
  const mute = channelMuteEntry(channel);
  if (isThread(channel)) {
    const membership = threadMembershipEntry(channel, "Notifications Bell");
    const joined = hasJoinedThread(channel);
    const items: MenuEntry[] = [
      { type: "group", items: membership && !joined ? [membership, mute] : [mute] },
      { type: "group", items: threadLevels(channel) },
    ];
    if (membership && joined) items.push({ type: "group", items: [membership] });
    return items;
  }
  const entry = channelNotificationEntry(channel);
  const levels = entry?.type === "item" ? entry.children ?? [] : [];
  return [{ type: "group", items: [mute] }, { type: "group", items: levels.flatMap((item) => item.type === "group" ? item.items : item) }];
}

function muteLabels(channel: Channel, recipientName?: string): [ReactNode, ReactNode] {
  if (isThread(channel)) return getForumParent(channel) ? [t("nP+Ykd"), t("0JQfsP")] : [t("bUUd8q"), t("Cq/TzF")];
  switch (channel.type) {
    case ChannelType.GUILD_CATEGORY:
      return [t("pNMCg2"), t("olaBeG")];
    case ChannelType.GROUP_DM:
      return [t("LO3kaK"), t("s5/5fm")];
    case ChannelType.DM:
      return recipientName == null ? [t("LO3kaK"), t("s5/5fm")] : [tx("byjuJm", { name: recipientName }), tx("eC+9rj", { name: recipientName })];
    default:
      return [t("tbeRRJ"), t("OYefme")];
  }
}

export function channelMuteEntry(channel: Channel, recipientName?: string): MenuEntry {
  const guildId = channel.guild_id ?? null;
  const [mute, unmute] = muteLabels(channel, recipientName);
  const thread = isThread(channel);
  if (thread && !hasJoinedThread(channel)) return { type: "item", id: "mute-disabled", label: mute, disabled: true };
  const set = (patch: Pick<ChannelOverride, "muted"> & Partial<Pick<ChannelOverride, "mute_config">>) =>
    report(thread ? updateThreadSettings(channel, patch) : updateChannelOverrideSettings(guildId, channel.id, patch));
  if (isChannelMuted(guildId, channel.id)) {
    return {
      type: "item",
      id: "unmute-channel",
      label: unmute,
      subtext: muteEndText(thread ? channel.member?.mute_config : getChannelOverrides(guildId)[channel.id]?.mute_config),
      action: () => set({ muted: false }),
    };
  }
  return {
    type: "item",
    id: "mute-channel",
    label: mute,
    action: () => set(muteSettings(-1)),
    children: muteDurationEntries((seconds) => set(muteSettings(seconds))),
  };
}

function channelLevels(channel: Channel, modern: boolean): NotificationLevel[] {
  const inherit = { setting: MessageNotifications.NULL, label: () => (channel.parent_id != null ? t("wlrV1c") : t("1Wn2M4")) };
  if (channel.type === ChannelType.GUILD_STAGE_VOICE) {
    return [inherit, { setting: MessageNotifications.ONLY_MENTIONS, label: () => t("BENn/6") }, { setting: MessageNotifications.NO_MESSAGES, label: () => t("CtVGyQ") }];
  }
  return [inherit, ...notificationLevels(modern)];
}

export function channelNotificationEntry(channel: Channel): MenuEntry | null {
  if (channel.type === ChannelType.GUILD_VOICE || channel.guild_id == null) return null;
  if (isThread(channel)) {
    if (!hasJoinedThread(channel)) return { type: "item", id: "notifications-disabled", label: t("h850Ss"), disabled: true };
    return {
      type: "item", id: "thread-notifications", label: t("h850Ss"),
      children: [{ type: "group", items: threadLevels(channel) }],
    };
  }
  const guildId = channel.guild_id;
  const settings = getSettings(guildId);
  const current = settings.channel_overrides[channel.id]?.message_notifications ?? MessageNotifications.NULL;
  const modern = useNewNotifications() && supportsHybrid(channel);
  const levels = channelLevels(channel, modern);
  const resolved = resolvedMessageNotifications(channel);
  const unreadAll = resolveUnreadSetting(channel) === UnreadSetting.ALL_MESSAGES;
  const parent = getChannel(channel.parent_id);
  const inherited = parent ? resolvedMessageNotifications(parent) : guildMessageNotifications(settings);
  const parentAll = parent ? resolveUnreadSetting(parent) === UnreadSetting.ALL_MESSAGES : (settings.flags & GuildFlags.UNREADS_ALL_MESSAGES) !== 0;
  const subtext = channel.type === ChannelType.GUILD_STAGE_VOICE
    ? current === MessageNotifications.NULL ? tx("L2hmYy") : levels.find((item) => item.setting === resolved)?.label()
    : selectedLevel(resolved, modern, unreadAll)?.label();
  const postAlerts: MenuEntry[] = [];
  if (isForumLike(channel)) {
    const checked = notifyNewForumPosts(channel);
    postAlerts.push({
      type: "checkbox", id: "new-forum-threads-created", label: t("Rkgjph"), checked,
      action: () => report(setForumPostAlerts(guildId, channel.id, !checked)),
    }, { type: "separator" });
  }
  return {
    type: "item",
    id: "channel-notifications",
    label: t("h850Ss"),
    subtext,
    children: [
      ...postAlerts,
      {
        type: "group",
        items: levels.map((l) => ({
          type: "radio",
          id: `${l.setting}-${l.allUnreads === true}`,
          label: l.label(),
          subtext: l.setting === MessageNotifications.NULL ? selectedLevel(inherited, modern, parentAll)?.label() : undefined,
          checked: current === l.setting && (l.setting !== MessageNotifications.ONLY_MENTIONS || !modern || (l.allUnreads === true) === unreadAll),
          action: () => report(updateChannelOverrideSettings(guildId, channel.id, (flags) => levelPatch(flags, l, modern, true))),
        })),
      },
    ],
  };
}
