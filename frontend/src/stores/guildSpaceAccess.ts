import { murmurhash3 } from "@/utils/murmurhash";
import { hasPermission, Permissions } from "@/utils/permissions";
import { canViewGuildContent, useAccess } from "./channelAccess";
import { getGuildExperimentBucket, useExperimentStore } from "./experiments";
import { getGuild } from "./guild";
import { computePermissions } from "./permission";

const experiment = murmurhash3("2026-09-guild-spaces");

function metadataVisible(guildId: string): boolean {
  const guild = getGuild(guildId);
  if (!guild || !canViewGuildContent(guildId) || guild.guild_space_settings?.enabled === false) return false;
  return hasPermission(computePermissions(guild), Permissions.MANAGE_GUILD) ||
    guild.guild_space_settings?.enabled === true && guild.guild_space_settings.publish_status === 1;
}

export function guildSpaceExperimentEnabled(guildId: string): boolean {
  const bucket = getGuildExperimentBucket(guildId, experiment);
  return bucket === 1 || bucket === 2;
}

export function canViewGuildSpace(guildId: string): boolean {
  return guildSpaceExperimentEnabled(guildId) && metadataVisible(guildId);
}

export function useGuildSpaceExperimentEnabled(guildId: string): boolean {
  return useExperimentStore(() => guildSpaceExperimentEnabled(guildId));
}

export function useCanViewGuildSpace(guildId: string): boolean {
  const enabled = useGuildSpaceExperimentEnabled(guildId);
  const visible = useAccess(() => metadataVisible(guildId));
  return enabled && visible;
}
