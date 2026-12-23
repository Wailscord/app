import { ChannelType, type Channel } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { applicationGrantId } from "../applicationAuthorization";
import { connectionApplication, getApplication } from "../applications";
import { getGuildChannels, isAgeRestrictedChannel } from "../channel";
import { channelBarrier } from "../channelAccess";
import { getGuild, getRole } from "../guild";
import { getMember } from "../member";
import { can } from "../permission";
import { getCurrentUser, getCurrentUserId } from "../user";
import { linkedGameEnabled } from "./linkedGameAccess";
import { privatePanelSession } from "./privatePanelSession";
import { canEditServerProfile } from "./serverEditor";
import {
  linkRestriction, organizationKey, organizationRole, sameOrganization, validLinks,
  type ChannelLinks, type LinkableGames, type LinkableOrganization, type LinkedGame, type OrganizationKey,
} from "./serverLinkedGamePolicy";
import { getCachedGame } from "./statusGames";

export function canManageLinkedGame(guildId: string) {
  return linkedGameEnabled(guildId) && canEditServerProfile(guildId) && can(Permissions.ADMINISTRATOR, getGuild(guildId));
}

export function canUnlinkOrganization(guildId: string, key: OrganizationKey) {
  const guild = getGuild(guildId);
  if (!guild || !canManageLinkedGame(guildId) || !sameOrganization(key, organizationKey(guild.linked_game_organization))) return false;
  const actor = getCurrentUserId();
  return guild.owner_id === actor || !!getMember(guildId, actor)?.roles.some((id) => {
    const role = getRole(guildId, id);
    return role?.tags?.game_organization_can_link === null && organizationRole(role, key);
  });
}

function requireAccess(allowed: boolean) {
  if (!allowed) throw new DOMException("The game organization changed", "AbortError");
}

export async function loadLinkedGame(guildId: string, key: OrganizationKey, mounted: () => boolean) {
  const session = privatePanelSession(() => mounted() && canManageLinkedGame(guildId) &&
    sameOrganization(key, organizationKey(getGuild(guildId)?.linked_game_organization)));
  const data = await session.request<LinkedGame>("GET", `/guilds/${guildId}/game-organizations`);
  session.assertCurrent();
  if (!sameOrganization(key, data.game_organization) || data.game_organization.guild_id !== guildId ||
    data.application?.id !== key.application_id || !data.application_config || !data.game_organization.name) {
    throw new Error("Mismatched game organization");
  }
  return data;
}

export async function unlinkOrganization(guildId: string, key: OrganizationKey, mounted: () => boolean) {
  const session = privatePanelSession(() => mounted() && canManageLinkedGame(guildId));
  const check = () => requireAccess(canUnlinkOrganization(guildId, key));
  check();
  const id = key.game_organization_id;
  if (id === "." || id === "..") throw new Error("Invalid game organization");
  await session.request("DELETE", `/game-organizations/${encodeURIComponent(id)}`, undefined, { application_id: [key.application_id] }, check);
  session.assertCurrent();
}

export function supportedGameId() {
  const user = getCurrentUser();
  if (((user?.flags ?? 0) | (user?.public_flags ?? 0)) & 1) return "1480696600031400078";
}

export function linkableChannel(channel: Channel) {
  return channel.type === ChannelType.GUILD_TEXT && !isAgeRestrictedChannel(channel) && !!channel.guild_id &&
    !channelBarrier(channel, channel.guild_id) && can(Permissions.MANAGE_CHANNELS | Permissions.SEND_MESSAGES, channel);
}

export interface OrganizationChoices {
  organizations: LinkableOrganization[];
  displayNoun: LinkableGames["application_config"]["display_noun"];
  link(id: string, links: ChannelLinks): Promise<LinkedGame>;
}

export async function loadOrganizationChoices(guildId: string, applicationId: string, mounted: () => boolean): Promise<OrganizationChoices> {
  const gameId = supportedGameId();
  const app = getApplication(applicationId);
  if (!gameId || !app || !snowflake(applicationId)) throw new Error("Unsupported game");
  const official = connectionApplication(app);
  const parent = official?.parent_id ?? official?.id;
  const grant = applicationGrantId(applicationId, parent);
  const session = privatePanelSession(() => mounted() && canManageLinkedGame(guildId) && gameId === supportedGameId() &&
    getCachedGame(gameId)?.linked_applications?.find((row) => row.type === 2)?.id === applicationId &&
    getApplication(applicationId) === app && !!parent && !!grant && applicationGrantId(applicationId, parent) === grant);
  const unlinked = () => getGuild(guildId)?.linked_game_organization == null;
  requireAccess(unlinked());
  const data = await session.request<LinkableGames>("GET", `/game-organizations/linkable/@me/${applicationId}`);
  session.assertCurrent();
  requireAccess(unlinked());
  const ids = new Set<string>();
  for (const org of data.game_organizations) {
    if (!organizationKey(org) || org.application_id !== applicationId || ids.has(org.game_organization_id) ||
      !org.name || !Array.isArray(org.roles) || !Array.isArray(org.member?.game_organization_role_ids) || !Array.isArray(org.channels) ||
      org.channels.some((row) => typeof row.lobby_id !== "string" || !row.lobby_id) ||
      new Set(org.channels.map((row) => row.lobby_id)).size !== org.channels.length) throw new Error("Invalid linkable organization");
    ids.add(org.game_organization_id);
  }
  const organizations = data.game_organizations.toSorted((a, b) => Number(!!linkRestriction(a)) - Number(!!linkRestriction(b)));
  return {
    organizations,
    displayNoun: data.application_config.display_noun,
    async link(id: string, links: ChannelLinks) {
      const org = organizations.find((row) => row.game_organization_id === id);
      if (!org || linkRestriction(org)) throw new Error("Organization cannot be linked");
      const check = () => {
        const channels = getGuildChannels(guildId);
        requireAccess(unlinked() && validLinks(org, links, channels.filter(linkableChannel), channels.length));
      };
      const response = await session.request<Omit<LinkedGame, "application">>("PUT", "/game-organizations", {
        guild_id: guildId, game_organization_id: id, application_id: applicationId, channel_link_options: Object.fromEntries(links),
      }, undefined, check);
      session.assertCurrent();
      requireAccess(unlinked() || sameOrganization(org, organizationKey(getGuild(guildId)?.linked_game_organization)));
      if (!sameOrganization(org, response.game_organization) || response.game_organization.guild_id !== guildId || !response.application_config) {
        throw new Error("Mismatched game organization");
      }
      return { ...response, application: app };
    },
  };
}
