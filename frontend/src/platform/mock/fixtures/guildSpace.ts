import { ChannelType, type Channel } from "@/discord/types";
import type { GuildSpace, GuildSpaceCatalogEntry } from "@/discord/guildSpace";
import type { ApplicationRecord, GameRecord } from "@/discord/games";
import { murmurhash3 } from "@/utils/murmurhash";
import { G, GUILDS, type GuildFixture } from "./guilds";
import { U } from "./users";
import { NOW } from "../util";
import { GAME_COMMUNITY_FIXTURE } from "./gameCommunities";
import { GAME_COMMERCE_FIXTURE, gameCommerceGame, gameCommerceApplication } from "./gameCommerce";

export const HUB_EXPERIMENT_HASH = murmurhash3("2026-09-guild-spaces");
export const HUB_FIXTURE = {
  channel: "1400000000000000200", leaderboard: "1400000000000000201", whiteboard: "1400000000000000202",
  text: "1400000000000000203", music: "1400000000000000204", games: "1400000000000000205",
  gameOne: "1400000000000000250", gameTwo: "1400000000000000251", widgetPowerup: "1341586379779604621",
};

export interface GuildSpaceMockState {
  spaces: Map<string, GuildSpace>;
  catalog: GuildSpaceCatalogEntry[];
  hydration: Map<string, unknown>;
  sequence: number;
}

export const hubApplications: ApplicationRecord[] = [
  { id: HUB_FIXTURE.gameOne, name: "Pixel Foundry", type: 5, description: "Build a tiny world with your friends." },
  { id: HUB_FIXTURE.gameTwo, name: "Orbit Ranch", type: 5, description: "A quiet farming adventure among the stars." },
  { id: gameCommerceGame.id, name: gameCommerceGame.name, type: 5, description: "A fictional game and storefront for the offline preview." },
  { ...gameCommerceApplication, linked_games: [{ id: gameCommerceGame.id, application: { id: gameCommerceGame.id, name: gameCommerceGame.name, type: 5 } }] },
];
export const hubGames: GameRecord[] = hubApplications.filter((application) => application.type === 5).map((application, index) => ({
  id: application.id, name: application.name, description: application.description,
  linked_applications: application.id === gameCommerceGame.id ? gameCommerceGame.linked_applications : undefined,
  community_guild_ids: index === 1 ? undefined : [...GAME_COMMUNITY_FIXTURE.guildIds],
  media: {
    icon: { type: "url", value: `https://cdn.discordapp.com/app-assets/${application.id}/game-profile/icon.png?width=128&height=128` },
    cover: { type: "url", value: `https://cdn.discordapp.com/app-assets/${application.id}/game-profile/cover.png?width=300&height=400` },
    banner: { type: "url", value: `https://cdn.discordapp.com/app-assets/${application.id}/game-profile/banner.png?width=1400&height=500` },
  },
  screenshot_urls: [1, 2].map((image) => `https://cdn.discordapp.com/app-assets/${application.id}/game-profile/screenshot-${image}.png?width=800&height=450`),
  first_release_date: "2025-03-19T00:00:00.000Z", genres: [index === 0 ? 13 : 31], platforms: [6, 14],
  companies: [{ name: "Wailscord Game Studio", roles: [1, 2] }],
  ...(index === 0 && {
    opencritic_url: "https://opencritic.com/game/1/offline-demo",
    third_party_skus: [{ distributor: "steam", id: "10" }, { distributor: "xbox_game_pass", id: "OFFLINE" }, { distributor: "google_play", id: "invalid.example.game" }],
    reviews: {
      steam: { rating: 91, rating_count: 18420, recent_rating: 74, recent_rating_count: 260 },
      opencritic: { tier: 2, top_critic_rating: 84, top_critic_rating_count: 41 }, google_play: { rating: 4.4, rating_count: 90210 },
    },
  }),
  websites: [{ url: "https://example.com", category: 1 }, { url: "https://www.youtube.com/@offline", category: 9 },
    ...(index === 0 ? [{ url: "https://battle.net/offline", category: 20 }] : []), ...(index === 1 ? [] : [{ url: `https://discord.gg/${GAME_COMMUNITY_FIXTURE.invite}`, category: 18 }])],
}));

export function hubChannel(guild: GuildFixture, id: string): Channel {
  return { id, guild_id: guild.id, type: ChannelType.GUILD_SPACE, name: "Server Hub", position: 0, parent_id: null, permission_overwrites: [] };
}

