import type { Guild } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { canViewGuildContent } from "../channelAccess";
import { emit } from "../dispatcher";
import { getGuild, isJoinedGuild } from "../guild";
import { can } from "../permission";
import { getCurrentUser } from "../user";
import { privatePanelSession } from "./privatePanelSession";

export interface DiscoveryChecklist {
  guild_id: string;
  sufficient: boolean;
  sufficient_without_grace_period?: boolean;
  grace_period_end_date?: string | null;
  safe_environment: boolean;
  size: boolean;
  minimum_size?: number | null;
  age: boolean;
  minimum_age?: number | null;
  protected: boolean;
  healthy: boolean;
  health_score_pending: boolean;
  retention_healthy?: boolean;
  engagement_healthy?: boolean;
  health_score?: {
    avg_nonnew_participators?: number | null;
    avg_nonnew_communicators?: number | null;
    perc_ret_w1_intentful?: number | null;
  } | null;
  nsfw_properties: {
    channels?: unknown;
    channels_banned_keywords?: Record<string, string[]>;
    name?: unknown;
    description?: unknown;
    icon?: unknown;
    discovery_splash?: unknown;
    invite_splash?: unknown;
    banner?: unknown;
  } | null;
}

function managed(id: string) {
  const guild = getGuild(id);
  return guild && isJoinedGuild(id) && canViewGuildContent(id) && can(Permissions.MANAGE_GUILD, guild) ? guild : undefined;
}

export async function discoveryRequirements(id: string, mounted: () => boolean) {
  const session = privatePanelSession(() => mounted() && snowflake(id) && managed(id)?.features.includes("COMMUNITY") === true);
  const data = await session.request<DiscoveryChecklist>("GET", `/guilds/${id}/discovery-requirements`);
  if (data.guild_id !== id || [data.sufficient, data.safe_environment, data.size, data.age, data.protected, data.healthy, data.health_score_pending]
    .some((value) => typeof value !== "boolean")) throw new Error("Invalid Discovery checklist");
  return data;
}

export function canChangeModeratorMFA(guild: Guild, enabled: boolean) {
  const me = getCurrentUser();
  return !!me?.mfa_enabled && guild.owner_id === me.id && (enabled || !guild.features.includes("DISCOVERABLE"));
}

export async function setModeratorMFA(id: string, enabled: boolean, mounted: () => boolean) {
  const level = enabled ? 1 : 0;
  const session = privatePanelSession(() => {
    const guild = managed(id);
    return mounted() && !!guild && snowflake(id) && canChangeModeratorMFA(guild, enabled);
  });
  const answer = await session.request<{ level: number }>("POST", `/guilds/${id}/mfa`, { level });
  if (answer.level !== level) throw new Error("Unexpected moderator MFA level");
  if (getGuild(id)?.mfa_level !== level) emit("GUILD_UPDATE", { id, mfa_level: level });
}
