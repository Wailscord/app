import type { Guild, Member, User } from "@/discord/types";
import { t } from "@/i18n";
import { snowflake } from "@/utils/snowflake";
import { getGuild, isUnavailable } from "./guild";
import { getMember } from "./member";
import { QUARANTINE_FLAGS } from "./permission";
import { getCurrentUserId } from "./user";

export interface ServerTag { id: string; tag: string; badge?: string | null }
export interface TagOption extends ServerTag { name: string; icon: string | null }

export function activePrimaryGuild(user: User) {
  const primary = user.primary_guild === undefined ? user.clan : user.primary_guild;
  return primary?.identity_enabled && snowflake(primary.identity_guild_id) ? primary : undefined;
}

export function visibleServerTag(user: User, member?: Member): ServerTag | undefined {
  if ((member?.flags ?? 0) & QUARANTINE_FLAGS) return;
  const primary = activePrimaryGuild(user);
  if (primary?.identity_guild_id && primary.tag) return { id: primary.identity_guild_id, tag: primary.tag, badge: primary.badge };
}

export function serverTagOption(guild: Guild | undefined, userId: string): TagOption | undefined {
  if (!guild?.profile?.tag || !guild.features.includes("GUILD_TAGS") || guild.joined_at === null || isUnavailable(guild.id)) return;
  const member = getMember(guild.id, userId);
  if (!member?.joined_at || member.pending) return;
  return { id: guild.id, name: guild.name, icon: guild.icon, tag: guild.profile.tag, badge: guild.profile.badge };
}

export function selectableTags(guilds: readonly Guild[], user: User, selected: string | null) {
  const options = new Map<string, TagOption>();
  for (const guild of guilds) {
    const option = serverTagOption(guild, user.id);
    if (option) options.set(guild.id, option);
  }
  const current = visibleServerTag(user);
  if (current && current.id === selected && !options.has(current.id)) {
    options.set(current.id, { ...current, name: t("dtwqPR"), icon: null });
  }
  return options;
}

export function assertTagAvailable(userId: string, id: string | null) {
  if (getCurrentUserId() !== userId || (id !== null && (!snowflake(id) || !serverTagOption(getGuild(id), userId)))) {
    throw new Error(t("RW4lJz"));
  }
}
