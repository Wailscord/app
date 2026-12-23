import type { MessageKey } from "@/i18n";
import type { AuditChange, AuditEntry, AuditOptions } from "@/stores/actions/moderation";
import { ChannelType } from "@/discord/types";
import { timestampFromId } from "@/utils/snowflake";

export const Action = {
  GUILD_UPDATE: 1, CHANNEL_CREATE: 10, CHANNEL_UPDATE: 11, CHANNEL_DELETE: 12,
  CHANNEL_OVERWRITE_CREATE: 13, CHANNEL_OVERWRITE_UPDATE: 14, CHANNEL_OVERWRITE_DELETE: 15, CHANNEL_POSITION_UPDATE: 16,
  MEMBER_KICK: 20, MEMBER_PRUNE: 21, MEMBER_BAN_ADD: 22, MEMBER_BAN_REMOVE: 23, MEMBER_UPDATE: 24, MEMBER_ROLE_UPDATE: 25,
  MEMBER_MOVE: 26, MEMBER_DISCONNECT: 27, BOT_ADD: 28,
  ROLE_CREATE: 30, ROLE_UPDATE: 31, ROLE_DELETE: 32, ROLE_POSITION_UPDATE: 33,
  INVITE_CREATE: 40, INVITE_UPDATE: 41, INVITE_DELETE: 42, WEBHOOK_CREATE: 50, WEBHOOK_UPDATE: 51, WEBHOOK_DELETE: 52,
  EMOJI_CREATE: 60, EMOJI_UPDATE: 61, EMOJI_DELETE: 62, MESSAGE_DELETE: 72, MESSAGE_BULK_DELETE: 73, MESSAGE_PIN: 74, MESSAGE_UNPIN: 75,
  INTEGRATION_CREATE: 80, INTEGRATION_UPDATE: 81, INTEGRATION_DELETE: 82,
  STAGE_INSTANCE_CREATE: 83, STAGE_INSTANCE_UPDATE: 84, STAGE_INSTANCE_DELETE: 85, STICKER_CREATE: 90, STICKER_UPDATE: 91, STICKER_DELETE: 92,
  EVENT_CREATE: 100, EVENT_UPDATE: 101, EVENT_DELETE: 102, THREAD_CREATE: 110, THREAD_UPDATE: 111, THREAD_DELETE: 112,
  COMMAND_PERMISSION_UPDATE: 121, SOUND_CREATE: 130, SOUND_UPDATE: 131, SOUND_DELETE: 132,
  RULE_CREATE: 140, RULE_UPDATE: 141, RULE_DELETE: 142, AUTOMOD_BLOCK: 143, AUTOMOD_FLAG: 144, AUTOMOD_TIMEOUT: 145, AUTOMOD_QUARANTINE: 146,
  MONETIZATION_REQUEST: 150, MONETIZATION_TERMS: 151, PROMPT_CREATE: 163, PROMPT_UPDATE: 164, PROMPT_DELETE: 165,
  ONBOARDING_CREATE: 166, ONBOARDING_UPDATE: 167, HOME_FEATURE_ITEM: 171, HOME_REMOVE_ITEM: 172, HARMFUL_LINKS_BLOCKED: 180,
  HOME_SETTINGS_CREATE: 190, HOME_SETTINGS_UPDATE: 191, VOICE_STATUS_CREATE: 192, VOICE_STATUS_DELETE: 193,
  EVENT_EXCEPTION_CREATE: 200, EVENT_EXCEPTION_UPDATE: 201, EVENT_EXCEPTION_DELETE: 202, VERIFICATION_UPDATE: 210, PROFILE_UPDATE: 211,
  MIGRATE_PIN_PERMISSION: 212, MIGRATE_SLOWMODE_PERMISSION: 213,
} as const;

export type ActionType = "all" | "create" | "update" | "delete";
export type TargetType = "all" | "unknown" | "guild" | "channel" | "overwrite" | "user" | "role" | "invite" | "webhook" | "emoji" | "integration" |
  "stage" | "sticker" | "event" | "eventException" | "thread" | "command" | "rule" | "prompt" | "onboarding" | "home" | "sound" | "homeSettings" |
  "voiceStatus" | "verification" | "profile";

