import { ChannelType, type Channel, type ForumTag, type User } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { getChannel, getGuild, getRole, getUser } from "@/stores";
import { Trigger } from "@/stores/actions/autoModRules";
import type { AuditChange, AuditSource } from "@/stores/actions/moderation";
import { isThread } from "@/stores/channel";
import { useStageStore } from "@/stores/stage";
import { formatDate, timestampFromId, userTag } from "@/utils";
import { hasPermission, parsePermissions, Permissions, type PermissionName } from "@/utils/permissions";
import locales from "@/views/settings/locales.json";
import { Action, deletedKey, type AuditLog, type DeletedTargets } from "./records";

export interface AuditContext extends AuditSource {
  guildId: string;
  deleted: DeletedTargets;
}

export interface ResolvedChange extends AuditChange {
  subtarget?: string;
}

export interface ResolvedLog extends AuditLog {
  user?: User;
  target: User | string;
  channel?: Channel | string;
  member?: User;
  subtarget?: string;
  changes: ResolvedChange[];
}

export const findUser = ({ users }: AuditSource, id: string | null | undefined) => id == null ? undefined : getUser(id) ?? users.get(id);

const hashTypes = new Set<number>([ChannelType.GUILD_TEXT, ChannelType.GUILD_ANNOUNCEMENT, ChannelType.GUILD_FORUM, ChannelType.GUILD_MEDIA, ChannelType.GUILD_APP]);

export function channelName(channel: Channel): string {
  const name = channel.name ?? "";
  return hashTypes.has(channel.type) ? `#${name}` : isThread(channel) ? `"${name}"` : name;
}

function guildChannel(guildId: string, id: string | null | undefined) {
  const channel = getChannel(id);
  return channel?.guild_id === guildId ? channel : undefined;
}

const channelLabel = (guildId: string, id: string) => {
  const channel = guildChannel(guildId, id);
  return channel && channelName(channel);
};

const fallbackKeys: Partial<Record<AuditLog["targetType"], string>> = {
  user: "nick", invite: "code", integration: "type", stage: "topic", prompt: "id", voiceStatus: "status",
};

function knownTarget({ targetType, targetId: id }: AuditLog, context: AuditContext): User | string | undefined {
  const { guildId, names } = context;
  if (!id) return undefined;
  switch (targetType) {
    case "channel": case "overwrite": case "voiceStatus": return channelLabel(guildId, id);
    case "user": return findUser(context, id);
    case "role": return getRole(guildId, id)?.name;
    case "emoji": return getGuild(guildId)?.emojis.find((emoji) => emoji.id === id)?.name ?? undefined;
    case "sticker": return getGuild(guildId)?.stickers?.find((sticker) => sticker.id === id)?.name;
    case "stage": return [...useStageStore.getState().byChannel.values()].find((stage) => stage.id === id)?.topic;
    case "homeSettings": return t("VbpLyU");
    case "integration": case "webhook": case "event": case "eventException": case "thread": case "command": case "rule": return names.get(id);
    default: return undefined;
  }
}

function resolveTarget(log: AuditLog, context: AuditContext): User | string | null {
  const { targetType, targetId, changes } = log;
  switch (targetType) {
    case "guild": case "home": case "profile": case "onboarding": case "verification": return getGuild(context.guildId)?.name ?? null;
    case "unknown": return null;
  }
  const known = knownTarget(log, context) ?? (targetId ? context.deleted.get(deletedKey(targetType, targetId)) : undefined);
  if (known != null) return known || (targetType === "prompt" ? t("ZNQyiR") : known);
  const change = changes.find(({ key }) => key === (fallbackKeys[targetType] ?? "name"));
  const value = change && (change.new_value || change.old_value);
  return typeof value === "string" || typeof value === "number" ? String(value) : targetId;
}

const flagBits = [1, 2, 4];

