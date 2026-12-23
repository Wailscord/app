import type { Channel, ChannelOverride, UserGuildSettings } from "@/discord/types";
import { defineStore, touch, type Versioned } from "./core";
import { on } from "./dispatcher";
import { getChannel, isThread } from "./channel";
import { muteEnd, scheduleMuteExpiry } from "./muteExpiry";
import { getGuild } from "./guild";
import { getCurrentUser } from "./user";
import { entriesOf, isPartial, type ReadyPayload } from "./normalize";

export const MessageNotifications = { ALL_MESSAGES: 0, ONLY_MENTIONS: 1, NO_MESSAGES: 2, NULL: 3 } as const;
export const UnreadSetting = { UNSET: 0, ALL_MESSAGES: 1, ONLY_MENTIONS: 2 } as const;
export const GuildFlags = { OPT_IN_CHANNELS_ON: 16384, OPT_IN_CHANNELS_OFF: 8192, UNREADS_ONLY_MENTIONS: 4096, UNREADS_ALL_MESSAGES: 2048 } as const;
export const ChannelFlags = {
  NEW_FORUM_THREADS_ON: 16384, NEW_FORUM_THREADS_OFF: 8192, OPT_IN_ENABLED: 4096, FAVORITED: 2048,
  UNREADS_ALL_MESSAGES: 1024, UNREADS_ONLY_MENTIONS: 512,
} as const;
export const AccountFlags = { USE_NEW_NOTIFICATIONS: 16, MENTION_ON_ALL_MESSAGES: 32 } as const;

export interface GuildSettings extends Omit<UserGuildSettings, "channel_overrides"> {
  channel_overrides: Record<string, ChannelOverride>;
}

interface UGSState extends Versioned {
  settings: Map<string, GuildSettings>;
  accountFlags: number;
}

export const useUserGuildSettingsStore = defineStore<UGSState>(() => ({ v: 0, settings: new Map(), accountFlags: 0 }));

const state = () => useUserGuildSettingsStore.getState();
const key = (guildId: string | null | undefined) => guildId ?? "null";

function defaults(guildId: string | null | undefined): GuildSettings {
  return {
    guild_id: guildId ?? null,
    suppress_everyone: false,
    suppress_roles: false,
    mute_scheduled_events: false,
    mobile_push: true,
    muted: false,
    message_notifications: MessageNotifications.NULL,
    flags: 0,
    channel_overrides: {},
    notify_highlights: 0,
    hide_muted_channels: false,
    version: -1,
    mute_config: null,
  };
}

type GuildPatch = Partial<Omit<UserGuildSettings, "channel_overrides" | "guild_id" | "version">> & {
  channel_overrides?: Record<string, Partial<ChannelOverride>>;
};
export type GuildEdit = (current: GuildSettings) => GuildPatch;

interface PendingSettings {
  confirmed: GuildSettings;
  edits: GuildEdit[];
  tail?: Promise<void>;
}

const pending = new Map<string, PendingSettings>();

function applyPatch(current: GuildSettings, { channel_overrides, ...changes }: GuildPatch): GuildSettings {
  if (!channel_overrides) return { ...current, ...changes };
  const overrides = { ...current.channel_overrides };
  for (const [id, patch] of Object.entries(channel_overrides)) {
    const prev = overrides[id] ?? { channel_id: id, muted: false, mute_config: null, message_notifications: MessageNotifications.NULL };
    overrides[id] = { ...prev, ...patch };
  }
  return { ...current, ...changes, channel_overrides: overrides };
}

function scheduleSettingsExpiry(id: string, settings: GuildSettings) {
  const now = Date.now();
  const end = muteEnd(settings);
  let next = end > now ? end : Infinity;
  for (const channelId in settings.channel_overrides) {
    const until = muteEnd(settings.channel_overrides[channelId]);
    if (until > now && until < next) next = until;
  }
  scheduleMuteExpiry(id, next, refreshMutes);
}

