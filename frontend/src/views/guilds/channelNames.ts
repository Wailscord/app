import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { can, computePermissions, getActiveThreads, getCurrentUserId, getForumParent, getGuild, getMember, isAgeRestrictedChannel, isSpoilerChannel, isThread, isThreadParent, isVoiceChannel } from "@/stores";
import { GAME_INVITES } from "@/stores/forum";
import { isSubscriptionChannel } from "@/stores/mediaPosts";
import { Permissions } from "@/utils/permissions";
import { hasPrivateOverwrite } from "./ChannelIcon";
import { dmRecipientIds } from "./dmRecipients";

const TIER_PREVIEW = 1 << 13;

export function isLimitedChannel(channel: Channel): boolean {
  if (!channel.guild_id || !isThreadParent(channel) && !isVoiceChannel(channel)) return false;
  return hasPrivateOverwrite(channel) || isVoiceChannel(channel) && (channel.permission_overwrites?.some(({ id, deny }) =>
    id === channel.guild_id && (BigInt(deny) & Permissions.CONNECT) !== 0n) ?? false);
}

const typeNames: Partial<Record<ChannelType, MessageKey>> = {
  [ChannelType.DM]: "jN2DfZ", [ChannelType.GROUP_DM]: "e5y+gm", [ChannelType.GUILD_TEXT]: "Pnajj0", [ChannelType.GUILD_FORUM]: "GbryDd",
  [ChannelType.GUILD_MEDIA]: "seKITE", [ChannelType.GUILD_VOICE]: "BVZqJl", [ChannelType.GUILD_STAGE_VOICE]: "EErMzA",
  [ChannelType.GUILD_ANNOUNCEMENT]: "l1dkSD", [ChannelType.GUILD_STORE]: "P1/Erq", [ChannelType.GUILD_CATEGORY]: "vHCZwr",
  [ChannelType.PRIVATE_THREAD]: "F1zyvU", [ChannelType.ANNOUNCEMENT_THREAD]: "7Xm5QI", [ChannelType.PUBLIC_THREAD]: "7Xm5QI",
  [ChannelType.MEDIA_THREAD]: "7Xm5QI", [ChannelType.GUILD_APP]: "ZkcrC2",
};

export function channelTypeName(type: ChannelType): string | null {
  const key = typeNames[type];
  return key ? t(key) : null;
}

type Variants = readonly [plain: MessageKey, limited: MessageKey, age: MessageKey, spoiler: MessageKey];
const iconNames: Partial<Record<ChannelType, Variants>> = {
  [ChannelType.GUILD_TEXT]: ["t1yj0N", "jQ1plj", "vvASTb", "8QsJXA"],
  [ChannelType.GUILD_FORUM]: ["0sDXdm", "UbLM3J", "ibmpPi", "TDGaxd"],
  [ChannelType.GUILD_MEDIA]: ["seKITE", "gfVCfL", "pZ/fYa", "vjYxox"],
  [ChannelType.GUILD_VOICE]: ["0kBmow", "qaY8Dm", "ajeTKN", "hGmOlP"],
  [ChannelType.GUILD_STAGE_VOICE]: ["eJFSiN", "7pRuCQ", "eJFSiN", "eJFSiN"],
  [ChannelType.GUILD_ANNOUNCEMENT]: ["GtDRi2", "EHLQwl", "eRc6o9", "7F1TCC"],
  [ChannelType.GUILD_APP]: ["A+8d6M", "MpFE11", "zAEV11", "HO/lY5"],
};

function iconNameKey(channel: Channel, guild: Guild | undefined, locked: boolean, threads: boolean): MessageKey | null {
  if (channel.id === guild?.rules_channel_id) return "/7EhaT";
  const { type } = channel;
  const limited = isLimitedChannel(channel);
  if (type === ChannelType.GUILD_STAGE_VOICE) return locked ? "ZjZB3r" : limited ? "7pRuCQ" : "eJFSiN";
  if (type === ChannelType.GUILD_VOICE && locked) return "xY8Wth";
  if (type === ChannelType.GUILD_TEXT && (channel.linked_lobby != null || threads)) return channel.linked_lobby != null ? "Lt3PAK" : "LKpYbi";
  if (type === ChannelType.GUILD_STORE) return "Ea4NDL";
  if (type === ChannelType.GUILD_DIRECTORY) return "IzZTIe";
  const names = iconNames[type];
  if (!names) return typeNames[type] ?? null;
  if (isAgeRestrictedChannel(channel)) return names[2];
  if (isSpoilerChannel(channel)) return names[3];
  if (type === ChannelType.GUILD_FORUM && ((channel.flags ?? 0) & GAME_INVITES) !== 0) return limited ? "AwjsC9" : "BW4VHV";
  return names[limited ? 1 : 0];
}

