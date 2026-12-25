import { announce } from "@/components/common/announce";
import { spotifyInvite } from "@/discord/spotify";
import { ChannelType, RelationshipType, type Activity, type Channel, type Message, type User, type VoiceState } from "@/discord/types";
import { messageStickers } from "@/utils/stickers";
import { t } from "@/i18n";
import { AppService, type NotificationPreview, type NotificationTarget } from "@/platform/native";
import { isAndroid } from "@/platform/phone";
import { assetURL, displayAvatarURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { compareIds, createNonce } from "@/utils/snowflake";
import { isHistoryMessage, MessageFlags, MessageType, previewEmbed, richFields, showsEmbeds } from "@/views/chat/constants";
import { useSettingsRuntime } from "@/views/settings/runtime";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { defineStore, readJSON, touch, writeJSON, type Versioned } from "./core";
import { on, onDispatch } from "./dispatcher";
import { getChannel, getForumParent, isHiddenConversation, isThread, isVoiceChannel, useChannelStore } from "./channel";
import { canReadHistory, channelBarrier } from "./channelAccess";
import { isChangelogMessage, useChangelog } from "./changelog";
import { getAlertEvent } from "./actions/events";
import { getAlertStage } from "./actions/stage";
import { getLocalVoiceState } from "./actions/voiceStatus";
import { Active } from "./events";
import { getGuild, getGuilds, getRole, useGuildStore } from "./guild";
import { getMember, useMemberStore } from "./member";
import { getGuildUnreadState, getPrivateMentionCount, isChatFocused, isWindowFocused, mentionsUser, useAlwaysMarkRead, useReadStateStore } from "./readState";
import { getRelationship, isBlockedOrIgnored, useRelationshipStore } from "./relationship";
import { getPendingFriendCount, useStartupFacts } from "./startupFacts";
import { getSelectedChannelId } from "./selected";
import { checkSpeech, isViewingChannel, speakMessage, watchSpeech } from "./speech";
import { seasonalSound, watchSoundPack } from "./soundPack";
import { useSavedMessages, type SavedMessage } from "./savedMessages";
import { getStage } from "./stage";
import { getCurrentUser, getCurrentUserId, getUser, useUserStore } from "./user";
import * as ugs from "./userGuildSettings";
import { getStatusSetting, isQuietMode, setting, useUserSettingsStore } from "./userSettings";
import { getVoiceState } from "./voiceState";
import { currentUserInRestrictedHours, useRestrictedHours } from "./restrictedHours";
import { systemText } from "./systemText";

export interface NotificationSettings {
  desktopType: "ALL" | "NEVER";
  ttsType: "ALL_CHANNELS" | "SELECTED_CHANNEL" | "NEVER";
  disableAllSounds: boolean;
  disabledSounds: string[];
  disableUnreadBadge: boolean;
  disableMentionBadge: boolean;
  taskbarFlash: boolean;
  notifyMessagesInSelectedChannel: boolean;
  screenDowntimeReminder: boolean;
}

const SETTINGS_KEY = "notifications";
const DEFAULTS: NotificationSettings = {
  desktopType: "ALL",
  ttsType: "NEVER",
  disableAllSounds: false,
  disabledSounds: [],
  disableUnreadBadge: false,
  disableMentionBadge: false,
  taskbarFlash: true,
  notifyMessagesInSelectedChannel: false,
  screenDowntimeReminder: true,
};

interface NotificationSettingsState extends Versioned {
  settings: NotificationSettings;
}

export const useNotificationSettingsStore = defineStore<NotificationSettingsState>(() => ({
  v: 0,
  settings: { ...DEFAULTS, ...readJSON<Partial<NotificationSettings>>(SETTINGS_KEY, {}) },
}));

export const getNotificationSettings = () => useNotificationSettingsStore.getState().settings;

export function setNotificationSettings(patch: Partial<NotificationSettings>): void {
  const settings = { ...getNotificationSettings(), ...patch };
  writeJSON(SETTINGS_KEY, settings);
  useNotificationSettingsStore.setState({ settings });
  touch(useNotificationSettingsStore);
}

export function isSoundDisabled(sound: string): boolean {
  const s = getNotificationSettings();
  const prefs = useStreamerMode.getState();
  return (prefs.enabled && prefs.disableSounds) || s.disableAllSounds || s.disabledSounds.includes(sound);
}

const SPAMMER_FLAG = 1 << 20;
const SELF_MENTIONABLE_SYSTEM: ReadonlySet<number> = new Set([MessageType.POLL_RESULT]);

const isDND = () => getStatusSetting() === "dnd";
const isManaged = (c: Channel) => c.application_id != null && c.type === ChannelType.GROUP_DM;

function allowNoMessages(c: Channel): boolean {
  return (
    ugs.isGuildOrCategoryOrChannelMuted(c.guild_id, c.id) ||
    ugs.resolvedMessageNotifications(c) === ugs.MessageNotifications.NO_MESSAGES ||
    (ugs.isOptInEnabled(c.guild_id) && !ugs.isChannelOrParentOptedIn(c))
  );
}

function allowAllMessages(c: Channel): boolean {
  return (
    !ugs.isGuildOrCategoryOrChannelMuted(c.guild_id, c.id) &&
    ugs.resolvedMessageNotifications(c) === ugs.MessageNotifications.ALL_MESSAGES &&
    (!ugs.isOptInEnabled(c.guild_id) || ugs.isChannelOrParentOptedIn(c))
  );
}

function canNotifyFrom(me: User, author: User | undefined, c: Channel, ignoreSameUser: boolean): boolean {
  if (currentUserInRestrictedHours() || isManaged(c) || isHiddenConversation(c) || isDND() || isQuietMode()) return false;
  if (c.guild_id != null && getGuild(c.guild_id)?.joined_at === null) return false;
  if (author) {
    if ((((author.public_flags ?? 0) | (author.flags ?? 0)) & SPAMMER_FLAG) !== 0) return false;
    if (!ignoreSameUser && author.id === me.id) return false;
    if (isBlockedOrIgnored(author.id)) return false;
  }
  return true;
}

function canNotify(me: User, author: User | undefined, c: Channel, ignoreSameUser: boolean): boolean {
  return canNotifyFrom(me, author, c, ignoreSameUser) && !allowNoMessages(c);
}

export function shouldAlertCall(channel: Channel, author: User | undefined): boolean {
  const me = getCurrentUser();
  return !!me && canNotify(me, getUser(author?.id) ?? author, channel, false);
}

export function shouldNotify(m: Message, includeSelectedChannel: boolean): boolean {
  if (m.type === MessageType.CALL || !isHistoryMessage(m)) return false;
  if (((m.flags ?? 0) & MessageFlags.SUPPRESS_NOTIFICATIONS) !== 0) return false;
  let c = getChannel(m.channel_id);
  if (m.type === MessageType.THREAD_STARTER_MESSAGE) c = getChannel(c?.parent_id);
  const me = getCurrentUser();
  const author = getUser(m.author?.id) ?? m.author;
  if (c == null || me == null || author == null) return false;
  if (c.type === ChannelType.GROUP_DM && m.type === MessageType.RECIPIENT_REMOVE) return false;
  if (!canNotify(me, author, c, SELF_MENTIONABLE_SYSTEM.has(m.type))) return false;
  if (!includeSelectedChannel && isViewingChannel(c.id)) return false;
  if (isThread(c)) {
    const level = ugs.threadNotificationSetting(c);
    if (level === ugs.ThreadMemberFlags.NO_MESSAGES) return false;
    return level === ugs.ThreadMemberFlags.ALL_MESSAGES || mentionsUser(m, me.id, false, false);
  }
  if (allowAllMessages(c) && (!isVoiceChannel(c) || getLocalVoiceState(c.guild_id)?.channel_id === c.id)) return true;
  return mentionsUser(m, me.id, ugs.isSuppressEveryoneEnabled(c.guild_id), ugs.isSuppressRolesEnabled(c.guild_id));
}

export function shouldNotifyInSelectedChannel(m: Message): boolean {
  if (currentUserInRestrictedHours()) return false;
  if (m.type === MessageType.CALL || !isHistoryMessage(m)) return false;
  if (getSelectedChannelId() !== m.channel_id) return false;
  let c = getChannel(m.channel_id);
  if (m.type === MessageType.THREAD_STARTER_MESSAGE) c = getChannel(c?.parent_id);
  const me = getCurrentUser();
  const author = getUser(m.author?.id) ?? m.author;
  if (c == null || me == null || author == null || isManaged(c) || isHiddenConversation(c)) return false;
  if (((author.public_flags ?? 0) & SPAMMER_FLAG) !== 0 || isBlockedOrIgnored(author.id) || author.id === me.id) return false;
  if (isThread(c) && ugs.threadNotificationSetting(c) === ugs.ThreadMemberFlags.NO_MESSAGES) return false;
  return !isDND() && !isQuietMode() && !allowNoMessages(c);
}

const isolate = (s: string | null | undefined) => (s == null || s === "" ? (s ?? "") : `\u2068${s}\u2069`);

function channelLabel(c: Channel, prefix: boolean): string {
  const name = c.name ?? "";
  switch (c.type) {
    case ChannelType.DM: {
      const other = getUser(c.recipient_ids?.[0] ?? c.recipients?.[0]?.id);
      const n = other == null ? "???" : displayName(other, null, getRelationship(other.id));
      return prefix ? `@${n}` : n;
    }
    case ChannelType.GROUP_DM:
      return name !== "" ? name : (c.recipients ?? []).map((u) => displayName(u, null, getRelationship(u.id))).join(", ");
    case ChannelType.GUILD_TEXT:
    case ChannelType.GUILD_ANNOUNCEMENT:
    case ChannelType.GUILD_FORUM:
    case ChannelType.GUILD_MEDIA:
      return prefix ? `#${name}` : name;
    default:
      return prefix && isThread(c) ? `"${name}"` : name;
  }
}

function channelContext(c: Channel, parent?: Channel): string {
  const p = parent != null ? `, ${isolate(channelLabel(parent, false))}` : "";
  return `${isolate(channelLabel(c, true))}${p}`;
}

export function unparseContent(content: string, guildId: string | null | undefined): string {
  return content
    .replaceAll(/<@!?(\d+)>/g, (whole, id: string) => {
      const u = getUser(id);
      return u == null ? whole : `@${displayName(u, getMember(guildId, id))}`;
    })
    .replaceAll(/<@&(\d+)>/g, (whole, id: string) => {
      const r = guildId != null ? getRole(guildId, id) : undefined;
      return r == null ? whole : `@${r.name}`;
    })
    .replaceAll(/<#(\d+)>/g, (whole, id: string) => {
      const c = getChannel(id);
      return c == null ? whole : `#${c.name ?? ""}`;
    })
    .replaceAll(/<a?:(\w+):\d+>/g, ":$1:");
}

