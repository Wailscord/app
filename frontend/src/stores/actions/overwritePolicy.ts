import { ChannelType, type Channel, type Guild, type Member, type PermissionOverwrite, type Role } from "@/discord/types";
import type { MessageKey } from "@/i18n";
import { hasPermission, parsePermissions, Permissions, STAGE_MODERATOR, type PermissionName } from "@/utils/permissions";
import { isForumLike, isVoiceChannel } from "../channel";

export const MANAGE_PERMISSIONS = Permissions.VIEW_CHANNEL | Permissions.MANAGE_ROLES;
export type OverwriteTarget = Pick<PermissionOverwrite, "id" | "type">;

export function supportsOverwrites(channel: Channel): channel is Channel & { guild_id: string } {
  return channel.guild_id != null && (channel.type === ChannelType.GUILD_CATEGORY || channel.type === ChannelType.GUILD_TEXT ||
    channel.type === ChannelType.GUILD_ANNOUNCEMENT || channel.type === ChannelType.GUILD_SPACE || isVoiceChannel(channel) || isForumLike(channel));
}

export function supportsPermissionEditor(channel: Channel): channel is Channel & { guild_id: string } {
  return supportsOverwrites(channel) || (channel.guild_id != null && channel.type === ChannelType.GUILD_APP);
}

export function canEditTarget(guild: Guild, roles: ReadonlyMap<string, Role>, actorId: string, actor: Member | undefined,
  target: OverwriteTarget, member: Member | undefined): boolean {
  const owner = actorId === guild.owner_id;
  let highest = 0;
  if (!owner) for (const id of actor?.roles ?? []) highest = Math.max(highest, roles.get(id)?.position ?? 0);
  if (target.type === 0) {
    const role = roles.get(target.id);
    return role != null && !role.managed && (owner || role.id === guild.id || role.position < highest);
  }
  return member != null && target.id !== actorId && target.id !== guild.owner_id &&
    (owner || (highest > 0 && member.roles.every((id) => (roles.get(id)?.position ?? Infinity) < highest)));
}

export function canRemoveOverwrite(permissions: bigint, entry: PermissionOverwrite): boolean {
  return hasPermission(permissions, Permissions.ADMINISTRATOR) || hasPermission(permissions, parsePermissions(entry.allow) | parsePermissions(entry.deny));
}

export function replaceOverwrite(entries: PermissionOverwrite[], id: string, next: PermissionOverwrite | null): PermissionOverwrite[] {
  if (!next) return entries.filter((entry) => entry.id !== id);
  const index = entries.findIndex((entry) => entry.id === id);
  return index < 0 ? [...entries, next] : entries.with(index, next);
}

export function sameOverwrite(a: PermissionOverwrite | undefined, b: PermissionOverwrite | undefined): boolean {
  return a === b || (a != null && b != null && a.type === b.type && a.id === b.id && a.allow === b.allow && a.deny === b.deny);
}

export const APP_REQUIRED = Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES | Permissions.EMBED_LINKS |
  Permissions.ATTACH_FILES | Permissions.READ_MESSAGE_HISTORY | Permissions.ADD_REACTIONS | Permissions.USE_EXTERNAL_EMOJIS;

export function emptyOverwrite(id: string, type: 0 | 1 = 0): PermissionOverwrite {
  return { id, type, allow: "0", deny: "0" };
}

export function overwriteDifference(a: PermissionOverwrite | undefined, b: PermissionOverwrite | undefined) {
  return (parsePermissions(a?.allow) ^ parsePermissions(b?.allow)) | (parsePermissions(a?.deny) ^ parsePermissions(b?.deny));
}

export function grantOverwrite(entry: PermissionOverwrite, mask: bigint): PermissionOverwrite {
  return { ...entry, allow: String(BigInt(entry.allow) | mask), deny: String(BigInt(entry.deny) & ~mask) };
}

export function accessGrant(channel: Channel, stage: boolean) {
  if (stage) return STAGE_MODERATOR;
  return channel.type === ChannelType.GUILD_CATEGORY || isVoiceChannel(channel)
    ? Permissions.VIEW_CHANNEL | Permissions.CONNECT : Permissions.VIEW_CHANNEL;
}

export function withoutStageModerator(entry: PermissionOverwrite) {
  const allow = BigInt(entry.allow) & ~STAGE_MODERATOR;
  return allow === 0n && BigInt(entry.deny) === 0n ? null : { ...entry, allow: String(allow) };
}

export function explicitManagement(guildId: string, entries: readonly PermissionOverwrite[], actor: Member | undefined, id: string) {
  let everyone = false, grant = false, deny = false;
  for (const entry of entries) {
    const allow = hasPermission(BigInt(entry.allow), Permissions.MANAGE_ROLES);
    const denied = hasPermission(BigInt(entry.deny), Permissions.MANAGE_ROLES);
    if (entry.type === 1 && entry.id === id && (allow || denied)) return allow;
    if (entry.type === 0 && entry.id === guildId) everyone = allow;
    else if (entry.type === 0 && actor?.roles.includes(entry.id)) {
      grant ||= allow;
      deny ||= denied;
    }
  }
  return grant || (everyone && !deny);
}

export function categoryOverwrites(category: Channel, botId?: string) {
  const entries = new Map((category.permission_overwrites ?? []).map((entry) => [entry.id, entry]));
  const id = category.guild_id;
  if (id && !entries.has(id)) entries.set(id, emptyOverwrite(id));
  if (botId) entries.set(botId, grantOverwrite(entries.get(botId) ?? emptyOverwrite(botId, 1), APP_REQUIRED));
  return [...entries.values()];
}

