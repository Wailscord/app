import type { Guild } from "@/discord/types";

export const memberListFeature = "ENABLED_MODERATION_EXPERIENCE_FOR_NON_COMMUNITY";
export const communityRaidOptOut = "RAID_ALERTS_DISABLED";
export const raidOptIn = "NON_COMMUNITY_RAID_ALERTS";
export const reportingPilot = "REPORT_TO_MOD_PILOT";

export function activityAlerts(guild: Guild) {
  return guild.features.includes("COMMUNITY") ? !guild.features.includes(communityRaidOptOut) : guild.features.includes(raidOptIn);
}

export function alertsChannel(guild: Guild) {
  return guild.safety_alerts_channel_id ?? guild.public_updates_channel_id ?? null;
}