function fallbackBody(m: Message): string {
  const e = showsEmbeds(m.flags) ? m.embeds.find(previewEmbed) : undefined;
  if (e != null) {
    if (e.description != null) return e.title != null ? `${e.title} ${e.description}` : e.description;
    if (e.title != null) return e.title;
    const f = richFields(e)?.[0];
    if (f != null) return `${f.name} ${f.value}`;
  }
  if (((m.flags ?? 0) & MessageFlags.IS_VOICE_MESSAGE) !== 0) return t("slFYgi");
  const a = m.attachments[0];
  return a != null ? t("51OkwL", { filename: a.filename }) : "";
}

function messageBody(m: Message, c: Channel, user: string): string {
  if (m.message_reference?.type === 1) return t("9ddYKt");
  if (m.activity && !m.activity_instance) {
    const dm = c.type === ChannelType.DM, group = c.type === ChannelType.GROUP_DM;
    if (spotifyInvite(m)) return t(dm ? "WeiMTW" : group ? "qsODhp" : "SaDdmN", { user });
    const game = m.application?.name;
    if (game && m.application?.id && (m.application_id == null || m.application_id === m.application.id)) {
      if (m.activity.type === 1) return t(dm ? "Fy7rJN" : group ? "c6KHWJ" : "E8CgCh", { user, game });
      if (m.activity.type === 5) return t("/TD0la", { user, game });
    }
  }
  const sticker = messageStickers(m)?.[0];
  if (sticker) return t("zY4v1B", { stickerName: sticker.name });
  if (m.poll != null) return t("ImizdM", { question: m.poll.question.text });
  if (m.type === MessageType.POLL_RESULT) {
    const q = m.embeds[0]?.fields?.find((f) => f.name === "poll_question_text")?.value ?? "";
    return t("9WrecI", { question: q });
  }
  if (m.components?.[0]?.type === 20) return t("HWnMTQ");
  const body = systemText(m, c) ?? unparseContent(m.content, c.guild_id);
  return body.length > 0 ? body : fallbackBody(m);
}