function refreshMutes(id: string) {
  const settings = state().settings.get(id);
  if (!settings) return;
  state().settings.set(id, { ...settings });
  scheduleSettingsExpiry(id, settings);
  touch(useUserGuildSettingsStore);
}

function publish(id: string, confirmed: GuildSettings) {
  const queue = pending.get(id);
  let current = confirmed;
  if (queue) {
    queue.confirmed = confirmed;
    for (const edit of queue.edits) current = applyPatch(current, edit(current));
  }
  state().settings.set(id, current);
  scheduleSettingsExpiry(id, current);
  touch(useUserGuildSettingsStore);
}

function mergeSettings(prev: GuildSettings, entry: UserGuildSettings, superseded = false): GuildSettings {
  if (entry.version != null && prev.version != null) {
    const version = BigInt(entry.version);
    const current = BigInt(prev.version);
    if (version < current || (superseded && version === current)) return prev;
  } else if (superseded) return prev;
  const overrides: Record<string, ChannelOverride> = {};
  for (const override of entry.channel_overrides ?? []) overrides[override.channel_id] = override;
  return { ...prev, ...entry, channel_overrides: overrides };
}

function write(entry: UserGuildSettings) {
  const id = key(entry.guild_id);
  const prev = pending.get(id)?.confirmed ?? getSettings(entry.guild_id);
  const next = mergeSettings(prev, entry);
  if (next !== prev) publish(id, next);
}

export function queueGuildSettings(guildId: string | null, edit: GuildEdit, send: (patch: GuildPatch) => Promise<UserGuildSettings | null>) {
  const id = key(guildId);
  let queue = pending.get(id);
  if (!queue) {
    queue = { confirmed: getSettings(guildId), edits: [] };
    pending.set(id, queue);
  }
  const active = queue;
  active.edits.push(edit);
  async function save() {
    if (pending.get(id) !== active) throw new DOMException("The Discord session changed", "AbortError");
    const before = active.confirmed;
    const patch = edit(before);
    try {
      const response = await send(patch);
      if (pending.get(id) !== active) throw new DOMException("The Discord session changed", "AbortError");
      if (response == null) {
        if (before === active.confirmed) active.confirmed = applyPatch(before, patch);
      } else {
        if (response.guild_id !== guildId) throw new Error("Received settings for a different server.");
        active.confirmed = mergeSettings(active.confirmed, response, active.confirmed !== before);
      }
    } finally {
      if (pending.get(id) === active) {
        active.edits.shift();
        if (!active.edits.length) pending.delete(id);
        publish(id, active.confirmed);
      }
    }
  }
  const request = active.tail ? active.tail.then(save, save) : save();
  active.tail = request;
  publish(id, active.confirmed);
  return request;
}

export function isMuteActive(s: Partial<Pick<ChannelOverride, "muted" | "mute_config">> | undefined): boolean {
  return s?.muted === true && muteEnd(s) > Date.now();
}

export function getSettings(guildId: string | null | undefined): GuildSettings {
  return state().settings.get(key(guildId)) ?? defaults(guildId);
}

export const isMuted = (guildId: string | null | undefined) => isMuteActive(getSettings(guildId));
export const isSuppressEveryoneEnabled = (guildId: string | null | undefined) => getSettings(guildId).suppress_everyone;
export const isSuppressRolesEnabled = (guildId: string | null | undefined) => getSettings(guildId).suppress_roles;
export const getChannelOverrides = (guildId: string | null | undefined) => getSettings(guildId).channel_overrides;
export const useNewNotifications = () => (state().accountFlags & AccountFlags.USE_NEW_NOTIFICATIONS) !== 0;
export const mentionOnAllMessages = () => (state().accountFlags & AccountFlags.MENTION_ON_ALL_MESSAGES) !== 0;

