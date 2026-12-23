import type { GameRecord } from "@/discord/games";
import { E } from "../fixtures/emoji";
import { hubGames, HUB_FIXTURE } from "../fixtures/guildSpace";
import { G } from "../fixtures/guilds";
import { DAY, NOW, iso, sf } from "../util";
import { fail, ok, q1, type Req, type Route } from "./core";
import { publicGuildByCode } from "./guilds";

const mode = () => new URLSearchParams(globalThis.location?.search).get("gameDiscovery");
const week = "2026-12-14";
const titles = [
  "Atlas Echo", "Lantern Trail", "Harbor Light", "Quartz Arcade", "Radio Garden", "Clockwork Coast", "Halcyon Lake", "Alpine Way",
  "River Taxi", "Ant Farm", "Mosaic Grove", "Arena Signals", "Autumn Workshop", "Starling Peak", "Neon Castles", "Astro League",
  "Paper Lanterns", "Arcade Parade", "Airship Architects", "Marshland", "Ocean Station", "Wildflower Valley", "Solar Rally", "Tidal Quarry",
  "Harvest Moonlight", "Lighthouse Trails", "Map Maker", "Garden Lines", "Clifftop Café", "Outpost Alpha", "Copper Atlas", "Cassette Islands",
];
const devices = [["desktop", "mobile"], ["console"], ["mobile"], ["desktop", "console"], ["roblox"]];
const additional: GameRecord[] = titles.map((name, i) => {
  const id = sf(Date.UTC(2025, 0, 1), 9000 + i);
  return {
    id, name, first_release_date: i === 0 ? "2026-12-11" : "2025-03-19", genres: [1 + (i % 5), 13],
    media: {
      ...(i !== 1 && { cover: { type: "url", value: `https://cdn.discordapp.com/app-assets/${id}/game-profile/cover.png?width=300&height=400` } }),
      icon: { type: "url", value: `https://cdn.discordapp.com/app-assets/${id}/game-profile/icon.png?width=128&height=128` },
    },
  };
});
const catalog = [...hubGames, ...additional];
const platforms = new Map(catalog.map((game, i) => [game.id, devices[i % devices.length]]));

export function discoveryGamesById(ids: Set<string>) {
  return mode() ? additional.filter((item) => ids.delete(item.id)) : [];
}

function counts<T>(values: readonly T[]) {
  const result = new Map<T, number>();
  for (const value of values) result.set(value, (result.get(value) ?? 0) + 1);
  return Array.from(result, ([value, count]) => ({ value, count }));
}
function search(req: Req) {
  const q = q1(req, "q") ?? "";
  if (mode() === "error") return fail(503, 0, "Games unavailable");
  const matches = catalog.filter((game) => game.name.toLowerCase().includes(q));
  if (req.path.endsWith("autocomplete")) {
    return ok(matches.slice(0, 8).map(({ id, name, media }) => ({ id, name, icon: media?.icon, platform_availability: platforms.get(id) })));
  }
  const { genres, platform_availability: filters } = req.query;
  const filtered = matches.filter((game) => (!genres?.length || game.genres?.some((id) => genres.includes(String(id)))) &&
    (!filters?.length || platforms.get(game.id)?.some((key) => filters.includes(key))));
  const offset = Number(q1(req, "offset"));
  return ok({
    games: filtered.slice(offset, offset + Number(q1(req, "limit"))), total_count: filtered.length,
    facets: { genres: counts(matches.flatMap((game) => game.genres ?? [])), platform_availability: counts(matches.flatMap((game) => platforms.get(game.id) ?? [])) },
  });
}

function trending() {
  if (mode() === "error") return fail(503, 0, "Chart unavailable");
  const games = mode() === "empty" ? [] : catalog.slice(0, 12);
  const arcade = publicGuildByCode("arcade");
  return ok({ week, games: games.map((game, i) => {
    const guild = i === 0 ? G.lounge : i === 1 ? arcade : undefined;
    return {
      game, game_id: game.id, rank: i + 1, total_players_pct_change: i === hubGames.length ? 0 : [0.273, -0.07, 0.111, 0.021][i % 4],
      categories: [{ id: 1 + i, rank: 2 }, { id: 18 - i, rank: 1 }],
      official_guild: guild && {
        id: guild.id, name: guild.properties.name, approximate_online_count: 150 + i, is_verified: !i, is_partnered: !!i,
        invite_link_url: `https://discord.gg/${guild.key}`, icon_url: `https://cdn.discordapp.com/icons/${guild.id}/logo.webp`,
      },
    };
  }) });
}

export const discoverGameRoutes: Route[] = [
  { method: "GET", pattern: /^\/games\/trending$/, handler: trending },
  { method: "GET", pattern: /^\/games\/(?:search|autocomplete)$/, matches: (req) => q1(req, "filter_group") === "showcase", handler: search },
  { method: "GET", pattern: /^\/users\/@me\/activities\/statistics\/applications$/, matches: () => mode() === "personal", handler: () => ok([
    { application_id: HUB_FIXTURE.gameOne, last_played_at: iso(NOW - DAY), total_duration: 5200 },
    { application_id: HUB_FIXTURE.gameTwo, last_played_at: iso(NOW - 3 * DAY), total_duration: 600 },
  ]) },
  { method: "GET", pattern: /^\/content-inventory\/users\/@me\/similar-games\/(\d+)$/, handler: ({ params: [id] }) =>
    ok({ similar_games: id === HUB_FIXTURE.gameOne ? [...additional.slice(0, 10), ...hubGames].map((game) => game.id) : [] }) },
  { method: "GET", pattern: /^\/games\/(\d+)\/announcements$/, handler: ({ params: [id] }) => {
    const channel_id = G.lounge.ch.announcements;
    if (id !== HUB_FIXTURE.gameOne) return ok({ messages: [] });
    return ok({ guild_id: G.lounge.id, channel_id, messages: [
      { id: sf(NOW, 9129), channel_id, type: 0, content: "# Workshop update\nCreate a **new island** with your friends.\n- More tools\n- Shared storage",
        timestamp: iso(NOW - DAY), embeds: [], attachments: [], reactions: [{ count: 1204, emoji: { id: null, name: E.tada } }] },
      { id: sf(NOW - DAY, 9130), channel_id, type: 0, content: "", timestamp: iso(NOW - 2 * DAY), embeds: [], attachments: [],
        poll: { question: { text: "Which biome should come next?" }, expiry: iso(NOW + 3 * DAY), allow_multiselect: false, layout_type: 1,
          answers: ["Reef", "Tundra", "Volcano", "Swamp"].map((text, i) => ({ answer_id: i + 1, poll_media: { text } })) } },
    ] });
  } },
  { method: "GET", pattern: /^\/games\/announcements\/latest$/, handler: ({ query }) => ok({
    announcements: query.game_ids.map((game_id) => ({ game_id, guild_id: G.lounge.id, message: game_id === HUB_FIXTURE.gameOne ? {
      id: sf(NOW, 9128), channel_id: G.lounge.channels[0].id, content: "# Workshop update\nCreate a new island with your friends.", timestamp: iso(NOW), embeds: [], attachments: [],
    } : null })),
  }) },
];