export function notificationContent(c: Channel, m: Message, author: User): NotificationPreview {
  const name = displayName(author, getMember(c.guild_id, author.id), c.guild_id == null ? getRelationship(author.id) : null);
  let context: string | undefined;
  if (c.type === ChannelType.GROUP_DM) {
    if (!(isManaged(c) && author.bot === true && name === channelLabel(c, false))) context = channelContext(c);
  } else if (c.guild_id != null) {
    const parent = getChannel(c.parent_id);
    if (m.type === MessageType.THREAD_STARTER_MESSAGE && parent != null) context = channelContext(parent, getChannel(parent.parent_id));
    else context = channelContext(c, parent);
  }
  const body = messageBody(m, c, name);
  if (isAndroid) return { ...notificationPreview(name, body), conversation: context && notificationPreview(context, "").title };
  return notificationPreview(context ? `${isolate(name)} (${context})` : name, body);
}

function notificationPreview(title: string, body: string) {
  if (hideInstantInvites(useStreamerMode.getState())) return { title: redactInvites(title), body: redactInvites(body) };
  return { title, body };
}

export const MESSAGE_SOUND = "message1";
export const RING_SOUND = "call_ringing";
export const OUTGOING_RING_SOUND = "call_calling";
export const SELECTED_CHANNEL_SOUND = "message3";
const NOTIFICATION_VOLUME = 0.4;
export const SOUND_FILES = {
  message1: "3ed22d14f3c30bc4.mp3", message3: "4f53c2f31ea0cdd8.mp3",
  message2: "91f9f6fa8cc9ea5c.mp3", mention2: "e0a0235d2fa32496.mp3",
  call_ringing: "c2a7111bb44b8da0.mp3", call_calling: "5146737af413d88e.mp3",
  ptt_start: "f5c8ec31889c5317.mp3", ptt_stop: "34b5969be3a063ba.mp3",
  deafen: "529ff198eac567af.mp3", undeafen: "b150f03c89944403.mp3",
  mute: "2d3b4ba32c34c862.mp3", unmute: "e74c4a06134a20e4.mp3",
  user_join: "b135ff6c8e091b43.mp3", user_leave: "7b9a183742515fc2.mp3",
  user_moved: "4003230e4086b680.mp3", disconnect: "dd0911025fe00b2e.mp3",
  reconnect: "7dfc49b36dea3a6c.mp3",
  stage_waiting: "7458c5c3bc415b01.mp3",
  hang_status_select: "c27233e99b338a12.mp3", discodo: "cb85be48267eb1b4.mp3",
  camera_on: "855607d0932ea396.mp3", camera_off: "b1dd204729fe78b4.mp3",
  stream_started: "abe52a3c92953edb.mp3", stream_ended: "cbff07b5a83e0321.mp3",
  stream_user_joined: "3d2af2764581bb2e.mp3", stream_user_left: "24ae9dc0184bd570.mp3",
  activity_launch: "a71f183dc4de32a3.mp3", activity_end: "878f7e7f2b3bf972.mp3",
  activity_user_join: "31d2551c00b7c91e.mp3", activity_user_left: "9f34f40112215f5e.mp3",
  poggermode_enabled: "4b5c35a2c125196f.mp3", poggermode_applause: "16d261c6a0cb8080.mp3",
  poggermode_achievement_unlock: "46354b113608483f.mp3",
};

