import { ChannelType, type Channel } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { getChannel, isAgeRestrictedChannel, isThread } from "./channel";
import { useAccess } from "./channelAccess";
import { defineStore, readJSON, writeJSON } from "./core";
import { useDataRestrictions } from "./dataRestrictions";
import { DiscoveryContent, useDiscoveryContentDismissed } from "./discovery";
import { getGuildExperimentBucket, useExperimentBucket, useExperimentStore, useGuildExperimentBucket } from "./experiments";
import { getGuild } from "./guild";
import { can, everyoneCan } from "./permission";

const adminTools = murmurhash3("2026-10-pinot-admin"), review = murmurhash3("2026-10-pinot-summary-management");
const memberNotice = murmurhash3("2026-10-pinot-member-notice");
const webTypes: ReadonlySet<number> = new Set([ChannelType.GUILD_TEXT, ChannelType.GUILD_ANNOUNCEMENT, ChannelType.GUILD_FORUM, ChannelType.GUILD_MEDIA]);
const contents = [["SWP_CHANNEL_SUMMARIES_DISABLED", 1 << 24], ["SWP_CHANNEL_MESSAGES_DISABLED", 1 << 25]] as const;
const keys = { servers: "PinotAdminNoticeAckStore", channels: "PinotMemberNoticeAckStore" };
const maxMemberNotices = 2;

const load = (kind: keyof typeof keys, field: string): ReadonlySet<string> => new Set(readJSON<Record<string, string[] | undefined>>(keys[kind], {})[field]);
const useNotices = defineStore(() => ({ v: 0, servers: load("servers", "ackedGuildIds"), channels: load("channels", "ackedChannelIds"), hidden: new Set<string>() as ReadonlySet<string> }));

export const useWebPresence = (guildId: string) => useGuildExperimentBucket(guildId, adminTools) === 1;
export const useSummaryReview = (guildId: string) => useGuildExperimentBucket(guildId, review) === 1;

export function webVisibleChannel(channel: Channel | undefined): string | undefined {
  if (!channel?.guild_id || channel.type === ChannelType.PRIVATE_THREAD || getGuildExperimentBucket(channel.guild_id, adminTools) !== 1) return;
  const guild = getGuild(channel.guild_id), target = isThread(channel) ? getChannel(channel.parent_id) : channel;
  if (!guild || target?.guild_id !== guild.id || !webTypes.has(target.type) || isAgeRestrictedChannel(target) ||
    !everyoneCan(Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY, target)) return;
  return contents.some(([feature, excluded]) => !guild.features.includes(feature) && !((target.flags ?? 0) & excluded)) ? target.id : undefined;
}

function labelledChannel(channel: Channel | undefined) {
  const id = webVisibleChannel(channel);
  return id && channel?.guild_id && getGuildExperimentBucket(channel.guild_id, memberNotice) === 1 ? id : undefined;
}

function canPost(channel: Channel) {
  if (!isThread(channel)) return can(Permissions.SEND_MESSAGES, channel);
  return can(Permissions.SEND_MESSAGES_IN_THREADS, channel) && (!channel.thread_metadata?.locked || can(Permissions.MANAGE_THREADS, channel));
}

function useLabelled(channel: Channel, posting: boolean) {
  const read = () => posting && !canPost(channel) ? undefined : labelledChannel(channel);
  useExperimentStore(read);
  return useAccess(read);
}

export const useWebLabel = (channel: Channel) => useLabelled(channel, false) !== undefined;

export function useWebCoachmarkChannel(channel: Channel): string | undefined {
  const id = useLabelled(channel, true), member = useExperimentBucket("2026-10-pinot-member") === 1;
  const locked = useDataRestrictions((state) => state.webMessagesLocked);
  return member && !locked ? id : undefined;
}

export function useWebNotice(channel: Channel): string | undefined {
  const id = useLabelled(channel, true);
  const teaching = useWebCoachmarkChannel(channel), taught = useDiscoveryContentDismissed(DiscoveryContent.PINOT_MEMBER_COACHMARK);
  const hidden = useNotices(({ channels }) => id === undefined || channels.has(id) || channels.size >= maxMemberNotices);
  return hidden || teaching && !taught ? undefined : id;
}

export function useWebAdminNotice(guildId: string, allowed: boolean): boolean {
  const enabled = useWebPresence(guildId);
  const seen = useNotices(({ servers, hidden }) => servers.has(guildId) || hidden.has(guildId));
  return allowed && enabled && !seen;
}

export function dismissWebNotice(channelId: string) {
  const channels = new Set(useNotices.getState().channels).add(channelId);
  useNotices.setState({ channels });
  writeJSON(keys.channels, { ackedChannelIds: [...channels] });
}

export function dismissWebAdminNotice(guildId: string) {
  const servers = new Set(useNotices.getState().servers).add(guildId);
  useNotices.setState({ servers });
  writeJSON(keys.servers, { ackedGuildIds: [...servers] });
}

export function hideWebAdminNotice(guildId: string) {
  useNotices.setState({ hidden: new Set(useNotices.getState().hidden).add(guildId) });
}
