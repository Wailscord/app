import type { GameAsset, GameRecord } from "@/discord/games";
import { api, DiscordAPIError } from "@/stores/actions/messages";
import { cacheGameRecords } from "@/stores/actions/statusGames";
import { defineStore, touch, type Versioned } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { getCurrentUserId } from "@/stores/user";

export const PAGE_SIZE = 25;
export const platforms = ["desktop", "mobile", "console", "roblox"] as const;
export type Platform = typeof platforms[number];
export type Suggestion = GameRecord & { icon?: GameAsset; platform_availability?: string[] };
interface Facet<T> { value: T; count: number }
interface Counts {
  total_count: number;
  facets: { genres: Facet<number>[]; platform_availability: Facet<Platform>[] };
}
interface Results extends Counts { games: GameRecord[] }
interface Entry<T> { expires: number; data?: T; loading: boolean }
interface Filters { genres: number[]; platforms: Platform[] }
export interface GameSearch extends Filters {
  query: string;
  page: number;
  entry: Entry<Results>;
  previous?: Counts;
}
interface GamesState extends Versioned {
  view: "featured" | "trending";
  input: string;
  search?: GameSearch;
  resetKey: number;
  pages: Map<string, Entry<Results>>;
  suggestions: Map<string, Entry<Suggestion[]>>;
}

function initial(): GamesState {
  return { v: 0, resetKey: 0, view: "featured", input: "", pages: new Map(), suggestions: new Map() };
}
export const useGamesSearch = defineStore(initial);
const { getState, setState } = useGamesSearch;
on("READY", () => setState({ ...initial(), resetKey: getState().resetKey + 1 }, true));

export function resetGamesSearch() {
  setState({ view: "featured", input: "", search: undefined, resetKey: getState().resetKey + 1 });
}

export function normalizeGameQuery(input: string) {
  return input.trim().toLowerCase().replaceAll("_", " ").slice(0, 100);
}

function fresh<T>(cache: Map<string, Entry<T>>, key: string) {
  const entry = cache.get(key);
  return entry && entry.expires > Date.now() ? entry : undefined;
}

function cached<T>(cache: Map<string, Entry<T>>, limit: number, key: string, load: () => Promise<T>, retry = false): Entry<T> {
  const found = fresh(cache, key);
  if (found && (!retry || found.loading || found.data)) return found;
  const entry: Entry<T> = { loading: true, expires: Infinity };
  cache.delete(key);
  if (cache.size >= limit) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  cache.set(key, entry);
  const session = getState().pages;
  async function fetchEntry(attempt = 0, delay = 500) {
    if (session !== getState().pages || cache.get(key) !== entry) return;
    try {
      entry.data = await load();
    } catch (error) {
      if (error instanceof DiscordAPIError && attempt < 5 &&
        (error.status === 429 || (error.status >= 500 && error.status !== 503))) {
        const next = Math.min(5_000, delay * (1 + 2 * Math.random()));
        setTimeout(() => void fetchEntry(attempt + 1, next), Math.max(next, (error.body.retry_after ?? 0) * 1000));
        return;
      }
    }
    if (session !== getState().pages) return;
    entry.loading = false;
    entry.expires = Date.now() + (entry.data ? 3_600_000 : 60_000);
    touch(useGamesSearch);
  }
  void fetchEntry();
  return entry;
}

export function autocompleteGames(query: string, group: "showcase" | "default" = "showcase") {
  const { suggestions } = getState();
  const key = (text: string) => group === "showcase" ? text : `${group}:${text}`;
  return cached(suggestions, 100, key(query), async () => {
    for (let i = query.length - 1; i >= 7; i--) {
      const previous = fresh(suggestions, key(query.slice(0, i)))?.data;
      if (previous?.length === 0) return [];
      if (previous) break;
    }
    const games = await api<Suggestion[] | null>("GET", "/games/autocomplete", undefined, { q: [query], filter_group: [group] });
    if (!games) return [];
    for (const game of games) game.id = String(game.id);
    return games;
  });
}

function searchGames(query: string, { genres, platforms }: Filters, page: number, retry = false) {
  const { search, pages } = getState();
  const q = normalizeGameQuery(query);
  if (!q || !getCurrentUserId()) return;
  const offset = (page - 1) * PAGE_SIZE;
  const key = JSON.stringify([q, genres, platforms, offset]);
  const entry = cached(pages, 50, key, async () => {
    const params: Record<string, string[]> = { q: [q], filter_group: ["showcase"], offset: [String(offset)], limit: [String(PAGE_SIZE)] };
    if (genres.length) params.genres = genres.map(String);
    if (platforms.length) params.platform_availability = platforms;
    const result = await api<Results>("GET", "/games/search", undefined, params);
    if (!Array.isArray(result.games) || !Number.isFinite(result.total_count) ||
      !Array.isArray(result.facets?.genres) || !Array.isArray(result.facets.platform_availability)) throw new Error("Invalid game search response");
    if (pages === getState().pages) cacheGameRecords(result.games);
    return result;
  }, retry);
  const previous = search?.query === query ? search.entry.data ?? search.previous : undefined;
  setState({ search: { query, genres, platforms, page, entry, previous } });
}

export function submitGameSearch() {
  const { input, search } = getState();
  const query = input.trim();
  const retry = search?.query === query && search.page === 1 && !search.genres.length && !search.platforms.length;
  searchGames(query, { genres: [], platforms: [] }, 1, retry);
}

export function toggleGameFilter(value: number | Platform) {
  const { search } = getState();
  if (!search) return;
  const { query, genres, platforms } = search;
  searchGames(query, typeof value === "number" ? {
    genres: genres.includes(value) ? genres.filter((id) => id !== value) : [...genres, value].sort((a, b) => a - b), platforms,
  } : {
    genres, platforms: platforms.includes(value) ? platforms.filter((id) => id !== value) : [...platforms, value].sort(),
  }, 1);
}

export function gamePageCount(total: number) {
  return Math.ceil(Math.min(total, 500) / PAGE_SIZE);
}

export function changeGamePage(page: number) {
  const { search } = getState();
  const counts = search?.entry.data ?? search?.previous;
  if (search && counts && page !== search.page && page >= 1 && page <= gamePageCount(counts.total_count)) {
    searchGames(search.query, search, page);
  }
}

export function filterOptions<T>(counts: Facet<T>[], selected: T[], compare: (a: T, b: T) => number) {
  const options = new Map(counts.map(({ value, count }) => [value, count]));
  for (const value of selected) if (!options.has(value)) options.set(value, 0);
  return [...options].sort(([a], [b]) => compare(a, b));
}