export type AlertSound = keyof typeof SOUND_FILES;

export function soundURL(name: AlertSound) {
  return assetURL(seasonalSound(name) ?? SOUND_FILES[name]);
}

let lastSoundAt = 0;

export function playSound(name: keyof typeof SOUND_FILES, volume = NOTIFICATION_VOLUME): void {
  if (typeof Audio === "undefined" || isSoundDisabled(name === SELECTED_CHANNEL_SOUND ? MESSAGE_SOUND : name)) return;
  if (name === MESSAGE_SOUND || name === SELECTED_CHANNEL_SOUND) {
    const now = Date.now();
    if (now - lastSoundAt < 1000) return;
    lastSoundAt = now;
  }
  const audio = new Audio(soundURL(name));
  audio.volume = volume;
  audio.play().catch((err: unknown) => console.warn(`[notifications] sound ${name} did not play`, err));
}

function shouldSpeak(m: Message): boolean {
  const settings = getNotificationSettings();
  if ((!m.tts && settings.ttsType === "NEVER") || settings.disableAllSounds) return false;
  if (m.state != null || ((m.flags ?? 0) & (MessageFlags.SUPPRESS_NOTIFICATIONS | MessageFlags.EPHEMERAL | MessageFlags.LOADING)) !== 0) return false;
  const me = getCurrentUser();
  const c = getChannel(m.channel_id);
  if (!me || !c || !m.author) return false;
  const selected = isViewingChannel(c.id);
  const command = m.tts && selected && setting("textAndImages", "enableTtsCommand") !== false;
  const readAll = settings.ttsType === "ALL_CHANNELS" || (selected && settings.ttsType === "SELECTED_CHANNEL");
  return (command || readAll) && canNotify(me, getUser(m.author.id) ?? m.author, c, command);
}

let active = false;

export const coveredByPush = () => isAndroid && globalThis.document?.visibilityState === "hidden";

