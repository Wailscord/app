import type { Channel } from "@/discord/types";
import { computeFromInputs, threadPermissions, type PermissionInputs } from "@/stores/permission";
import { hasPermission, Permissions, restrictedLevel } from "@/utils/permissions";
import { GUILDS, type GuildFixture } from "./fixtures/guilds";
import { ME } from "./fixtures/users";
import type { MockState } from "./state";

export function canViewGuild({ properties }: GuildFixture): boolean {
  if (!ME.id || properties.unavailable || properties.geo_restricted) return false;
  return ME.nsfw_allowed === true ||
    !(restrictedLevel(properties.nsfw_level) || restrictedLevel(properties.owner_configured_content_level));
}

export function visibleGuild(id: string) {
  return GUILDS.find((g) => g.id === id && canViewGuild(g));
}

export function guildPermissions(guild: GuildFixture) {
  const member = guild.members.find((m) => m.user_id === ME.id);
  return computeFromInputs({
    guild: guild.properties, member, roles: new Map(guild.roles.map((r) => [r.id, r])), overwrites: [],
    userId: ME.id, currentUserId: ME.id, currentUserMfa: ME.mfa_enabled === true, currentUserIsGuest: ((member?.flags ?? 0) & 16) !== 0,
    lurking: guild.properties.joined_at === null && ((member?.flags ?? 0) & 16) === 0,
  });
}

export function expressionPermissions(guild: GuildFixture) {
  const permissions = guildPermissions(guild);
  return {
    create: hasPermission(permissions, Permissions.CREATE_GUILD_EXPRESSIONS),
    manage: hasPermission(permissions, Permissions.MANAGE_GUILD_EXPRESSIONS),
  };
}

export function channelPermissions(state: MockState) {
  const inputs = new Map<string, PermissionInputs>();
  return (channel: Channel, thread?: Channel, userId = ME.id): bigint => {
    const guild = state.guildOf.get(channel.id);
    if (!guild || guild.id !== channel.guild_id || !canViewGuild(guild)) return 0n;
    if ((((channel.flags ?? 0) | (thread?.flags ?? 0)) & (1 << 9)) !== 0) return 0n;
    let input = inputs.get(guild.id);
    if (!input) {
      const member = guild.members.find((m) => m.user_id === ME.id);
      if (!member && guild.properties.joined_at !== null) return 0n;
      input = {
        guild: guild.properties, member, roles: new Map(guild.roles.map((role) => [role.id, role])),
        userId: ME.id, currentUserId: ME.id, currentUserMfa: !!ME.mfa_enabled,
        currentUserIsGuest: ((member?.flags ?? 0) & (1 << 4)) !== 0, overwrites: [],
        lurking: guild.properties.joined_at === null && ((member?.flags ?? 0) & 16) === 0,
      };
      inputs.set(guild.id, input);
    }
    input.overwrites = channel.permission_overwrites ?? [];
    const parent = userId === ME.id ? computeFromInputs(input) : computeFromInputs({
      ...input, userId, member: guild.members.find((m) => m.user_id === userId),
    });
    if (!thread || !hasPermission(parent, Permissions.VIEW_CHANNEL)) return parent;
    return threadPermissions(thread, parent, userId === ME.id && thread.member != null, input.currentUserIsGuest);
  };
}
