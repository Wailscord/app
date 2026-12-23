import type { ApplicationRecord, GameRecord } from "@/discord/games";
import type { Channel, Role } from "@/discord/types";
import { snowflake } from "@/utils/snowflake";

export interface OrganizationKey { application_id: string; game_organization_id: string }
export interface Organization extends OrganizationKey {
  name: string;
  icon_url?: string | null;
  member_count?: number | null;
  max_members?: number | null;
  guild_id?: string | null;
}
export interface LinkableOrganization extends Organization {
  user_is_blocked_from_link?: boolean;
  roles: { id: string; name: string; can_link: boolean }[];
  member: { game_organization_role_ids: string[] };
  channels: { lobby_id: string; name: string }[];
}
interface ApplicationConfig { display_noun: "GUILD" | "CLAN" | "ALLIANCE" }
export interface LinkedGame {
  game_organization: Organization;
  application: ApplicationRecord;
  game?: GameRecord | null;
  application_config: ApplicationConfig;
}
export interface LinkableGames { game_organizations: LinkableOrganization[]; application_config: ApplicationConfig }

export function organizationKey(raw: unknown): OrganizationKey | undefined {
  const key = raw as OrganizationKey | null;
  if (snowflake(key?.application_id) && typeof key?.game_organization_id === "string" && key.game_organization_id) return key;
}

export function sameOrganization(key: OrganizationKey, other?: OrganizationKey) {
  return key.application_id === other?.application_id && key.game_organization_id === other.game_organization_id;
}

export function organizationRole(role: Role, key: OrganizationKey) {
  return role.tags?.game_organization_id === key.game_organization_id && role.tags.game_organization_application_id === key.application_id;
}

export function gameLobby(channel: Channel) {
  return channel.linked_lobby as (NonNullable<Channel["linked_lobby"]> & {
    game_organization_id?: string; lobby_id?: string; lobby_name?: string | null;
  }) | null | undefined;
}

export function linkRestriction(org: LinkableOrganization) {
  if (org.guild_id != null) return "fxZSL6";
  if (org.user_is_blocked_from_link) return "0kSKEH";
  if (!org.roles.some((role) => role.can_link === true && org.member.game_organization_role_ids.includes(role.id))) return "kIqT8Y";
}

export type ChannelLink = { type: 1; existing_channel_id: string } | { type: 2; new_channel_name: string };
export type ChannelLinks = ReadonlyMap<string, ChannelLink>;

export function newChannel(name: string) {
  return { type: 2 as const, new_channel_name: name.replaceAll(/[\s\-~]+/g, "-").replace(/^-+/, "")
    .replaceAll(/[\\'!"#$%&()*+,./:;<=>?@[\]^`{|}~]/g, "").toLowerCase().slice(0, 100) };
}

export function initialLinks(org: LinkableOrganization, channels: Channel[]) {
  const links = new Map<string, ChannelLink>();
  for (const { lobby_id } of org.channels) {
    const existing = channels.find((channel) => gameLobby(channel)?.lobby_id === lobby_id);
    if (existing) links.set(lobby_id, { type: 1, existing_channel_id: existing.id });
  }
  return links;
}

export function channelChoices(lobbyId: string, links: ChannelLinks, channels: Channel[], count: number) {
  const used = new Set<string>();
  for (const [id, link] of links) {
    if (id === lobbyId) continue;
    if (link.type === 1) used.add(link.existing_channel_id);
    else count++;
  }
  return {
    canCreate: count < 500,
    existing: channels.filter((channel) => !used.has(channel.id) && (!channel.linked_lobby || gameLobby(channel)?.lobby_id === lobbyId)),
  };
}

export function validLinks(org: LinkableOrganization, links: ChannelLinks, channels: Channel[], count: number) {
  if (links.size !== org.channels.length) return false;
  const used = new Set<string>();
  for (const { lobby_id } of org.channels) {
    const link = links.get(lobby_id);
    if (!link) return false;
    if (link.type === 1) {
      const channel = channels.find((row) => row.id === link.existing_channel_id);
      if (!channel || used.has(channel.id) || (channel.linked_lobby && gameLobby(channel)?.lobby_id !== lobby_id)) return false;
      used.add(channel.id);
    } else if (++count > 500 || !link.new_channel_name || newChannel(link.new_channel_name).new_channel_name !== link.new_channel_name) return false;
  }
  return true;
}