export function handleMessageCreate(m: Message): void {
  if (coveredByPush()) return;
  const c = getChannel(m.channel_id);
  const author = getUser(m.author?.id) ?? m.author;
  const me = getCurrentUser();
  if (c == null || author == null || me == null) return;
  if (channelBarrier(c, c.guild_id ?? null)) return;
  if (m.type === MessageType.CHANGELOG && (!isChangelogMessage(m, c) || !m.changelog_id || m.changelog_id !== useChangelog.getState().latestId)) return;
  if (shouldSpeak(m)) speakMessage(m, true);
  const focused = isChatFocused();
  const notify = shouldNotify(m, !focused);
  const settings = getNotificationSettings();
  const selected = settings.notifyMessagesInSelectedChannel && shouldNotifyInSelectedChannel(m);
  if ((!notify && !selected) || repeated(m.id)) return;
  if (selected || !isAndroid || !showsNotifications()) playSound(selected ? SELECTED_CHANNEL_SOUND : MESSAGE_SOUND);
  if (!selected) showNotification({ accountId: me.id, channelId: c.id, messageId: m.id }, () => ({
    ...notificationContent(c, m, author), icon: displayAvatarURL(author, getMember(c.guild_id, author.id), c.guild_id, false, 80),
  }));
}

const HANDLED_LIMIT = 200;
const handled = new Set<string>();

function repeated(messageId: string): boolean {
  if (handled.has(messageId)) return true;
  handled.add(messageId);
  if (handled.size > HANDLED_LIMIT) for (const oldest of handled) { handled.delete(oldest); break; }
  return false;
}

function notificationsEnabled(): boolean {
  const prefs = useStreamerMode.getState();
  return !(prefs.enabled && prefs.disableNotifications) && getNotificationSettings().desktopType !== "NEVER";
}

const showsNotifications = () => !currentUserInRestrictedHours() && notificationsEnabled();

function watchPushSettings(): () => void {
  let previous = "";
  function sync() {
    const settings = { enabled: notificationsEnabled(), hideInvites: hideInstantInvites(useStreamerMode.getState()), silent: isSoundDisabled(MESSAGE_SOUND) };
    const next = JSON.stringify(settings);
    if (next === previous) return;
    previous = next;
    AppService.setPushSettings(settings).catch((err: unknown) => console.error("[notifications] saving the push settings failed", err));
  }
  const offs = [useNotificationSettingsStore.subscribe(sync), useStreamerMode.subscribe(sync)];
  sync();
  return () => { for (const off of offs) off(); };
}

const notified = new Map<string, string>();

function clearRead() {
  const accountId = getCurrentUserId();
  if (!accountId) return;
  const { states } = useReadStateStore.getState();
  const readUnseen = useAlwaysMarkRead.getState().on && !coveredByPush();
  for (const [channelId, messageId] of notified) {
    const read = messageId !== "" && compareIds(states.get(channelId)?.ackMessageId, messageId) >= 0;
    const viewing = isViewingChannel(channelId);
    if (!(viewing && isChatFocused()) && (!read || (viewing && readUnseen))) continue;
    notified.delete(channelId);
    AppService.clearNotifications(accountId, channelId).catch((err: unknown) => console.error("[notifications] clearing failed", err));
  }
}

function rememberNotified(target: NotificationTarget) {
  if (!active || !("messageId" in target)) return;
  notified.set(target.channelId, target.kind ? notified.get(target.channelId) ?? "" : target.messageId);
  clearRead();
}

function readShown() {
  const accountId = getCurrentUserId();
  if (accountId) AppService.notifiedChannels(accountId).then((channels) => {
    if (!active || accountId !== getCurrentUserId()) return;
    for (const [channelId, messageId] of Object.entries(channels ?? {})) {
      const known = notified.get(channelId);
      if (known === undefined || (messageId !== "" && compareIds(messageId, known) > 0)) notified.set(channelId, messageId);
    }
    clearRead();
  }).catch((err: unknown) => console.error("[notifications] reading shown notifications failed", err));
}

function watchNotified(): () => void {
  const onFocus = isAndroid ? readShown : clearRead;
  readShown();
  globalThis.addEventListener?.("focus", onFocus);
  return () => {
    globalThis.removeEventListener?.("focus", onFocus);
    notified.clear();
    handled.clear();
  };
}

function showNotification(target: NotificationTarget, preview: () => NotificationPreview) {
  const settings = getNotificationSettings();
  if (!showsNotifications() || coveredByPush()) return;
  const flash = !isWindowFocused() && settings.taskbarFlash;
  const unavailable = useSettingsRuntime.getState().boot?.desktopNotifications === false;
  if (unavailable && !flash) return;
  const silent = isAndroid ? isSoundDisabled(MESSAGE_SOUND) : undefined;
  AppService.notify({ ...target, ...(unavailable ? { title: "", body: "" } : preview()), flash, silent })
    .then(() => rememberNotified(target))
    .catch((err: unknown) => console.error("[notifications] notify failed", err));
}

on<Message>("MESSAGE_CREATE", (m) => {
  if (active) handleMessageCreate(m);
});

