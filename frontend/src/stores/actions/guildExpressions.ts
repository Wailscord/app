import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { hasPermission, Permissions } from "@/utils/permissions";
import { canViewGuildContent } from "../channelAccess";
import { getGuild } from "../guild";
import { computePermissions } from "../permission";
import { getCurrentUser } from "../user";

export function communityEmojiBody(guildId: string | undefined, value: NonNullable<Channel["default_reaction_emoji"]>) {
  const { emoji_id, emoji_name } = value;
  if (emoji_id && !emoji_name && getGuild(guildId)?.emojis.some((e) => e.id === emoji_id && e.available !== false)) return { emoji_id };
  if (!emoji_id && emoji_name) return { emoji_name };
  throw new Error(t("aHt1Bd"));
}

export function expressionAccess(guildId: string) {
  const guild = getGuild(guildId);
  const me = getCurrentUser();
  if (!guild || !me || !canViewGuildContent(guildId)) return null;
  const permissions = computePermissions(guild, me.id);
  const canUpload = hasPermission(permissions, Permissions.CREATE_GUILD_EXPRESSIONS);
  const manage = hasPermission(permissions, Permissions.MANAGE_GUILD_EXPRESSIONS);
  if (!canUpload && !manage) return null;
  return { guild, me, canUpload, canEdit: (owner?: string) => manage || owner === me.id };
}