export function sameOverwrites(a: readonly PermissionOverwrite[], b: readonly PermissionOverwrite[]) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  const byId = new Map(a.map((entry) => [entry.id, entry]));
  return byId.size === b.length && b.every((entry) => sameOverwrite(byId.get(entry.id), entry) && byId.delete(entry.id));
}

export function syncedWithCategory(channel: Channel, category: Channel, botId?: string) {
  return channel.guild_id === category.guild_id && channel.parent_id === category.id &&
    sameOverwrites(categoryOverwrites(channel), categoryOverwrites(category, botId));
}

const general: PermissionName[] = ["VIEW_CHANNEL", "MANAGE_CHANNELS", "MANAGE_ROLES", "MANAGE_WEBHOOKS"];
const stageGeneral: PermissionName[] = ["VIEW_CHANNEL", "MANAGE_CHANNELS", "MANAGE_ROLES"];
const stageVoice: PermissionName[] = ["CONNECT", "MUTE_MEMBERS", "MOVE_MEMBERS"];
const stageVideo: PermissionName[] = ["CONNECT", "STREAM", "MUTE_MEMBERS", "MOVE_MEMBERS"];
const stage: PermissionName[] = ["REQUEST_TO_SPEAK", "MENTION_EVERYONE"];
const stageApps: PermissionName[] = ["USE_APPLICATION_COMMANDS", "USE_EXTERNAL_APPS"];
const messages: PermissionName[] = ["EMBED_LINKS", "ATTACH_FILES", "ADD_REACTIONS", "USE_EXTERNAL_EMOJIS", "USE_EXTERNAL_STICKERS"];
const voice: PermissionName[] = ["CONNECT", "SPEAK", "STREAM", "USE_SOUNDBOARD", "USE_EXTERNAL_SOUNDS", "USE_VAD", "PRIORITY_SPEAKER",
  "MUTE_MEMBERS", "DEAFEN_MEMBERS", "MOVE_MEMBERS", "SET_VOICE_CHANNEL_STATUS"];
const apps: PermissionName[] = ["USE_APPLICATION_COMMANDS", "USE_EMBEDDED_ACTIVITIES", "USE_EXTERNAL_APPS"];
const events: PermissionName[] = ["CREATE_EVENTS", "MANAGE_EVENTS"];

type PermissionGroup = [MessageKey, PermissionName[]];
interface ChannelPermissionOptions {
  officialMessages: boolean;
  voiceInThreads?: boolean;
  soundmoji?: boolean;
}

export function channelPermissionGroups(channel: Channel, guild: Guild | undefined, options: ChannelPermissionOptions) {
  const category = channel.type === ChannelType.GUILD_CATEGORY;
  const voiceChat = isVoiceChannel(channel);
  const stageChat = channel.type === ChannelType.GUILD_STAGE_VOICE;
  const forum = isForumLike(channel);
  const text: PermissionName[] = ["SEND_MESSAGES"];
  if (!voiceChat) {
    text.push("SEND_MESSAGES_IN_THREADS");
    if (!forum) {
      text.push("CREATE_PUBLIC_THREADS");
      if (channel.type !== ChannelType.GUILD_ANNOUNCEMENT) text.push("CREATE_PRIVATE_THREADS");
    }
  }
  text.push(...messages);
  if (options.soundmoji) text.push("USE_EXTERNAL_SOUNDS");
  text.push("MENTION_EVERYONE", "MANAGE_MESSAGES");
  if (!voiceChat) {
    text.push("PIN_MESSAGES");
    if (options.officialMessages) text.push("MANAGE_OFFICIAL_MESSAGES");
  }
  text.push("BYPASS_SLOWMODE");
  if (!voiceChat) text.push("MANAGE_THREADS");
  text.push("READ_MESSAGE_HISTORY", "SEND_TTS_MESSAGES", "SEND_VOICE_MESSAGES", "SEND_POLLS");
  const groups: PermissionGroup[] = [[category ? "AkPxc+" : "ouHggI", stageChat ? stageGeneral : general], ["Ny49TN", ["CREATE_INSTANT_INVITE"]]];
  if (category) {
    groups.push(["cKobO5", text], ["46Ra1b", voice], ["rrh/W6", apps]);
    if (guild?.features.includes("COMMUNITY")) groups.push(["yniauk", stage]);
    groups.push(["b8lplT", events]);
  } else if (stageChat) {
    groups.push(["46Ra1b", (guild?.max_stage_video_channel_users ?? 0) > 0 ? stageVideo : stageVoice],
      ["yniauk", stage], ["b8lplT", events], ["iqlsnD", text], ["rrh/W6", stageApps]);
  } else if (voiceChat) {
    groups.push(["46Ra1b", voice], ["iqlsnD", text], ["b8lplT", events], ["rrh/W6", apps]);
  } else {
    groups.push([forum ? channel.type === ChannelType.GUILD_MEDIA ? "aSjPgw" : "TS7Cnb" : "cKobO5", text], ["rrh/W6", apps]);
    if (options.voiceInThreads && (forum || channel.type === ChannelType.GUILD_TEXT)) groups.push(["46Ra1b", voice]);
  }
  let available = 0n;
  for (const [, names] of groups) for (const name of names) available |= Permissions[name];
  if (stageChat) available &= ~Permissions.REQUEST_TO_SPEAK;
  return { groups, available };
}