function friendAlert(kind: "friend-request" | "friend-accepted", id: string) {
  const accountId = getCurrentUserId(), user = getUser(id);
  if (!active || !accountId || !user) return;
  const { username } = user, request = kind === "friend-request";
  announce(t(request ? "zH0kC7" : "/+7xky", { username }));
  showNotification({ kind, accountId, resourceId: id }, () => ({ title: username, body: t(request ? "t3+Af3" : "MYr3Ka") }));
}
on<{ id: string; type: number }>("RELATIONSHIP_ADD", ({ id, type }) => {
  if (type === RelationshipType.INCOMING_REQUEST && getRelationship(id)?.user_ignored !== true) friendAlert("friend-request", id);
});
on<{ id: string }>("FRIEND_REQUEST_ACCEPTED", ({ id }) => friendAlert("friend-accepted", id));

on<{ user_id: string; activity: Activity }>("ACTIVITY_START", ({ user_id: id, activity }) => {
  const accountId = getCurrentUserId(), user = getUser(id);
  if (!active || !accountId || !user || activity.type !== 0 || getNotificationSettings().desktopType === "NEVER" ||
    isDND() || isQuietMode() || currentUserInRestrictedHours()) return;
  playSound("message2");
  showNotification({ kind: "friend-playing", accountId, resourceId: id }, () => ({
    title: t("XoTWsI"), body: t("o4Aipn", { username: displayName(user), gameName: activity.name }),
  }));
});

on<{ title: string; subtitle: string }>("RESTRICTED_HOURS_WARNING", ({ title, subtitle }) => {
  const accountId = getCurrentUserId();
  if (!active || accountId == null || !getNotificationSettings().screenDowntimeReminder || !desktopAlertsEnabled()) return;
  showNotification({ kind: "restricted-hours", accountId }, () => ({ title, body: subtitle }));
});

function notifyForumPost(id: string) {
  const post = getChannel(id);
  const me = getCurrentUser();
  if (!me || !post?.guild_id) return;
  const parent = getForumParent(post);
  const author = getUser(post.owner_id);
  const guild = getGuild(post.guild_id);
  if (!parent || !author || !guild || !canNotifyFrom(me, author, parent, false)) return;
  if (!ugs.notifyNewForumPosts(parent) || ugs.isGuildOrCategoryOrChannelMuted(guild.id, parent.id)) return;
  if (isChatFocused() && isViewingChannel(parent.id)) return;
  if (channelBarrier(parent, guild.id) || channelBarrier(post, guild.id)) return;
  showNotification({ accountId: me.id, channelId: id, messageId: id, kind: "forum" }, () => notificationPreview(
    t("2IGVl5", { guildName: guild.name, channelName: channelLabel(parent, false) }),
    t("jPhTvT", { channelName: channelLabel(post, false), userUsername: displayName(author, getMember(guild.id, author.id)) }),
  ));
}

function desktopAlertsEnabled() {
  const stream = useStreamerMode.getState();
  return getNotificationSettings().desktopType === "ALL" && !(stream.enabled && stream.disableNotifications) &&
    !isDND() && !isQuietMode() && !currentUserInRestrictedHours();
}

interface StageAnnouncement {
  id: string;
  guild_id: string;
  channel_id: string;
  host_id?: string;
  send_start_notification?: boolean;
}

interface EventAnnouncement {
  id: string;
  guild_id: string;
  host_id?: string;
  status?: number;
  notification_type?: number;
}

const EVENT_START = 1;

