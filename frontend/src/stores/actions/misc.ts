import type { DirectoryApplication } from "@/discord/appDirectory";
import { announce } from "@/components/common/announce";
import { ChannelType, type Channel, type User } from "@/discord/types";
import { t } from "@/i18n";
import { applyHooks } from "@/extensions/hooks";
import { DiscordService } from "@/platform/native";
import { channelPath, navigate } from "@/router";
import { emit, on } from "../dispatcher";
import { getChannel, getDMChannelId } from "../channel";
import { guildVerification } from "../guildVerification";
import { ackChannel } from "../readState";
import { checkDowntimeDenial, downtimeLogin } from "../restrictedHours";
import { startSlowmode } from "../slowmode";
import { getCurrentUserId } from "../user";
import { getChannelOverrides, queueGuildSettings, type GuildEdit } from "../userGuildSettings";
import { mergeSettingsLocal, readSaved, settingsDataVersion, useUserSettingsStore, type ProtoJSON } from "../userSettings";
import { api, DiscordAPIError } from "./messages";

let lastTypingChannel: string | null = null;
let lastTypingSent = 0;
let typingTimer: ReturnType<typeof setTimeout> | undefined;
let settingsEpoch = 0;
let pendingSettings: Promise<void> | undefined;
let settingsRevision = 0;
on<{ settings?: { type: number } }>("USER_SETTINGS_PROTO_UPDATE", ({ settings }) => {
  if (settings?.type === 1) settingsRevision++;
});

on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE"], () => {
  settingsEpoch++;
  pendingSettings = undefined;
  clearTimeout(typingTimer);
  typingTimer = undefined;
  lastTypingChannel = null;
  lastTypingSent = 0;
});

export function startTyping(channelId: string, othersTyping = 0): void {
  if (lastTypingChannel !== channelId && typingTimer != null) {
    clearTimeout(typingTimer);
    typingTimer = undefined;
  }
  const now = Date.now();
  const interval = 0.8 * 10_000;
  if (lastTypingChannel === channelId && (typingTimer != null || lastTypingSent + interval > now)) return;
  const delay = lastTypingChannel !== channelId || lastTypingSent <= now - 2 * interval ? 1500 : 0;
  lastTypingChannel = channelId;
  lastTypingSent = now;
  typingTimer = setTimeout(() => {
    typingTimer = undefined;
    if (othersTyping > 5 || guildVerification(getChannel(channelId)?.guild_id) || !applyHooks("typing.send", true, { channelId })) return;
    api<{ message_send_cooldown_ms?: number } | null>("POST", `/channels/${channelId}/typing`).then((body) => {
      if (body?.message_send_cooldown_ms) startSlowmode(channelId, body.message_send_cooldown_ms);
    }).catch((err: unknown) => console.error("[typing] failed", err));
  }, delay);
  const me = getCurrentUserId();
  if (me != null) emit("TYPING_START", { channel_id: channelId, user_id: me });
}

export function stopTyping(channelId: string): void {
  if (lastTypingChannel !== channelId || typingTimer == null) return;
  clearTimeout(typingTimer);
  typingTimer = undefined;
  lastTypingChannel = null;
  const me = getCurrentUserId();
  if (me != null) emit("TYPING_STOP", { channel_id: channelId, user_id: me });
}

export function markChannelRead(channelId: string): void {
  ackChannel(channelId, { immediate: true, force: true });
}

export async function openPrivateChannel(userId: string, navigateTo = true, location?: string): Promise<string> {
  let id = getDMChannelId(userId);
  if (id == null) {
    const options = location != null ? { context: { location } } : undefined;
    const channel = await api<Channel>("POST", "/users/@me/channels", { recipients: [userId] }, undefined, options);
    emit("CHANNEL_CREATE", channel);
    id = channel.id;
  }
  if (navigateTo) navigate(channelPath(null, id));
  return id;
}

export async function closePrivateChannel(channelId: string, silent = false) {
  const group = getChannel(channelId)?.type === ChannelType.GROUP_DM;
  try { await api("DELETE", `/channels/${channelId}`, undefined, { silent: [String(silent)] }); }
  catch (error) {
    announce(t(group ? "AKajgt" : "ndXVI5"));
    throw error;
  }
  announce(t(group ? "Gdj/qt" : "nRbucl"));
}

export const setFriendNickname = (userId: string, nickname: string | null) =>
  api("PATCH", `/users/@me/relationships/${userId}`, { nickname });