export function hubHydration(guild: GuildFixture, type: string): unknown {
  const known = new Set(Object.values(U).map((user) => user.id));
  const users = guild.members.flatMap((member) => member.user_id && known.has(member.user_id) ? [member.user_id] : []).slice(0, 5);
  if (type === "leaderboard") {
    const date = new Date(NOW);
    const week = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - (date.getUTCDay() + 6) % 7);
    const timestamp = date.toISOString();
    return { stat: 1, next_stat: 2, week_start_ts: week / 1000, day_pt: timestamp, computed_at: timestamp,
      entries: users.map((user_id, index) => ({ user_id, rank: index + 1, value: (18 - index * 3) * 3600000, time_played_seconds: (18 - index * 3) * 3600,
        application_ids: [HUB_FIXTURE.gameOne, HUB_FIXTURE.gameTwo], application_count: 2 })) };
  }
  if (type === "popular_games") return { games: [
    { application_id: HUB_FIXTURE.gameOne, user_ids: users, total_users: users.length },
    { application_id: HUB_FIXTURE.gameTwo, user_ids: users.slice(0, 3), total_users: Math.min(3, users.length) },
    { application_id: GAME_COMMERCE_FIXTURE.gameId, user_ids: users.slice(0, 2), total_users: Math.min(2, users.length) },
  ], user_ids: users, total_users: users.length, total_games: 3 };
  if (type === "popular_music") return {
    ranked_songs: [{ track_external_id: "4uLU6hMCjMI75M1A2tKUQC", track_title: "Never Gonna Give You Up", artist_name: "Rick Astley", plays: 24 },
      { track_external_id: "0VjIjW4GlUZAMYd2vXMi3b", track_title: "Blinding Lights", artist_name: "The Weeknd", plays: 17 }],
    ranked_artists: [{ artist_external_id: "0gxyHStUsqpMadRV0Di1Qt", artist_name: "Rick Astley" }, { artist_external_id: "1Xyo4u8uXC1ZmMpatF05PJ", artist_name: "The Weeknd" }],
    top_listeners: users.slice(0, 3).map((user_id) => ({ user_id, tracks: [{ track_external_id: "4uLU6hMCjMI75M1A2tKUQC", track_title: "Never Gonna Give You Up", artist_name: "Rick Astley" }] })),
  };
  return null;
}

function initialSpace(): GuildSpace {
  const widget = (id: string, type: string, column: number, order: number, title: string) => ({ id, type, position: { column, order }, default_title: title,
    requires_hydration: ["leaderboard", "popular_games", "popular_music"].includes(type), locked: false, config: { type } });
  return { guild_id: G.lounge.id, channel_id: HUB_FIXTURE.channel, header: { custom_banner_hash: null }, widgets: [
    widget(HUB_FIXTURE.leaderboard, "leaderboard", 0, 0, "Gaming Leaderboard"),
    widget(HUB_FIXTURE.whiteboard, "whiteboard", 0, 1, "Whiteboard"),
    widget(HUB_FIXTURE.games, "popular_games", 1, 0, "Popular Games"),
    widget(HUB_FIXTURE.music, "popular_music", 1, 1, "Popular Music"),
    { ...widget(HUB_FIXTURE.text, "image_text", 0, 2, "Text & Image"), config: { type: "image_text", title: "Welcome to the Lounge", text: "Play together, share what you love, and make something new on the Whiteboard.", image_hash: null } },
  ] };
}

export function guildSpaceMockState(): GuildSpaceMockState {
  for (const guild of GUILDS) {
    guild.channels = guild.channels.filter((channel) => channel.type !== ChannelType.GUILD_SPACE);
    guild.properties.guild_space_settings = guild === G.lounge ? { enabled: true, publish_status: 1 } : undefined;
    const assignments = guild.properties.experiments?.assignments;
    guild.properties.experiments = { assignments: [...(assignments?.filter(([hash]) => hash !== HUB_EXPERIMENT_HASH) ?? []), [HUB_EXPERIMENT_HASH, 1]] };
  }
  const space = initialSpace();
  G.lounge.channels.push(hubChannel(G.lounge, HUB_FIXTURE.channel));
  const hydration = new Map<string, unknown>();
  for (const widget of space.widgets) if (widget.requires_hydration) hydration.set(widget.id, hubHydration(G.lounge, widget.type));
  return { spaces: new Map([[G.lounge.id, space]]), hydration, sequence: 100,
    catalog: [
      { type: "leaderboard", name: "Gaming Leaderboard", max_instances: 1 }, { type: "whiteboard", name: "Whiteboard", max_instances: 1 },
      { type: "popular_games", name: "Popular Games", max_instances: 1 }, { type: "popular_music", name: "Popular Music", max_instances: 1 },
      { type: "image_text", name: "Text & Image", max_instances: 3, locked: true, boost_price: 2, powerup_sku_id: HUB_FIXTURE.widgetPowerup },
    ] };
}