function watchLiveAlerts() {
  const announced = new Set<string>();
  let lastInvite: string | undefined;

  function stageStart({ id, guild_id, channel_id, host_id, send_start_notification }: StageAnnouncement) {
    if (!send_start_notification || announced.has(id) || !desktopAlertsEnabled()) return;
    const me = getCurrentUser();
    const host = getUser(host_id);
    const guild = getGuild(guild_id);
    if (!me || !host || !guild || getVoiceState(guild_id, me.id)?.channel_id === channel_id) return;
    const room = getAlertStage(guild_id, channel_id, id, me.id, false);
    if (!room || !canNotify(me, host, room.channel, false)) return;
    announced.add(id);
    showNotification({ kind: "stage", accountId: me.id, guildId: guild_id, channelId: channel_id, resourceId: id }, () => notificationPreview(
      t("bZ4Okd", { guildName: guild.name }),
      t("qTelnO", { username: displayName(host, getMember(guild_id, host.id)), topic: room.stage.topic }),
    ));
  }

  function eventStart({ id, guild_id, host_id, notification_type, status }: EventAnnouncement) {
    if (status != null && status !== Active) {
      announced.delete(id);
      return;
    }
    if (notification_type !== EVENT_START || announced.has(id) || !desktopAlertsEnabled()) return;
    const me = getCurrentUser();
    const guild = getGuild(guild_id);
    const event = getAlertEvent(guild_id, id);
    if (!me || !guild || guild.joined_at === null || !event) return;
    const channelId = event.channel_id ?? undefined;
    let username: string | undefined;
    if (channelId) {
      if (getVoiceState(guild_id, me.id)?.channel_id === channelId) return;
      const host = getUser(host_id);
      if (!host || isBlockedOrIgnored(host.id)) return;
      username = displayName(host, getMember(guild_id, host.id));
    }
    announced.add(id);
    showNotification({ kind: "event", accountId: me.id, guildId: guild_id, channelId, resourceId: id }, () => notificationPreview(
      t("bOu6Wn", { guildName: guild.name }),
      username == null ? t("mYyaRB", { topic: event.name }) : t("GV9L8u", { topic: event.name, username }),
    ));
  }

  function invitation(state: VoiceState) {
    const { guild_id, channel_id, user_id, request_to_speak_timestamp } = state;
    if (!guild_id || !channel_id || !request_to_speak_timestamp || state.suppress || user_id !== getCurrentUserId()) return;
    if (getLocalVoiceState(guild_id) !== state) return;
    const stage = getStage(channel_id);
    if (!stage) return;
    const key = `${stage.id}:${request_to_speak_timestamp}`;
    if (key === lastInvite) return;
    lastInvite = key;
    if (!desktopAlertsEnabled()) return;
    const room = getAlertStage(guild_id, channel_id, stage.id, user_id, true);
    if (!room) return;
    showNotification({ kind: "stage-invite", accountId: user_id, guildId: guild_id, channelId: channel_id, resourceId: stage.id }, () => {
      const channelName = channelLabel(room.channel, false);
      return notificationPreview(channelName, t("sqnsSP", { channelName, channelTopic: stage.topic }));
    });
  }

  return onDispatch(({ t, d }) => {
    switch (t) {
      case "READY":
        announced.clear();
        lastInvite = undefined;
        break;
      case "STAGE_INSTANCE_UPDATE": stageStart(d as StageAnnouncement); break;
      case "GUILD_SCHEDULED_EVENT_UPDATE": eventStart(d as EventAnnouncement); break;
      case "STAGE_INSTANCE_DELETE":
      case "GUILD_SCHEDULED_EVENT_DELETE":
        announced.delete((d as { id: string }).id);
        break;
      case "VOICE_STATE_UPDATE": invitation(d as VoiceState); break;
      case "VOICE_STATE_UPDATE_BATCH":
        for (const state of (d as { voice_states?: VoiceState[] }).voice_states ?? []) invitation(state);
        break;
    }
  });
}

interface ReactionNotification {
  message: Message;
  reactor_user_id: string;
  title: string;
  body: string;
  tracking_type: string;
}

on<ReactionNotification>("REACTION_NOTIFICATION_SENT", ({ message, reactor_user_id: reactor, title, body, tracking_type }) => {
  if (!active || !message?.id || !reactor || tracking_type == null || typeof title !== "string" || typeof body !== "string") return;
  const me = getCurrentUser();
  if (!me || message.author?.id !== me.id || reactor === me.id || isBlockedOrIgnored(reactor) || !isHistoryMessage(message)) return;
  const channel = getChannel(message.channel_id);
  if (!channel || (message.guild_id != null && message.guild_id !== channel.guild_id)) return;
  const policy = setting("notifications", "reactionNotifications") ?? "NOTIFICATIONS_ENABLED";
  if (policy !== "NOTIFICATIONS_ENABLED" && !(policy === "ONLY_DMS" && channel.guild_id == null)) return;
  if (isChatFocused() && isViewingChannel(channel.id)) return;
  if (!canReadHistory(channel) || !canNotify(me, me, channel, true)) return;
  if (isThread(channel) && ugs.threadNotificationSetting(channel) === ugs.ThreadMemberFlags.NO_MESSAGES) return;
  showNotification({ accountId: me.id, channelId: channel.id, messageId: message.id, kind: "reaction" }, () => notificationPreview(title, body));
});

export function computeBadge(): number {
  let mentions = getPrivateMentionCount();
  let anyGuildUnread = false;
  for (const g of getGuilds()) {
    const s = getGuildUnreadState(g.id);
    mentions += s.highImportanceMentionCount;
    anyGuildUnread ||= s.unread;
  }
  const count = mentions + getPendingFriendCount();
  const { disableUnreadBadge, disableMentionBadge } = getNotificationSettings();
  if (count > 0 && !disableMentionBadge) return count;
  return (count > 0 || anyGuildUnread) && !disableUnreadBadge ? -1 : 0;
}