function settingsSession() {
  const epoch = settingsEpoch;
  const me = getCurrentUserId();
  return () => {
    if (!me || epoch !== settingsEpoch || me !== getCurrentUserId()) throw new DOMException("The Discord session changed", "AbortError");
    return me;
  };
}

export async function updateUserSettings(edit: ProtoJSON | (() => ProtoJSON | null)): Promise<void> {
  const checkSession = settingsSession();
  async function save() {
    const accountId = checkSession();
    const patch = typeof edit === "function" ? readSaved(edit) : edit;
    if (!patch) return;
    const before = settingsRevision, login = downtimeLogin();
    const result = await DiscordService.updateUserSettings<ProtoJSON>(accountId, patch).finally(checkSession);
    const decoded = result.settings;
    if (decoded) {
      if (before === settingsRevision || settingsDataVersion(decoded) > settingsDataVersion(useUserSettingsStore.getState().settings)) {
        emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded });
      }
    }
    if (result.error) {
      const failure = result.error;
      checkDowntimeDenial(login, failure);
      throw failure.status == null ? new Error(failure.message) : new DiscordAPIError(failure.status, failure.body ?? { message: failure.message });
    }
  }
  const request = pendingSettings == null ? save() : pendingSettings.then(save, save);
  pendingSettings = request;
  try {
    await request;
  } finally {
    if (pendingSettings === request) pendingSettings = undefined;
  }
}

export async function loadFrecencySettings(): Promise<void> {
  const checkSession = settingsSession();
  const before = useUserSettingsStore.getState().frecency;
  const settings = await DiscordService.loadFrecencySettings<ProtoJSON>(checkSession());
  checkSession();
  if (useUserSettingsStore.getState().frecency === before) mergeSettingsLocal(settings, 2);
}

export async function updateFrecencySettings(patch: ProtoJSON): Promise<void> {
  const checkSession = settingsSession();
  const accountId = checkSession();
  mergeSettingsLocal(patch, 2);
  await DiscordService.updateFrecencySettings(accountId, patch).finally(checkSession);
}

export const updateGuildSettings = (guildId: string | null, edit: GuildEdit) =>
  queueGuildSettings(guildId, edit, (patch) => api("PATCH", `/users/@me/guilds/${guildId ?? "@me"}/settings`, patch));

export async function toggleCategoryCollapsed(guildId: string, categoryId: string): Promise<void> {
  const collapsed = getChannelOverrides(guildId)[categoryId]?.collapsed !== true;
  await updateGuildSettings(guildId, () => ({ channel_overrides: { [categoryId]: { collapsed } } }));
}

export async function collapseCategories(guildId: string, categoryIds: readonly string[]): Promise<void> {
  await updateGuildSettings(guildId, () => ({ channel_overrides: Object.fromEntries(categoryIds.map((id) => [id, { collapsed: true }])) }));
}

export interface UserProfile {
  user: User;
  application?: Omit<DirectoryApplication, "name"> & { name?: string; popular_application_command_ids?: string[] | null };
  private?: boolean;
  user_profile?: Record<string, unknown>;
  guild_member?: Record<string, unknown>;
  guild_member_profile?: Record<string, unknown>;
  mutual_guilds?: { id: string; nick: string | null }[];
  mutual_friends?: User[];
  mutual_friends_count?: number;
  badges?: unknown[];
  connected_accounts?: unknown[];
  application_role_connections?: unknown[];
  premium_type?: number;
  premium_since?: string | null;
  [key: string]: unknown;
}

export async function fetchUserProfile(userId: string, o: { guildId?: string; bot?: boolean; type?: "popout" | "modal" | "embed" | "activity"; signal?: AbortSignal } = {}) {
  const self = userId === getCurrentUserId();
  const modal = o.type === "modal";
  const embed = o.type === "embed";
  const activity = o.type === "activity";
  const withFriends = embed || (!activity && !modal && !self && o.bot !== true);
  const query: Record<string, string[]> = {
    with_mutual_guilds: [String(!activity && (embed || modal || !self))],
    with_mutual_friends: [String(withFriends)],
    with_mutual_friends_count: [String(modal && !withFriends)],
  };
  if (!embed && !activity) query.type = [o.type ?? "popout"];
  if (o.guildId != null) query.guild_id = [o.guildId];
  const profile = await api<UserProfile>("GET", `/users/${userId}/profile`, undefined, query, undefined, o.signal);
  if (profile.user?.id !== userId) throw new Error("Discord returned a different user’s profile.");
  return profile;
}

