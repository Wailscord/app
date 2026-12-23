import { create } from "zustand";
import { MEMBER_DIRECTORY } from "@/discord/memberSearch";
import { snowflake } from "@/utils/snowflake";
import { canViewGuildContent } from "./channelAccess";
import { getGuild, isJoinedGuild } from "./guild";
import { computePermissions } from "./permission";

interface JoinFilter { guildId: string; source: number; invite?: string }

export const useJoinFilter = create<{ request?: JoinFilter }>(() => ({}));

export function canSearchMembers(guildId: string): boolean {
  const guild = getGuild(guildId);
  return !!guild && snowflake(guildId) && isJoinedGuild(guildId) && canViewGuildContent(guildId) &&
    (computePermissions(guild) & MEMBER_DIRECTORY) !== 0n;
}

export function canAccessMemberSafety(guildId: string): boolean {
  const guild = getGuild(guildId);
  if (!guild || !canSearchMembers(guildId)) return false;
  const features = guild.features;
  return features.includes("COMMUNITY") || features.includes("ENABLED_MODERATION_EXPERIENCE_FOR_NON_COMMUNITY") ||
    features.includes("MEMBER_VERIFICATION_MANUAL_APPROVAL");
}