let releaseSettings = Promise.resolve();

function watchReleaseAlerts(): () => void {
  let account: string | null = null;
  let previous: "off" | "banner" | "flash" | undefined;
  function apply(id: string, mode: "off" | "banner" | "flash") {
    if (id === account && mode === previous) return;
    account = id;
    previous = mode;
    releaseSettings = releaseSettings.then(() => AppService.setReleaseAlerts(id, mode !== "off", mode === "flash"))
      .catch((err: unknown) => console.error("[notifications] update preferences failed", err));
  }
  function sync() {
    const id = getCurrentUserId();
    if (id == null) {
      if (account) apply(account, "off");
      return;
    }
    apply(id, !desktopAlertsEnabled() ? "off" : getNotificationSettings().taskbarFlash ? "flash" : "banner");
  }
  const offs = [useNotificationSettingsStore, useUserSettingsStore, useStreamerMode, useRestrictedHours].map((s) => s.subscribe(sync));
  offs.push(useUserStore.subscribe((next, prev) => {
    if (next.currentUserId !== prev.currentUserId) sync();
  }));
  sync();
  return () => {
    for (const off of offs) off();
    if (account) apply(account, "off");
  };
}

const WEEK = 7 * 86_400_000;

function reminderDue({ save_data, message }: SavedMessage) {
  const accountId = getCurrentUserId(), channel = getChannel(save_data.channel_id);
  if (!accountId || !channel || !message?.author || !desktopAlertsEnabled() || channelBarrier(channel, channel.guild_id ?? null)) return;
  const author = getUser(message.author.id) ?? message.author;
  showNotification({ accountId, channelId: channel.id, messageId: message.id, kind: "reminder" },
    () => ({ title: t("IjZJB5"), body: notificationContent(channel, message, author).body }));
}

function watchReminders() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  function schedule() {
    clearTimeout(timer);
    const { session } = useSavedMessages.getState();
    const now = Date.now();
    let next: { id: string; due: number } | undefined;
    for (const { save_data } of session.records.values()) {
      const due = save_data.due_at ? Date.parse(save_data.due_at) : NaN;
      if (due > now && due <= now + WEEK && !(next && next.due <= due)) next = { id: save_data.message_id, due };
    }
    if (!next) return;
    const { id, due } = next;
    timer = setTimeout(() => {
      const row = session === useSavedMessages.getState().session ? session.records.get(id) : undefined;
      if (row) reminderDue(row);
      schedule();
    }, due - now);
  }
  schedule();
  const off = useSavedMessages.subscribe(schedule);
  return () => { off(); clearTimeout(timer); };
}

export function startNotifications(): () => void {
  active = true;
  let last: number | null = null;
  let queued = false;
  let stopped = false;
  const sync = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      if (stopped) return;
      queued = false;
      checkSpeech(shouldSpeak);
      clearRead();
      const badge = computeBadge();
      if (badge === last) return;
      last = badge;
      AppService.setBadge(badge).catch((err: unknown) => console.error("[notifications] setBadge failed", err));
    });
  };
  const stores = [
    useReadStateStore,
    useStartupFacts,
    useRelationshipStore,
    useChannelStore,
    useGuildStore,
    useMemberStore,
    useUserStore,
    ugs.useUserGuildSettingsStore,
    useNotificationSettingsStore,
    useUserSettingsStore,
    useRestrictedHours,
  ];
  const offs = stores.map((s) => s.subscribe(sync));
  offs.push(watchSoundPack(), watchReleaseAlerts(), watchLiveAlerts(), watchReminders(), watchNotified(), watchSpeech(), onDispatch(({ t, d }) => {
    if (t !== "THREAD_CREATE") return;
    const event = d as { id: string; newly_created?: boolean };
    if (event.newly_created === true) notifyForumPost(event.id);
  }));
  if (isAndroid) offs.push(watchPushSettings());
  sync();
  if (!isAndroid && getNotificationSettings().desktopType === "ALL") {
    AppService.allowNotifications().catch((err: unknown) => console.error("[notifications] asking for permission failed", err));
  }
  return () => {
    active = false;
    stopped = true;
    for (const off of offs) off();
    AppService.setBadge(0).catch((err: unknown) => console.error("[notifications] clearing badge failed", err));
  };
}

export async function notifyFromExtension(ext: string, { title, body, path }: { title: string; body: string; path?: string }): Promise<void> {
  const accountId = getCurrentUserId();
  if (!accountId || !showsNotifications()) return;
  await AppService.notify({ kind: "extension", accountId, resourceId: createNonce(), path, title, body, conversation: ext, flash: false });
}