function diffFlags({ key, old_value, new_value }: AuditChange): ResolvedChange[] {
  const before = typeof old_value === "number" ? old_value : 0, after = typeof new_value === "number" ? new_value : 0;
  const added = flagBits.filter((bit) => after & bit && !(before & bit)), removed = flagBits.filter((bit) => before & bit && !(after & bit));
  return [...added.length ? [{ key, new_value: added }] : [], ...removed.length ? [{ key, old_value: removed }] : []];
}

const permissionOrder: PermissionName[] = [
  "CREATE_INSTANT_INVITE", "KICK_MEMBERS", "BAN_MEMBERS", "ADMINISTRATOR", "MANAGE_CHANNELS", "MANAGE_GUILD", "CHANGE_NICKNAME", "MANAGE_NICKNAMES",
  "MANAGE_ROLES", "MANAGE_WEBHOOKS", "MANAGE_GUILD_EXPRESSIONS", "CREATE_GUILD_EXPRESSIONS", "VIEW_AUDIT_LOG", "VIEW_CHANNEL", "VIEW_GUILD_ANALYTICS",
  "VIEW_CREATOR_MONETIZATION_ANALYTICS", "MODERATE_MEMBERS", "USE_EMBEDDED_ACTIVITIES", "USE_EXTERNAL_APPS", "SEND_MESSAGES", "SEND_TTS_MESSAGES",
  "MANAGE_MESSAGES", "EMBED_LINKS", "ATTACH_FILES", "READ_MESSAGE_HISTORY", "MENTION_EVERYONE", "USE_EXTERNAL_EMOJIS", "ADD_REACTIONS",
  "USE_APPLICATION_COMMANDS", "MANAGE_THREADS", "CREATE_PUBLIC_THREADS", "CREATE_PRIVATE_THREADS", "USE_EXTERNAL_STICKERS", "SEND_MESSAGES_IN_THREADS",
  "SEND_VOICE_MESSAGES", "SEND_POLLS", "PIN_MESSAGES", "BYPASS_SLOWMODE", "MANAGE_OFFICIAL_MESSAGES", "CONNECT", "SPEAK", "MUTE_MEMBERS",
  "DEAFEN_MEMBERS", "MOVE_MEMBERS", "USE_VAD", "PRIORITY_SPEAKER", "STREAM", "USE_SOUNDBOARD", "USE_EXTERNAL_SOUNDS", "SET_VOICE_CHANNEL_STATUS",
  "REQUEST_TO_SPEAK", "MANAGE_EVENTS", "CREATE_EVENTS",
];

function diffPermissions({ old_value, new_value }: AuditChange, granted: string, removedKey: string): ResolvedChange[] {
  const before = parsePermissions(typeof old_value === "string" ? old_value : 0), after = parsePermissions(typeof new_value === "string" ? new_value : 0);
  const list = (mask: bigint) => permissionOrder.filter((name) => hasPermission(mask, Permissions[name]));
  const added = list(after & ~before), removed = list(before & ~after);
  return [...added.length ? [{ key: granted, new_value: added }] : [], ...removed.length ? [{ key: removedKey, new_value: removed }] : []];
}

const systemFlags: [number, string][] = [[1, "join_notifications"], [2, "premium_subscriptions"], [4, "reminder_notifications"], [8, "join_notification_replies"]];

function diffSystemFlags({ old_value, new_value }: AuditChange): ResolvedChange[] {
  const before = Number(old_value ?? 0), after = Number(new_value ?? 0);
  return systemFlags.filter(([bit]) => (before ^ after) & bit).map(([bit, key]) => ({ key, old_value: !(before & bit), new_value: !(after & bit) }));
}

const tags = (value: unknown) => Array.isArray(value) ? value as ForumTag[] : [];