const exactTargets = new Map<number, TargetType>([
  [Action.MESSAGE_BULK_DELETE, "channel"], [Action.CHANNEL_POSITION_UPDATE, "channel"], [Action.ROLE_POSITION_UPDATE, "role"],
  [Action.MESSAGE_DELETE, "user"], [Action.MESSAGE_PIN, "user"], [Action.MESSAGE_UNPIN, "user"],
]);
const targetRanges: [number, TargetType][] = [
  [Action.GUILD_UPDATE, "guild"], [Action.CHANNEL_DELETE, "channel"], [Action.CHANNEL_OVERWRITE_DELETE, "overwrite"], [Action.BOT_ADD, "user"],
  [Action.ROLE_DELETE, "role"], [Action.INVITE_DELETE, "invite"], [Action.WEBHOOK_DELETE, "webhook"], [Action.EMOJI_DELETE, "emoji"],
  [Action.INTEGRATION_DELETE, "integration"], [Action.STAGE_INSTANCE_DELETE, "stage"], [Action.STICKER_DELETE, "sticker"],
  [Action.EVENT_DELETE, "event"], [Action.THREAD_DELETE, "thread"], [Action.COMMAND_PERMISSION_UPDATE, "command"], [Action.SOUND_DELETE, "sound"],
  [Action.RULE_DELETE, "rule"], [Action.AUTOMOD_QUARANTINE, "user"], [Action.MONETIZATION_TERMS, "guild"], [Action.PROMPT_DELETE, "prompt"],
  [Action.ONBOARDING_UPDATE, "onboarding"], [Action.HOME_REMOVE_ITEM, "home"], [Action.HARMFUL_LINKS_BLOCKED, "guild"],
  [Action.HOME_SETTINGS_UPDATE, "homeSettings"], [Action.VOICE_STATUS_DELETE, "voiceStatus"], [Action.EVENT_EXCEPTION_DELETE, "eventException"],
  [Action.VERIFICATION_UPDATE, "verification"], [Action.PROFILE_UPDATE, "profile"], [Action.MIGRATE_SLOWMODE_PERMISSION, "guild"],
];

export function targetType(action: number | undefined): TargetType {
  if (action == null) return "all";
  return exactTargets.get(action) ?? targetRanges.find(([last]) => action <= last)?.[1] ?? "unknown";
}

const creates = new Set<number>([
  Action.CHANNEL_CREATE, Action.CHANNEL_OVERWRITE_CREATE, Action.MEMBER_BAN_REMOVE, Action.ROLE_CREATE, Action.INVITE_CREATE, Action.WEBHOOK_CREATE,
  Action.EMOJI_CREATE, Action.STICKER_CREATE, Action.MESSAGE_PIN, Action.BOT_ADD, Action.INTEGRATION_CREATE, Action.STAGE_INSTANCE_CREATE,
  Action.EVENT_CREATE, Action.THREAD_CREATE, Action.RULE_CREATE, Action.MONETIZATION_REQUEST, Action.PROMPT_CREATE, Action.ONBOARDING_CREATE,
  Action.HOME_FEATURE_ITEM, Action.SOUND_CREATE, Action.HOME_SETTINGS_CREATE, Action.VOICE_STATUS_CREATE,
]);
const deletes = new Set<number>([
  Action.CHANNEL_DELETE, Action.CHANNEL_OVERWRITE_DELETE, Action.MEMBER_KICK, Action.MEMBER_PRUNE, Action.MEMBER_BAN_ADD, Action.ROLE_DELETE,
  Action.INVITE_DELETE, Action.WEBHOOK_DELETE, Action.EMOJI_DELETE, Action.STICKER_DELETE, Action.MESSAGE_DELETE, Action.MESSAGE_BULK_DELETE,
  Action.MESSAGE_UNPIN, Action.INTEGRATION_DELETE, Action.MEMBER_DISCONNECT, Action.STAGE_INSTANCE_DELETE, Action.EVENT_DELETE,
  Action.EVENT_EXCEPTION_DELETE, Action.THREAD_DELETE, Action.AUTOMOD_BLOCK, Action.RULE_DELETE, Action.PROMPT_DELETE, Action.HOME_REMOVE_ITEM,
  Action.SOUND_DELETE, Action.VOICE_STATUS_DELETE,
]);

export function actionType(action: number | undefined): ActionType {
  if (action == null || targetType(action) === "unknown" || action === Action.HARMFUL_LINKS_BLOCKED) return "all";
  return creates.has(action) ? "create" : deletes.has(action) ? "delete" : "update";
}

export const isAutoModAction = (action: number) => action >= Action.AUTOMOD_BLOCK && action <= Action.AUTOMOD_QUARANTINE;

export interface AuditLog {
  id: string;
  action: number;
  actionType: ActionType;
  targetType: TargetType;
  targetId: string | null;
  userId: string | null;
  changes: AuditChange[];
  options: AuditOptions;
  start: number;
  end: number;
}