export function channelIconName(channel: Channel, { locked = false, threads = false, guild = getGuild(channel.guild_id) }: {
  locked?: boolean; threads?: boolean; guild?: Guild;
} = {}): string | null {
  if (channel.type === ChannelType.GUILD_CATEGORY) return null;
  const key = iconNameKey(channel, guild, locked, threads);
  return key ? t(key) : null;
}

export function hasActiveThreads(channel: Channel): boolean {
  return channel.guild_id != null && getActiveThreads(channel.guild_id, channel.id).length > 0;
}

export function mentionIconName(channel: Channel): string | null {
  const { type } = channel;
  if (type === ChannelType.GUILD_VOICE || type === ChannelType.GUILD_STAGE_VOICE) {
    const stage = type === ChannelType.GUILD_STAGE_VOICE;
    if (!can(Permissions.CONNECT, channel)) return t(stage ? "pKZ4I8" : "aa0FYn");
    if (stage) return t("EErMzA");
    return t(isAgeRestrictedChannel(channel) ? "ajeTKN" : isSpoilerChannel(channel) ? "hGmOlP" : "BVZqJl");
  }
  if (isThread(channel)) return t(getForumParent(channel) ? "Y4REmB" : "7Xm5QI");
  if (type === ChannelType.GUILD_MEDIA) return t(isAgeRestrictedChannel(channel) ? "pZ/fYa" : "seKITE");
  const names = iconNames[type];
  if (!names) return null;
  if (isAgeRestrictedChannel(channel)) return t(names[2]);
  if (isSpoilerChannel(channel)) return t(names[3]);
  return t(type === ChannelType.GUILD_FORUM ? "GbryDd" : names[0]);
}

const descriptions: Partial<Record<ChannelType, readonly [plain: MessageKey, unread: MessageKey, mentions: MessageKey]>> = {
  [ChannelType.DM]: ["fYqXVY", "F2MZsu", "TO8LYt"],
  [ChannelType.GROUP_DM]: ["lts3Ld", "fxxUo/", "Lo0dCa"],
  [ChannelType.GUILD_ANNOUNCEMENT]: ["WJ3MPt", "VM7z8f", "sDKIpm"],
  [ChannelType.GUILD_APP]: ["F98YPC", "xzhzM/", "BILI3J"],
  [ChannelType.GUILD_FORUM]: ["Ajnhpa", "dr/Oik", "rSsuUF"],
  [ChannelType.GUILD_MEDIA]: ["KuUltE", "37AyNG", "KqEUsJ"],
};
const threadDescription = ["0nZpiF", "YlVvmc", "ZL7+I6"] as const;
const textDescription = ["s0JADj", "smf1CZ", "g8ONM0"] as const;

function subscriptionName(channel: Channel): MessageKey | undefined {
  const guild = getGuild(channel.guild_id);
  if (!guild) return;
  if (((channel.flags ?? 0) & TIER_PREVIEW) !== 0) return "oj+HOs";
  if (!isSubscriptionChannel(guild, channel, getMember(guild.id, getCurrentUserId())?.roles ?? [])) return;
  const access = isVoiceChannel(channel) ? Permissions.CONNECT : Permissions.VIEW_CHANNEL;
  return (computePermissions(channel) & access) === 0n ? "oj+HOs" : "xI3TQQ";
}

export interface ChannelNameState {
  mentionCount?: number;
  unread?: boolean;
  details?: string;
  activitiesCount?: number;
}

export function channelAccessibleName(channel: Channel, channelName: string, { mentionCount = 0, unread = false, details, activitiesCount = 0 }: ChannelNameState = {}): string[] {
  const parts: string[] = [];
  switch (channel.type) {
    case ChannelType.GUILD_VOICE:
      parts.push(t("bkpadO", { channelName }));
      if (mentionCount) parts.push(t("3l1GOx", { mentionCount }));
      if (unread) parts.push(t("x5zAGZ"));
      if (details) parts.push(details);
      break;
    case ChannelType.GUILD_STAGE_VOICE: parts.push(t("TPPk2T", { channelName })); break;
    case ChannelType.GUILD_STORE: parts.push(t("Bo4msg", { channelName })); break;
    case ChannelType.GUILD_DIRECTORY: parts.push(t("92EAF2", { channelName })); break;
    default: {
      const keys = isThread(channel) ? threadDescription : descriptions[channel.type] ?? textDescription;
      parts.push(t(keys[mentionCount ? 2 : unread ? 1 : 0], { channelName, mentionCount }));
      if (channel.type === ChannelType.GROUP_DM) parts.push(t("CxSA5N", { members: dmRecipientIds(channel).size + 1 }));
    }
  }
  if (activitiesCount) parts.push(t("O6PLYd", { activitiesCount }));
  if (isAgeRestrictedChannel(channel)) parts.push(t("jVv7YM"));
  if (isSpoilerChannel(channel)) parts.push(t("+Pu3G1"));
  const subscription = subscriptionName(channel);
  if (subscription) parts.push(t(subscription));
  if (isLimitedChannel(channel)) parts.push(t("4qvAtn"));
  return parts;
}