function tagChange(change: AuditChange): ResolvedChange {
  const before = tags(change.old_value), after = tags(change.new_value);
  const missing = (from: ForumTag[], ids: ForumTag[]) => from.find((tag) => !ids.some(({ id }) => id === tag.id));
  const added = after.length > before.length && missing(after, before);
  if (added) return { key: "available_tag_add", new_value: added };
  const removed = before.length > after.length && missing(before, after);
  if (removed) return { key: "available_tag_delete", new_value: removed };
  for (const old_value of before) {
    const new_value = after.find((tag) => tag.id === old_value.id);
    if (!new_value || new_value.name !== old_value.name || new_value.emoji_id !== old_value.emoji_id || new_value.emoji_name !== old_value.emoji_name) {
      return { key: "available_tag_edit", old_value, new_value };
    }
  }
  return change;
}

function appliedTags({ old_value, new_value }: AuditChange, log: AuditLog, guildId: string): ResolvedChange[] {
  const before = Array.isArray(old_value) ? old_value as string[] : [], after = Array.isArray(new_value) ? new_value as string[] : [];
  const parent = guildChannel(guildId, guildChannel(guildId, log.targetId)?.parent_id);
  const tag = (id: string) => parent?.available_tags?.find((item) => item.id === id) ?? { id, name: id };
  return [
    ...after.filter((id) => !before.includes(id)).map((id) => ({ key: "available_tag_add", new_value: tag(id) })),
    ...before.filter((id) => !after.includes(id)).map((id) => ({ key: "available_tag_delete", new_value: tag(id) })),
  ];
}

export const hexColor = (color: number) => `#${color.toString(16).padStart(6, "0").toUpperCase()}`;
const quoted = (value: unknown) => Array.isArray(value) ? value.map((item) => `'${item}'`).join(", ") : JSON.stringify(value);
const listed = (names: (string | undefined)[]) => names.filter((name) => name != null).join(", ") || t("K/EdV8");

const ruleActions: Record<number, MessageKey> = { 1: "d1ab8n", 2: "Y+VmvU", 3: "6WPxY2", 4: "NPO8ee" };
const ruleEvents: Record<number, MessageKey> = { 1: "NlQW4P", 2: "Q+68IX" };
const ruleTriggers: Record<number, MessageKey> = {
  [Trigger.Keyword]: "ffR2cM", [Trigger.Spam]: "puF/Os", [Trigger.Preset]: "LnGhZv", [Trigger.Mention]: "pX7i6n", [Trigger.Profile]: "q1L2v8", [Trigger.App]: "VxE3o6",
};

function duration(seconds: number) {
  if (seconds === 0) return t("PqEzn8");
  if (seconds % 86400 === 0) return t("k2UNz+", { days: seconds / 86400 });
  if (seconds % 3600 === 0) return t("xCjYxK", { hours: seconds / 3600 });
  return seconds === 1800 ? t("iXLF9W", { minutes: 30 }) : String(seconds);
}

type Format = (value: never) => unknown;

function ruleFormat(key: string, guildId: string): Format | undefined {
  switch (key) {
    case "actions": return (value: { type: number }[]) => value.map(({ type }) => t(ruleActions[type] ?? "SP9BBx")).join(", ");
    case "event_type": return (value: number) => t(ruleEvents[value] ?? "SP9BBx");
    case "trigger_type": return (value: number) => t(ruleTriggers[value] ?? "SP9BBx");
    case "trigger_metadata": return (value: { keyword_filter?: unknown }) => typeof value !== "object" ? value :
      Array.isArray(value.keyword_filter) ? t("y91UXV", { newValue: quoted(value.keyword_filter) }) : JSON.stringify(value);
    case "$add_keyword_filter": case "$remove_keyword_filter": case "$add_regex_patterns": case "$remove_regex_patterns":
    case "$add_allow_list": case "$remove_allow_list": return quoted;
    case "exempt_channels": return (value: string[]) => listed(value.map((id) => channelLabel(guildId, id)));
    case "exempt_roles": return (value: string[]) => listed(value.map((id) => getRole(guildId, id)?.name));
  }
}

