import { useEffect } from "react";
import type { GameRecord } from "@/discord/games";
import { destination } from "@/markdown/links";
import { api } from "@/stores/actions/messages";
import { cacheGameRecords } from "@/stores/actions/statusGames";
import { defineStore } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { gamesDiscoveryEnabled } from "@/stores/discovery";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";

export interface OfficialGuild {
  id: string;
  name: string;
  icon_url?: string | null;
  invite_link_url?: string | null;
  is_verified?: boolean;
  is_partnered?: boolean;
  approximate_online_count?: number | null;
}
export interface ChartEntry {
  game_id: string;
  rank: number;
  total_players_pct_change: number;
  categories: { id: number; rank: number }[];
  official_guild?: OfficialGuild | null;
}
interface TrendingResponse {
  week: string;
  games: (ChartEntry & { game: GameRecord })[];
}
interface WeeklyChart { week: string; entries: ChartEntry[] }
interface ChartState {
  v: number;
  chart?: WeeklyChart;
  loading: boolean;
  failed: boolean;
  nextFetch: number;
}
const initial = (): ChartState => ({ v: 0, loading: false, failed: false, nextFetch: 0 });
export const useChartStore = defineStore(initial);
on("READY", () => useChartStore.setState(initial(), true));

export function officialInviteCode(guild: OfficialGuild) {
  if (!snowflake(guild.id) || !guild.invite_link_url) return;
  const url = guild.invite_link_url;
  if (!url.startsWith("https://") && !url.startsWith("/invite/")) return;
  const target = destination(url.startsWith("/") ? `https://discord.com${url}` : url);
  if (target?.kind === "invite") return target.code;
}

export function newThisWeek(week: string, released: GameRecord["first_release_date"], change: number) {
  if (change !== 0 || !released) return false;
  const date = typeof released === "string" ? Date.parse(released.slice(0, 10)) : released;
  const elapsed = Date.parse(week) - date;
  return elapsed >= 0 && elapsed < 7 * 86_400_000;
}

export async function fetchTrending() {
  const { getState, setState } = useChartStore;
  const viewer = getCurrentUserId();
  if (!viewer || !gamesDiscoveryEnabled() || getState().loading || getState().nextFetch > Date.now()) return;
  setState({ loading: true });
  const pending = getState();
  try {
    const result = await api<TrendingResponse>("GET", "/games/trending");
    if (getState() !== pending || getCurrentUserId() !== viewer) return;
    const entries: ChartEntry[] = [], records: GameRecord[] = [];
    const included = new Set<string>();
    for (const { game, ...entry } of result.games) {
      if (!snowflake(entry.game_id) || entry.game_id !== game?.id || included.has(entry.game_id) ||
        !Number.isFinite(entry.total_players_pct_change) || !Number.isInteger(entry.rank) || entry.rank < 1 || !Array.isArray(entry.categories)) continue;
      included.add(entry.game_id);
      entries.push(entry);
      records.push(game);
    }
    cacheGameRecords(records);
    setState({ chart: { week: result.week, entries }, loading: false, failed: false, nextFetch: Date.now() + 6 * 3_600_000 });
  } catch {
    if (getState() === pending) setState({ loading: false, failed: true, nextFetch: Date.now() + 5 * 60_000 });
  }
}

export function useTrendingChart() {
  const state = useChartStore();
  const viewer = useUserStore((s) => s.currentUserId);
  useEffect(() => { void fetchTrending(); }, [viewer, state.nextFetch]);
  return state;
}
