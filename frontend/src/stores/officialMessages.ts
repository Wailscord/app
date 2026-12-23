import type { Channel, Guild } from "@/discord/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { isProfileColor } from "@/utils/profileColors";
import { isPrivateChannel, isVoiceChannel } from "./channel";
import { canUseThreadActions } from "./channelAccess";
import { getGuildExperimentBucket, useGuildExperimentBucket } from "./experiments";
import { getGuild, useGuild } from "./guild";
import { can } from "./permission";

const EXPERIMENT = murmurhash3("2026-03_guild_official_messages");
export const DEFAULT_OFFICIAL_COLOR = 0x3498db;

export function officialMessageColor(guild: Guild | undefined) {
  const color = guild?.official_message_color;
  return isProfileColor(color) ? color : DEFAULT_OFFICIAL_COLOR;
}

function officialGuild(guild: Guild | undefined, bucket: number) {
  return bucket === 1 && guild?.features.includes("VERIFIED") ? guild : undefined;
}

export function getOfficialGuild(id: string) {
  return officialGuild(getGuild(id), getGuildExperimentBucket(id, EXPERIMENT));
}

export function canManageOfficialMessages(channel: Channel, removing = false) {
  return !!channel.guild_id && !isPrivateChannel(channel) && (removing || !isVoiceChannel(channel)) &&
    !!getOfficialGuild(channel.guild_id) && can(Permissions.MANAGE_OFFICIAL_MESSAGES, channel) && canUseThreadActions(channel);
}

export function useOfficialGuild(id: string | null | undefined) {
  return officialGuild(useGuild(id), useGuildExperimentBucket(id ?? "", EXPERIMENT));
}
