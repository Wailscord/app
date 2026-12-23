const bit = (n: number) => 1n << BigInt(n);

export function restrictedLevel(level: unknown) {
  return level === 1 || level === 3;
}

export const Permissions = {
  CREATE_INSTANT_INVITE: bit(0),
  KICK_MEMBERS: bit(1),
  BAN_MEMBERS: bit(2),
  ADMINISTRATOR: bit(3),
  MANAGE_CHANNELS: bit(4),
  MANAGE_GUILD: bit(5),
  ADD_REACTIONS: bit(6),
  VIEW_AUDIT_LOG: bit(7),
  PRIORITY_SPEAKER: bit(8),
  STREAM: bit(9),
  VIEW_CHANNEL: bit(10),
  SEND_MESSAGES: bit(11),
  SEND_TTS_MESSAGES: bit(12),
  MANAGE_MESSAGES: bit(13),
  EMBED_LINKS: bit(14),
  ATTACH_FILES: bit(15),
  READ_MESSAGE_HISTORY: bit(16),
  MENTION_EVERYONE: bit(17),
  USE_EXTERNAL_EMOJIS: bit(18),
  VIEW_GUILD_ANALYTICS: bit(19),
  CONNECT: bit(20),
  SPEAK: bit(21),
  MUTE_MEMBERS: bit(22),
  DEAFEN_MEMBERS: bit(23),
  MOVE_MEMBERS: bit(24),
  USE_VAD: bit(25),
  CHANGE_NICKNAME: bit(26),
  MANAGE_NICKNAMES: bit(27),
  MANAGE_ROLES: bit(28),
  MANAGE_WEBHOOKS: bit(29),
  MANAGE_GUILD_EXPRESSIONS: bit(30),
  USE_APPLICATION_COMMANDS: bit(31),
  REQUEST_TO_SPEAK: bit(32),
  MANAGE_EVENTS: bit(33),
  MANAGE_THREADS: bit(34),
  CREATE_PUBLIC_THREADS: bit(35),
  CREATE_PRIVATE_THREADS: bit(36),
  USE_EXTERNAL_STICKERS: bit(37),
  SEND_MESSAGES_IN_THREADS: bit(38),
  USE_EMBEDDED_ACTIVITIES: bit(39),
  MODERATE_MEMBERS: bit(40),
  VIEW_CREATOR_MONETIZATION_ANALYTICS: bit(41),
  USE_SOUNDBOARD: bit(42),
  CREATE_GUILD_EXPRESSIONS: bit(43),
  CREATE_EVENTS: bit(44),
  USE_EXTERNAL_SOUNDS: bit(45),
  SEND_VOICE_MESSAGES: bit(46),
  SET_VOICE_CHANNEL_STATUS: bit(48),
  SEND_POLLS: bit(49),
  USE_EXTERNAL_APPS: bit(50),
  PIN_MESSAGES: bit(51),
  BYPASS_SLOWMODE: bit(52),
  MANAGE_OFFICIAL_MESSAGES: bit(53),
} as const;

export type PermissionName = keyof typeof Permissions;

export const NONE = 0n;

export const ALL = Object.values(Permissions).reduce((a, b) => a | b, 0n);

export const STAGE_MODERATOR = Permissions.MANAGE_CHANNELS | Permissions.MUTE_MEMBERS | Permissions.MOVE_MEMBERS;

export function stageSpeakingRestricted(ageGates: number, status: number | null | undefined) {
  return (ageGates & 128) !== 0 && status !== 3 && status !== 4;
}

export const DEFAULT_EVERYONE = [
  "CREATE_INSTANT_INVITE",
  "CHANGE_NICKNAME",
  "VIEW_CHANNEL",
  "SEND_MESSAGES",
  "EMBED_LINKS",
  "ATTACH_FILES",
  "READ_MESSAGE_HISTORY",
  "MENTION_EVERYONE",
  "USE_EXTERNAL_EMOJIS",
  "USE_EXTERNAL_STICKERS",
  "ADD_REACTIONS",
  "CREATE_PUBLIC_THREADS",
  "CREATE_PRIVATE_THREADS",
  "SEND_MESSAGES_IN_THREADS",
  "SEND_POLLS",
  "CONNECT",
  "SPEAK",
  "USE_VAD",
  "STREAM",
  "USE_EMBEDDED_ACTIVITIES",
  "USE_SOUNDBOARD",
  "REQUEST_TO_SPEAK",
  "USE_APPLICATION_COMMANDS",
  "CREATE_GUILD_EXPRESSIONS",
  "CREATE_EVENTS",
  "USE_EXTERNAL_APPS",
].reduce((a, n) => a | Permissions[n as PermissionName], 0n);

export const ELEVATED = [
  "KICK_MEMBERS",
  "BAN_MEMBERS",
  "ADMINISTRATOR",
  "MANAGE_CHANNELS",
  "MANAGE_GUILD",
  "MANAGE_ROLES",
  "MANAGE_MESSAGES",
  "MANAGE_THREADS",
  "MODERATE_MEMBERS",
].reduce((a, n) => a | Permissions[n as PermissionName], 0n);

export const LURKER_MASK = Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY;

export const TIMED_OUT_MASK = Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY;

export const QUARANTINED_MASK =
  Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY | Permissions.CHANGE_NICKNAME;

export function parsePermissions(value: string | number | bigint | null | undefined): bigint {
  if (value == null || value === "") return 0n;
  return BigInt(value);
}

export function hasPermission(perms: bigint, flag: bigint): boolean {
  return (perms & flag) === flag;
}