export function isChannelMuted(guildId: string | null | undefined, channelId: string): boolean {
  const channel = getChannel(channelId);
  if (channel && isThread(channel)) return isMuteActive(channel.member);
  return isMuteActive(getChannelOverrides(channel?.guild_id ?? guildId)[channelId]);
}

export function isCategoryMuted(guildId: string | null | undefined, channelId: string): boolean {
  const channel = getChannel(channelId);
  const parent = channel?.parent_id;
  if (!parent) return false;
  const overrides = getChannelOverrides(guildId);
  if (isMuteActive(overrides[parent])) return true;
  const category = isThread(channel) ? getChannel(parent)?.parent_id : null;
  return category != null && isMuteActive(overrides[category]);
}

export function isCategoryOrChannelMuted(guildId: string | null | undefined, channelId: string): boolean {
  return isCategoryMuted(guildId, channelId) || isChannelMuted(guildId, channelId);
}

export function isGuildOrCategoryOrChannelMuted(guildId: string | null | undefined, channelId: string): boolean {
  return isMuted(guildId) || isCategoryOrChannelMuted(guildId, channelId);
}

export function getChannelMessageNotifications(guildId: string | null | undefined, channelId: string): number {
  return getChannelOverrides(guildId)[channelId]?.message_notifications ?? MessageNotifications.NULL;
}

export function guildMessageNotifications(settings: GuildSettings): number {
  if (settings.message_notifications !== MessageNotifications.NULL) return settings.message_notifications;
  return getGuild(settings.guild_id)?.default_message_notifications ?? MessageNotifications.ALL_MESSAGES;
}

export function resolvedMessageNotifications(channel: Channel): number {
  const own = getChannelMessageNotifications(channel.guild_id, channel.id);
  if (own !== MessageNotifications.NULL) return own;
  if (channel.parent_id != null) {
    const parent = getChannelMessageNotifications(channel.guild_id, channel.parent_id);
    if (parent !== MessageNotifications.NULL) return parent;
  }
  return guildMessageNotifications(getSettings(channel.guild_id));
}

export function notifyNewForumPosts(channel: Channel): boolean {
  const flags = getChannelOverrides(channel.guild_id)[channel.id]?.flags ?? 0;
  if ((flags & ChannelFlags.NEW_FORUM_THREADS_ON) !== 0) return true;
  if ((flags & ChannelFlags.NEW_FORUM_THREADS_OFF) !== 0) return false;
  return resolvedMessageNotifications(channel) === MessageNotifications.ALL_MESSAGES;
}

export const ThreadMemberFlags = { ALL_MESSAGES: 2, ONLY_MENTIONS: 4, NO_MESSAGES: 8 } as const;

export function threadNotificationSetting(thread: Channel): number {
  const flags = thread.member?.flags;
  if (flags == null) return ThreadMemberFlags.NO_MESSAGES;
  if ((flags & ThreadMemberFlags.ALL_MESSAGES) !== 0) return ThreadMemberFlags.ALL_MESSAGES;
  if ((flags & ThreadMemberFlags.ONLY_MENTIONS) !== 0) return ThreadMemberFlags.ONLY_MENTIONS;
  if ((flags & ThreadMemberFlags.NO_MESSAGES) !== 0) return ThreadMemberFlags.NO_MESSAGES;
  const parent = getChannel(thread.parent_id);
  if (parent == null || isGuildOrCategoryOrChannelMuted(parent.guild_id, parent.id)) return ThreadMemberFlags.NO_MESSAGES;
  const level = resolvedMessageNotifications(parent);
  if (level === MessageNotifications.NO_MESSAGES) return ThreadMemberFlags.NO_MESSAGES;
  return level === MessageNotifications.ONLY_MENTIONS ? ThreadMemberFlags.ONLY_MENTIONS : ThreadMemberFlags.ALL_MESSAGES;
}