function toLog(entry: AuditEntry): AuditLog {
  const { id, action_type: action, options = {} } = entry;
  const changes: AuditChange[] = [];
  if (entry.reason != null) changes.push({ key: "reason", new_value: entry.reason });
  if (entry.changes) changes.push(...entry.changes);
  if (action === Action.MEMBER_PRUNE) changes.push({ key: "prune_delete_days", new_value: options.delete_member_days ?? 1 });
  if (action === Action.AUTOMOD_BLOCK && options.auto_moderation_rule_name != null) {
    changes.push({ key: "triggered_rule_name", new_value: options.auto_moderation_rule_name });
  }
  if (action === Action.VOICE_STATUS_CREATE && options.status != null) changes.push({ key: "status", new_value: options.status });
  const start = timestampFromId(id);
  return { id, action, actionType: actionType(action), targetType: targetType(action), targetId: entry.target_id, userId: entry.user_id,
    changes, options, start, end: start };
}

const ungrouped = new Set<number>([
  Action.MESSAGE_DELETE, Action.MESSAGE_BULK_DELETE, Action.MESSAGE_PIN, Action.MESSAGE_UNPIN, Action.MEMBER_MOVE, Action.MEMBER_DISCONNECT,
  Action.CHANNEL_POSITION_UPDATE, Action.ROLE_POSITION_UPDATE, Action.BOT_ADD, Action.COMMAND_PERMISSION_UPDATE, Action.MEMBER_PRUNE,
]);
const GROUP_WINDOW = 30 * 60_000;
const GROUP_LIMIT = 50;

function sameEvent(group: AuditLog, log: AuditLog) {
  return group.action === log.action && group.targetId === log.targetId && group.userId === log.userId &&
    JSON.stringify(group.options) === JSON.stringify(log.options) && log.start - group.start < GROUP_WINDOW &&
    log.targetType !== "invite" && !ungrouped.has(log.action);
}

const hashChannels = new Set<unknown>([ChannelType.GUILD_TEXT, ChannelType.GUILD_ANNOUNCEMENT, ChannelType.GUILD_FORUM, ChannelType.GUILD_MEDIA,
  ChannelType.GUILD_APP, ChannelType.GUILD_DIRECTORY, ChannelType.GUILD_STORE]);

export type DeletedTargets = Map<string, string>;
export const deletedKey = (type: TargetType, id: string) => `${type}:${id}`;

function rememberDeleted(log: AuditLog, deleted: DeletedTargets) {
  if (log.actionType !== "delete" || !log.targetId) return;
  const old = (key: string) => log.changes.findLast((change) => change.key === key)?.old_value;
  const name = old("name") ?? old("title");
  if (typeof name !== "string") return;
  const hash = (log.targetType === "channel" || log.targetType === "overwrite") && hashChannels.has(old("type"));
  deleted.set(deletedKey(log.targetType, log.targetId), hash ? `#${name}` : name);
}

export function groupEntries(entries: readonly AuditEntry[], deleted: DeletedTargets): AuditLog[] {
  const groups: AuditLog[] = [];
  let merged = 0;
  for (const entry of entries.toReversed()) {
    const log = toLog(entry);
    const group = groups.at(-1);
    if (group && merged < GROUP_LIMIT && sameEvent(group, log)) {
      group.changes.push(...log.changes);
      group.end = log.start;
      merged++;
      continue;
    }
    rememberDeleted(log, deleted);
    merged = 0;
    groups.push(log);
  }
  return groups.reverse();
}

const hiddenChanges: Partial<Record<TargetType, readonly string[]>> = {
  channel: ["id", "permission_overwrites"],
  overwrite: ["type", "id", "permission_overwrites"],
  invite: ["inviter_id", "uses"],
  webhook: ["type", "application_id"],
  integration: ["type", "name"],
  thread: ["id", "type"],
  sticker: ["id", "type", "asset", "format_type", "available", "guild_id"],
  home: ["entity_type"],
  onboarding: ["prompts"],
  sound: ["id", "sound_id"],
};

export function isHiddenChange({ action, actionType: type, targetType: target }: AuditLog, { key }: AuditChange): boolean {
  if (key === "parent_id" && (action === Action.CHANNEL_DELETE || action === Action.THREAD_DELETE)) return false;
  if (type === "delete" && action !== Action.MEMBER_BAN_ADD && action !== Action.MEMBER_KICK && action !== Action.MEMBER_PRUNE) return key !== "reason";
  return hiddenChanges[target]?.includes(key) ?? false;
}

export const hasDetails = (log: AuditLog) => log.changes.some((change) => !isHiddenChange(log, change));

