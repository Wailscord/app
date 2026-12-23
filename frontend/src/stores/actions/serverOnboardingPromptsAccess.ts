import type { Channel, PermissionOverwrite } from "@/discord/types";
import { t } from "@/i18n";
import { hasPermission, parsePermissions, Permissions as P } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { getChannel } from "../channel";
import { emit } from "../dispatcher";
import { getEveryoneRole, getGuild } from "../guild";
import { can } from "../permission";
import { replaceOverwrite, sameOverwrite } from "./overwritePolicy";
import { editableTarget, overwriteChannel } from "./overwrites";
import type { PrivatePanelSession } from "./privatePanelSession";
import { channelAccessMask, onboardingChannels, roleRestricted } from "./serverOnboardingPromptsChannels";

export function unlockOverwrite(guildId: string, reviewed: Channel): PermissionOverwrite | undefined {
  const channel = overwriteChannel(reviewed.id), guild = getGuild(guildId);
  if (!guild || !channel || channel.id !== reviewed.id || channel.guild_id !== guildId || reviewed.guild_id !== guildId ||
    !snowflake(guildId) || !snowflake(channel.id) || !guild.features.includes("COMMUNITY") || !can(P.MANAGE_GUILD | P.MANAGE_ROLES, guild) ||
    channel.type !== reviewed.type || channel.name !== reviewed.name || channel.parent_id !== reviewed.parent_id || !roleRestricted(channel)) return;
  const mask = channelAccessMask(channel);
  if (!can(mask, channel) || !editableTarget(guildId, { id: guildId, type: 0 }) ||
    !hasPermission(parsePermissions(getEveryoneRole(guildId)?.permissions), mask)) return;
  const current = channel.permission_overwrites?.find((o) => o.id === guildId);
  if (!current || current.type !== 0 || !sameOverwrite(current, reviewed.permission_overwrites?.find((o) => o.id === guildId)) ||
    !/^\d+$/.test(current.allow) || !/^\d+$/.test(current.deny)) return;
  return { id: guildId, type: 0, allow: String(BigInt(current.allow) & ~mask), deny: String(BigInt(current.deny) & ~mask) };
}

export async function unlockChannels(session: PrivatePanelSession, guildId: string, reviewed: Channel[], mounted: () => boolean) {
  function check(channel: Channel) {
    session.assertCurrent();
    const next = unlockOverwrite(guildId, channel);
    if (!mounted() || !next) throw new Error(t("RW4lJz"));
    return next;
  }
  const guild = getGuild(guildId);
  if (!guild || !reviewed.length) throw new Error(t("RW4lJz"));
  const { defaults } = onboardingChannels(guild);
  for (const channel of reviewed) {
    if (defaults.has(channel.id)) throw new Error(t("RW4lJz"));
    check(channel);
  }
  for (const channel of reviewed) {
    const next = check(channel);
    const { type, allow, deny } = next;
    await session.request("PUT", `/channels/${channel.id}/permissions/${guildId}`, { type, allow, deny }, undefined, () => {
      if (!sameOverwrite(next, check(channel))) throw new Error(t("RW4lJz"));
    });
    session.assertCurrent();
    const latest = getChannel(channel.id);
    const entries = latest?.permission_overwrites;
    if (latest?.guild_id === guildId && entries && sameOverwrite(entries.find((o) => o.id === guildId),
      channel.permission_overwrites?.find((o) => o.id === guildId))) {
      emit("CHANNEL_UPDATE", { id: channel.id, permission_overwrites: replaceOverwrite(entries, guildId, next) });
    }
  }
}
