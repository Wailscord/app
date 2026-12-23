import { t } from "@/i18n";
import { defineStore, touch, type Versioned } from "./core";
import { on } from "./dispatcher";
import { api } from "./actions/messages";
import type { DiscoverableGuild } from "./actions/guilds";

export const ALL_SERVERS = -1;
export const STUDENT_HUBS = -2;
const FEATURED_TTL = 10 * 60_000;

interface Page {
  guilds: Map<string, DiscoverableGuild>;
  offset: number;
  total: number;
  status: "loading" | "ready" | "error";
  fetchedAt: number;
  scrollTop?: number;
}
interface Search {
  query: string;
  initialCategory: number;
  initialLanguage?: string;
  category: number;
  counts?: Map<number, number>;
  pages: Map<string, Page>;
}
interface ServerDiscovery extends Versioned {
  tab: number;
  resetKey: number;
  language?: string;
  featured: Map<number, Page>;
  search?: Search;
  categories?: { locale: string; names: Map<number, string> };
}
interface SearchResponse {
  guilds: DiscoverableGuild[];
  total_count: number;
  categories?: { id: string | number; count: number }[];
}

function initial(): ServerDiscovery {
  return { v: 0, tab: ALL_SERVERS, resetKey: 0, featured: new Map() };
}
export const useServerDiscovery = defineStore(initial);
const { getState, setState } = useServerDiscovery;
export const useServerDraft = defineStore(() => ({ v: 0, query: "" }));
on(["READY", "AUTH_SESSION_CHANGE"], () => {
  setState(initial(), true);
  useServerDraft.setState({ query: "" });
});

on<{ guildId: string; memberCount?: number; onlineCount?: number }>("GUILD_PROFILE_FETCH_SUCCESS", ({ guildId, memberCount, onlineCount }) => {
  const { featured, search } = getState();
  function update(page: Page) {
    const card = page.guilds.get(guildId);
    if (!card) return;
    const members = memberCount != null && Number.isSafeInteger(memberCount) && memberCount >= 0 ? memberCount : card.approximate_member_count;
    const online = onlineCount != null && Number.isSafeInteger(onlineCount) && onlineCount >= 0 ? onlineCount : card.approximate_presence_count;
    if (members === card.approximate_member_count && online === card.approximate_presence_count) return;
    page.guilds.set(guildId, { ...card, approximate_member_count: members, approximate_presence_count: online });
    touch(useServerDiscovery);
  }
  featured.forEach(update);
  search?.pages.forEach(update);
});

export function resetServerDiscovery() {
  useServerDraft.setState({ query: "" });
  setState({ tab: ALL_SERVERS, language: undefined, search: undefined, resetKey: getState().resetKey + 1 });
}

export function selectServerTab(tab: number) {
  if (getState().search) useServerDraft.setState({ query: "" });
  setState({ tab, search: undefined });
}

export function submitServerSearch(query: string) {
  const { search, language } = getState();
  if (!query.trim() || search?.query === query) return;
  const category = search?.category ?? ALL_SERVERS;
  if (useServerDraft.getState().query !== query) useServerDraft.setState({ query });
  setState({ search: { query, category, initialCategory: category, initialLanguage: language, pages: new Map() } });
}

export function filterServerSearch(category: number, language = getState().language) {
  const { search } = getState();
  if (search) setState({ search: { ...search, category }, language });
}

export async function loadDiscoveryCategories(locale: string) {
  if (getState().categories?.locale === locale) return;
  const categories = { locale, names: new Map<number, string>() };
  setState({ categories });
  try {
    const data = await api<{ id: number; name: string }[]>("GET", "/discovery/categories", undefined, { locale: [locale], primary_only: ["false"] });
    if (getState().categories !== categories) return;
    for (const { id, name } of data) if (id > 0) categories.names.set(id, name);
    touch(useServerDiscovery);
  } catch {
    if (getState().categories === categories) setState({ categories: undefined });
  }
}

function searchKey(category: number, language?: string) {
  return `${category}:${language ?? ""}`;
}

export function discoveryPage({ featured, tab, search, language }: ServerDiscovery) {
  return search ? search.pages.get(searchKey(search.category, language)) : featured.get(tab);
}

export function serverFacets({ search, language }: ServerDiscovery) {
  const counts = new Map<number, number>();
  if (!search) return counts;
  const total = (id: number) => search.pages.get(searchKey(id, language))?.total ?? 0;
  counts.set(ALL_SERVERS, total(ALL_SERVERS));
  for (const [id, count] of search.counts ?? []) counts.set(id, count);
  if (!counts.has(search.initialCategory)) counts.set(search.initialCategory, total(search.initialCategory));
  return counts;
}

export async function loadDiscoveryServers(mode: "open" | "more" | "retry" = "open") {
  const state = getState();
  const { tab, search, language, featured } = state;
  if (tab === STUDENT_HUBS) return;
  const previous = discoveryPage(state);
  if (previous?.status === "loading") return;
  if (mode === "more" && (!search || !previous || previous.status !== "ready" || previous.offset >= previous.total)) return;
  if (mode === "open" && previous && (search || Date.now() - previous.fetchedAt < FEATURED_TTL)) return;
  const category = search?.category ?? tab;
  const key = searchKey(category, language);
  const page: Page = search && previous ? previous : { guilds: new Map(), offset: 0, total: 0, fetchedAt: 0, status: "loading" };
  page.status = "loading";
  if (search) search.pages.set(key, page);
  else featured.set(tab, page);
  touch(useServerDiscovery);

  const current = () => search ? getState().search?.pages === search.pages : getState().featured === featured;
  try {
    if (search) {
      const withCounts = page.offset === 0 && search.counts == null && category === search.initialCategory && language === search.initialLanguage;
      const params: Record<string, string[]> = {
        query: [search.query], offset: [String(page.offset)], limit: ["12"], with_counts: [String(withCounts)],
      };
      if (category !== ALL_SERVERS) params.category_id = [String(category)];
      if (language) params.language_code = [language];
      const data = await api<SearchResponse>("GET", "/discoverable-guilds/search", undefined, params);
      if (!current()) return;
      if (!Array.isArray(data.guilds) || !Number.isFinite(data.total_count)) throw new Error(t("4sILBU"));
      if (withCounts) {
        const counts = new Map<number, number>();
        for (const { id, count } of data.categories?.slice(0, 8) ?? []) counts.set(Number(id), count);
        const active = getState().search;
        if (active) active.counts = counts;
      }
      page.offset += data.guilds.length;
      page.total = data.guilds.length ? data.total_count : page.offset;
      for (const guild of data.guilds) page.guilds.set(guild.id, guild);
    } else {
      const params: Record<string, string[]> = tab === ALL_SERVERS ? { offset: ["0"], limit: ["30"] } : { categories: [String(tab)] };
      const data = await api<{ guilds: DiscoverableGuild[] }>("GET", "/discoverable-guilds", undefined, params);
      if (!current()) return;
      if (!Array.isArray(data.guilds)) throw new Error(t("4sILBU"));
      for (const guild of data.guilds) page.guilds.set(guild.id, guild);
    }
    page.status = "ready";
    page.fetchedAt = Date.now();
  } catch {
    if (!current()) return;
    page.status = "error";
  }
  touch(useServerDiscovery);
}