export const filterActions: [number, MessageKey, MessageKey?][] = [
  [Action.GUILD_UPDATE, "5INZa3"], [Action.CHANNEL_CREATE, "2uh4vJ"], [Action.CHANNEL_UPDATE, "mGsBLV"], [Action.CHANNEL_DELETE, "hCHzAr"],
  [Action.CHANNEL_OVERWRITE_CREATE, "8TnAMP"], [Action.CHANNEL_OVERWRITE_UPDATE, "Jqx0Bi"], [Action.CHANNEL_OVERWRITE_DELETE, "gBXOr4"],
  [Action.CHANNEL_POSITION_UPDATE, "hKfSwp"], [Action.MEMBER_KICK, "Q1/hN8"], [Action.MEMBER_PRUNE, "tOTTja"], [Action.MEMBER_BAN_ADD, "NfPn+e"],
  [Action.MEMBER_BAN_REMOVE, "XCsGfI"], [Action.MEMBER_UPDATE, "F/jmNJ"], [Action.MEMBER_ROLE_UPDATE, "zAveSI"], [Action.MEMBER_MOVE, "QshteR"],
  [Action.MEMBER_DISCONNECT, "Z45os7"], [Action.BOT_ADD, "vuH24Z"], [Action.THREAD_CREATE, "+zl0DG"], [Action.THREAD_UPDATE, "rbIry3"],
  [Action.THREAD_DELETE, "hFjNEA"], [Action.ROLE_CREATE, "AbxKtv", "Cqw/LE"], [Action.ROLE_UPDATE, "t3Z6sU"], [Action.ROLE_DELETE, "YsFpa4"],
  [Action.ROLE_POSITION_UPDATE, "g+lLUV"], [Action.PROMPT_CREATE, "ZV9tqc"], [Action.PROMPT_UPDATE, "PcOdvX"], [Action.PROMPT_DELETE, "+r33Na"],
  [Action.ONBOARDING_CREATE, "uDADde"], [Action.ONBOARDING_UPDATE, "J1H1wg"], [Action.HOME_SETTINGS_CREATE, "Di4cvI"],
  [Action.HOME_SETTINGS_UPDATE, "tzyrJH"], [Action.INVITE_CREATE, "0BNJdX"], [Action.INVITE_UPDATE, "o++obV"], [Action.INVITE_DELETE, "iP40Az"],
  [Action.WEBHOOK_CREATE, "tBF4+S"], [Action.WEBHOOK_UPDATE, "eV3McO"], [Action.WEBHOOK_DELETE, "AAL3K1"], [Action.EMOJI_CREATE, "RuWm0V"],
  [Action.EMOJI_UPDATE, "WzdUY7"], [Action.EMOJI_DELETE, "c3dK2L"], [Action.MESSAGE_DELETE, "daTfXh"], [Action.MESSAGE_BULK_DELETE, "nrBxeh"],
  [Action.MESSAGE_PIN, "MUldyN"], [Action.MESSAGE_UNPIN, "n4zKhA"], [Action.INTEGRATION_CREATE, "deNm8x"], [Action.INTEGRATION_UPDATE, "HT7Sfg"],
  [Action.INTEGRATION_DELETE, "+kJ09q"], [Action.STICKER_CREATE, "3DzNjU"], [Action.STICKER_UPDATE, "tdhW5b"], [Action.STICKER_DELETE, "+ZhGOk"],
  [Action.STAGE_INSTANCE_CREATE, "sPbjA6"], [Action.STAGE_INSTANCE_UPDATE, "cW9LfJ"], [Action.STAGE_INSTANCE_DELETE, "U1r+yD"],
  [Action.EVENT_CREATE, "H81Zyy"], [Action.EVENT_UPDATE, "FM69l+"], [Action.EVENT_DELETE, "Rq28Bh"], [Action.COMMAND_PERMISSION_UPDATE, "iPdFOt"],
  [Action.AUTOMOD_BLOCK, "gNq5z6"], [Action.RULE_CREATE, "f72Zqb", "SrKhaY"], [Action.RULE_UPDATE, "XeqIiv"], [Action.RULE_DELETE, "syAApU"],
  [Action.HOME_FEATURE_ITEM, "lhG5KN"], [Action.HOME_REMOVE_ITEM, "lRPRwS"], [Action.SOUND_CREATE, "yoRi5r"], [Action.SOUND_UPDATE, "uKlG0Z"],
  [Action.SOUND_DELETE, "gq0iCT"], [Action.VOICE_STATUS_CREATE, "rGr0YM"], [Action.VOICE_STATUS_DELETE, "V9PEQ4"],
];
