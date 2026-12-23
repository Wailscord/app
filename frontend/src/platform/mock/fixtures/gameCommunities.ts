import { ChannelType, type Role } from "@/discord/types";
import { DEFAULT_EVERYONE } from "@/utils/permissions";
import { G, type GuildFixture } from "./guilds";
import { U } from "./users";

export const GAME_COMMUNITY_FIXTURE = {
  guildIds: [G.lounge.id, "1427100000000000001", "1427100000000000002", "1427100000000000003"],
  invite: "offline-orbit",
} as const;
export interface GameCommunityMockState {
  guilds: Map<string, GuildFixture>;
  lurking: Set<string>;
  failures: Map<string, { status: number; code: number; message: string }>;
}

function community(id: string, name: string, locale: string, code: string): GuildFixture {
  const channelId = (BigInt(id) + 100n).toString();
  const roles: Role[] = [{ id, name: "@everyone", permissions: DEFAULT_EVERYONE.toString(), color: 0, hoist: false, position: 0, managed: false, mentionable: false }];
  return {
    key: code, id,
    properties: { id, name, icon: null, owner_id: U.nova.id, description: "A fictional community for the offline preview.", preferred_locale: locale,
      features: ["COMMUNITY", "DISCOVERABLE", "PREVIEW_ENABLED"], roles, emojis: [], joined_at: null, vanity_url_code: code, system_channel_id: channelId },
    roles, channels: [{ id: channelId, guild_id: id, type: ChannelType.GUILD_TEXT, name: "general", position: 0, permission_overwrites: [] }],
    threads: [], emojis: [], stickers: [], members: [], voiceStates: [], stages: new Map(),
    joinedAt: "2026-01-01T00:00:00.000Z", memberCount: 128, ch: { general: channelId }, role: { "@everyone": id },
  };
}

export function gameCommunityMockState(): GameCommunityMockState {
  const guilds = [community(GAME_COMMUNITY_FIXTURE.guildIds[1], "Orbit Workshop (Offline)", "en-US", GAME_COMMUNITY_FIXTURE.invite),
    community(GAME_COMMUNITY_FIXTURE.guildIds[2], "Atelier Orbite (Offline)", "fr", "offline-orbite"),
    community(GAME_COMMUNITY_FIXTURE.guildIds[3], "Orbit Werkstatt (Offline)", "de", "offline-werkstatt")];
  return { guilds: new Map(guilds.map((guild) => [guild.id, guild])), lurking: new Set(), failures: new Map() };
}