function valueFormat(key: string, log: AuditLog, context: AuditContext): Format | undefined {
  const { guildId } = context;
  switch (key) {
    case "owner_id": return (id: string) => findUser(context, id)?.username;
    case "channel_id": case "parent_id": case "afk_channel_id": case "system_channel_id": case "rules_channel_id": case "public_updates_channel_id":
      return (id: string) => channelLabel(guildId, id);
    case "afk_timeout": return (seconds: number) => seconds / 60;
    case "bitrate": return (bits: number) => bits / 1000;
    case "color": return hexColor;
    case "max_age": return duration;
    case "preferred_locale": return (code: string) => locales.find((locale) => locale.code === code)?.name;
    case "video_quality_mode": return (mode: number) => t(mode === 2 ? "7jOoJE" : "jjKYpu");
    case "role_ids": return log.targetType !== "invite" ? undefined :
      (ids: string[]) => ids.map((id) => getRole(guildId, id)).filter((role) => role != null).map(({ id, name }) => ({ id, name }));
    case "scheduled_start_time": case "scheduled_end_time": return (time: string) => formatDate(time, "LLLL");
  }
  return log.targetType === "rule" ? ruleFormat(key, guildId) : undefined;
}

function formatChange(change: AuditChange, format: Format): ResolvedChange {
  const apply = (value: unknown) => value == null ? value : format(value as never) || value;
  return { key: change.key, old_value: apply(change.old_value), new_value: apply(change.new_value) };
}

function commandChange(change: AuditChange, context: AuditContext): ResolvedChange {
  const value = (change.new_value || change.old_value) as { id: string; type: number } | null | undefined;
  if (!value?.id) return change;
  const { id, type } = value;
  const { guildId } = context;
  const user = type === 2 ? findUser(context, id) : undefined;
  const everyChannel = type === 3 && id === String(BigInt(guildId) - 1n);
  const subtarget = type === 1 ? getRole(guildId, id)?.name : user ? userTag(user) : everyChannel ? t("MSYhgh") : channelLabel(guildId, id);
  return { ...change, subtarget: subtarget ?? id };
}

function resolveChange(change: AuditChange, log: AuditLog, context: AuditContext): ResolvedChange | ResolvedChange[] {
  if (log.action === Action.COMMAND_PERMISSION_UPDATE) return commandChange(change, context);
  switch (change.key) {
    case "permissions": return diffPermissions(change, "allow", "deny");
    case "allow": case "deny": return diffPermissions(change, change.key, "reset");
    case "flags": return diffFlags(change);
    case "system_channel_flags": return diffSystemFlags(change);
    case "available_tags": return tagChange(change);
    case "applied_tags": return appliedTags(change, log, context.guildId);
  }
  const format = valueFormat(change.key, log, context);
  return format ? formatChange(change, format) : change;
}

function optionSubtarget({ options }: AuditLog, context: AuditContext) {
  if (options.event_exception_id) return formatDate(timestampFromId(options.event_exception_id), "LL");
  if (options.type === "0") return options.role_name;
  if (options.type !== "1") return;
  const user = findUser(context, options.id);
  return user ? userTag(user) : options.id;
}

const untargeted = new Set<number>([Action.MEMBER_PRUNE, Action.MEMBER_DISCONNECT, Action.MEMBER_MOVE, Action.CHANNEL_POSITION_UPDATE,
  Action.ROLE_POSITION_UPDATE, Action.MONETIZATION_REQUEST, Action.MONETIZATION_TERMS]);

export function resolveLog(log: AuditLog, context: AuditContext): ResolvedLog | null {
  const target = resolveTarget(log, context);
  if (target == null && !untargeted.has(log.action)) return null;
  const { channel_id, member_id } = log.options;
  const voice = log.action === Action.MEMBER_MOVE || log.action === Action.MEMBER_DISCONNECT;
  return {
    ...log, target: target ?? log.id, user: findUser(context, log.userId),
    channel: channel_id ? guildChannel(context.guildId, channel_id) ?? channel_id : undefined,
    member: voice ? findUser(context, member_id) : undefined,
    subtarget: optionSubtarget(log, context),
    changes: log.changes.flatMap((change) => resolveChange(change, log, context)),
  };
}