function channelUnreadSetting(guildId: string | null | undefined, channelId: string): number {
  const flags = getChannelOverrides(guildId)[channelId]?.flags ?? 0;
  if ((flags & ChannelFlags.UNREADS_ALL_MESSAGES) !== 0) return UnreadSetting.ALL_MESSAGES;
  if ((flags & ChannelFlags.UNREADS_ONLY_MENTIONS) !== 0) return UnreadSetting.ONLY_MENTIONS;
  return UnreadSetting.UNSET;
}

export function resolveUnreadSetting(channel: Channel): number {
  if (isThread(channel) || !useNewNotifications()) return UnreadSetting.ALL_MESSAGES;
  const own = channelUnreadSetting(channel.guild_id, channel.id);
  if (own !== UnreadSetting.UNSET) return own;
  if (channel.parent_id != null) {
    const parent = channelUnreadSetting(channel.guild_id, channel.parent_id);
    if (parent !== UnreadSetting.UNSET) return parent;
  }
  const g = getSettings(channel.guild_id).flags;
  if ((g & GuildFlags.UNREADS_ALL_MESSAGES) !== 0) return UnreadSetting.ALL_MESSAGES;
  if ((g & GuildFlags.UNREADS_ONLY_MENTIONS) !== 0) return UnreadSetting.ONLY_MENTIONS;
  return resolvedMessageNotifications(channel) === MessageNotifications.ALL_MESSAGES ? UnreadSetting.ALL_MESSAGES : UnreadSetting.ONLY_MENTIONS;
}

export function supportsChannelOptIn(guildId: string): boolean {
  const guild = getGuild(guildId);
  if (!guild) return false;
  const me = getCurrentUser();
  return guild.features.includes("COMMUNITY") || (((me?.flags ?? 0) | (me?.public_flags ?? 0)) & 1) !== 0;
}

export function isOptInEnabled(guildId: string | null | undefined): boolean {
  return guildId != null && (getSettings(guildId).flags & GuildFlags.OPT_IN_CHANNELS_ON) !== 0;
}

export function isPinned(channel: Channel, overrides = state().settings.get(key(channel.guild_id))?.channel_overrides): boolean {
  return ((overrides?.[channel.id]?.flags ?? 0) & ChannelFlags.FAVORITED) !== 0;
}

export function isChannelOrParentOptedIn(channel: Channel): boolean {
  const o = getChannelOverrides(channel.guild_id);
  const opted = (id: string | null | undefined) => id != null && ((o[id]?.flags ?? 0) & ChannelFlags.OPT_IN_ENABLED) !== 0;
  return opted(channel.id) || opted(channel.parent_id) || (isThread(channel) && opted(getChannel(channel.parent_id)?.parent_id));
}

export function isCategoryCollapsed(guildId: string, categoryId: string): boolean {
  return getChannelOverrides(guildId)[categoryId]?.collapsed === true;
}

export const isGuildCollapsed = (guildId: string) => getSettings(guildId).hide_muted_channels;

export const useGuildSettings = (guildId: string | null | undefined) =>
  useUserGuildSettingsStore((s) => s.settings.get(key(guildId)));

on("LOGOUT", () => pending.clear());

on<ReadyPayload>("READY", (raw) => {
  if (isPartial(raw.user_guild_settings)) {
    for (const [id, queue] of pending) state().settings.set(id, queue.confirmed);
    for (const [id, settings] of state().settings) scheduleSettingsExpiry(id, settings);
  } else state().settings.clear();
  pending.clear();
  useUserGuildSettingsStore.setState({ accountFlags: raw.notification_settings?.flags ?? 0 });
  for (const entry of entriesOf(raw.user_guild_settings)) write(entry);
  touch(useUserGuildSettingsStore);
});

on<UserGuildSettings>("USER_GUILD_SETTINGS_UPDATE", write);

on<{ flags?: number }>("NOTIFICATION_SETTINGS_UPDATE", (d) => {
  useUserGuildSettingsStore.setState({ accountFlags: d.flags ?? 0 });
  touch(useUserGuildSettingsStore);
});
