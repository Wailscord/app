import { useEffect } from "react";
import {
  directoryCollections, directorySearchResults, type DirectoryApplication, type DirectoryCategory,
  type DirectoryCollectionResponse, type DirectorySearchResponse,
} from "@/discord/appDirectory";
import { getLocale, useLocale } from "@/i18n";
import { api, DiscordAPIError } from "./actions/messages";
import { defineStore, readJSON, touch, writeJSON } from "./core";
import { on } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { getCurrentUserId } from "./user";

export type { DirectoryApplication, DirectoryCategory, DirectoryCollection, DirectorySearchResults } from "@/discord/appDirectory";

const DIRECTORY = "/application-directory-static";
const DIRECTORY_TTL = 10 * 60_000;
const GUILD_IDS_TTL = 24 * 60 * 60_000;

interface Result<T> { data?: T; loading: boolean; error: boolean }
interface Entry<T> {
  result: Result<T>;
  fetchedAt?: number;
}
const loading = { loading: true, error: false };

export function directoryResource<Args extends unknown[], T>(
  fetch: (locale: string, ...args: Args) => Promise<T>, limit?: number, ttl = DIRECTORY_TTL,
) {
  const initial = () => ({
    v: 0, locale: getLocale(), entries: new Map<string, Entry<T>>(),
    requests: new Map<string, { promise: Promise<T | undefined>; result: Result<T> }>(),
  });
  const useCache = defineStore(initial);
  on(["READY", "CONNECTION_CLOSED"], () => useCache.setState(initial(), true));

  async function load(...args: Args): Promise<T | undefined> {
    const account = getCurrentUserId();
    if (!account || !useLurkingStore.getState().connected) return;
    const locale = getLocale();
    if (useCache.getState().locale !== locale) useCache.setState(initial(), true);
    const { entries, requests } = useCache.getState();
    const key = JSON.stringify(args);
    const pending = requests.get(key);
    if (pending) return pending.promise;
    const previous = entries.get(key);
    if (previous?.fetchedAt != null && previous.fetchedAt + ttl > Date.now()) {
      if (limit) { entries.delete(key); entries.set(key, previous); }
      return previous.result.data;
    }

    const promise = (async () => {
      let entry: Entry<T>;
      try {
        const data = await fetch(locale, ...args);
        entry = { result: { data, loading: false, error: false }, fetchedAt: Date.now() };
      } catch {
        entry = { result: { loading: false, error: true } };
      }
      requests.delete(key);
      if (entries !== useCache.getState().entries || account !== getCurrentUserId() || locale !== getLocale()) return;
      entries.delete(key);
      entries.set(key, entry);
      if (limit && entries.size > limit) {
        const [oldest] = entries.keys();
        entries.delete(oldest);
      }
      touch(useCache);
      return entry.result.data;
    })();
    requests.set(key, { result: previous?.result.data ? { ...loading, data: previous.result.data } : loading, promise });
    touch(useCache);
    return promise;
  }

  function useResultWhen(enabled: boolean, ...args: Args): Result<T> {
    const locale = useLocale();
    const session = useLurkingStore((s) => enabled && s.connected ? s.generation : null);
    const key = JSON.stringify(args);
    const result = useCache((s) => session != null && s.locale === locale ? s.requests.get(key)?.result ?? s.entries.get(key)?.result : undefined);
    const missing = limit != null && result == null;
    useEffect(() => {
      if (!result?.loading && session != null && session === useLurkingStore.getState().generation && locale === getLocale()) void load(...args);
    }, [session, locale, key, missing]);
    return enabled ? result ?? loading : { loading: false, error: false };
  }
  function useResult(...args: Args) {
    return useResultWhen(true, ...args);
  }
  return { load, useResult, useResultWhen };
}

export const { useResult: useDirectoryCategories, load: loadDirectoryCategories } = directoryResource((locale) =>
  api<DirectoryCategory[]>("GET", `${DIRECTORY}/categories`, undefined, { locale: [locale] }));

export const { useResult: useDirectoryCollections, load: loadDirectoryCollections } = directoryResource(async (locale) => {
  const rows = await api<DirectoryCollectionResponse[]>("GET", `${DIRECTORY}/collections`, undefined, {
    surface: ["1"], active_state: ["1"], platform: ["4"], locale: [locale], cache: ["true"],
  });
  return directoryCollections(rows);
});

const search = directoryResource(async (locale, query: string, categoryId?: number, page?: number) => {
  const params: Record<string, string[]> = { query: [query], locale: [locale], source: ["0"] };
  if (page != null) {
    params.page = [String(page)];
    params.page_size = ["48"];
    params.category_id = [String(categoryId ?? 0)];
  }
  return directorySearchResults(await api<DirectorySearchResponse>("GET", `${DIRECTORY}/search`, undefined, params));
}, 20);

export function useDirectorySearch(query: string, categoryId?: number, page?: number) {
  return search.useResult(query, page == null ? undefined : categoryId ?? 0, page);
}
export function loadDirectorySearch(query: string, categoryId?: number, page?: number) {
  return search.load(query, page == null ? undefined : categoryId ?? 0, page);
}

const application = directoryResource(async (locale, id: string, preview: boolean) => {
  if (!/^\d+$/.test(id)) throw new Error("Invalid directory application ID");
  const params: Record<string, string[]> = { locale: [locale] };
  if (preview) params.nocache = ["true"];
  const app = await api<DirectoryApplication>("GET", `${DIRECTORY}/applications/${id}`, undefined, params);
  if (app.id !== id) throw new Error("The directory returned a different application");
  return app;
});

export function useDirectoryApplication(id: string, preview = false) {
  return application.useResult(id, preview);
}
export function loadDirectoryApplication(id: string, preview = false) {
  return application.load(id, preview);
}

export const { useResult: useSimilarApplications, load: loadSimilarApplications } = directoryResource(async (locale, id: string) => {
  if (!/^\d+$/.test(id)) throw new Error("Invalid directory application ID");
  const body = await api<{ applications: DirectoryApplication[] }>("GET", `${DIRECTORY}/applications/${id}/similar`, undefined, { locale: [locale] });
  return body.applications;
}, 20);

interface GuildIndex {
  applicationIdToGuildIds: Record<string, string[]>;
  lastFetchTimeMs?: number;
  nextFetchRetryTimeMs?: number;
}
type IntegrationChange = { applicationId: string; guildId: string; added: boolean } | { leftGuild: string };
const guildKey = (account: string) => `MyGuildApplicationsStore:${account}`;
const emptyGuilds: readonly string[] = [];

function initialGuilds() {
  const account = getCurrentUserId();
  const saved = account ? readJSON<GuildIndex | null>(guildKey(account), null) : null;
  return {
    v: 0, byApp: new Map(Object.entries(saved?.applicationIdToGuildIds ?? {})),
    lastFetchTimeMs: saved?.lastFetchTimeMs, nextFetchRetryTimeMs: saved?.nextFetchRetryTimeMs,
    changes: undefined as IntegrationChange[] | undefined,
  };
}
const useGuilds = defineStore(initialGuilds);
on(["READY", "CONNECTION_CLOSED"], () => useGuilds.setState(initialGuilds(), true));
on("LOGOUT", () => {
  const account = getCurrentUserId();
  if (account) globalThis.localStorage?.removeItem(guildKey(account));
});

function saveGuilds(account: string) {
  const { byApp, lastFetchTimeMs, nextFetchRetryTimeMs } = useGuilds.getState();
  writeJSON(guildKey(account), { applicationIdToGuildIds: Object.fromEntries(byApp), lastFetchTimeMs, nextFetchRetryTimeMs });
  touch(useGuilds);
}

function updateGuilds(byApp: Map<string, string[]>, change: IntegrationChange): boolean {
  if ("leftGuild" in change) {
    let changed = false;
    for (const applicationId of byApp.keys()) {
      if (updateGuilds(byApp, { applicationId, guildId: change.leftGuild, added: false })) changed = true;
    }
    return changed;
  }
  const { applicationId, guildId, added } = change;
  const ids = byApp.get(applicationId) ?? emptyGuilds;
  if (ids.includes(guildId) === added) return false;
  if (added) byApp.set(applicationId, [...ids, guildId]);
  else if (ids.length === 1) byApp.delete(applicationId);
  else byApp.set(applicationId, ids.filter((id) => id !== guildId));
  return true;
}

function integrationChanged(change: IntegrationChange) {
  const account = getCurrentUserId();
  if (!account || !useLurkingStore.getState().connected) return;
  const { byApp, changes } = useGuilds.getState();
  changes?.push(change);
  if (updateGuilds(byApp, change)) saveGuilds(account);
}
on<{ application?: { id: string }; guild_id: string }>("INTEGRATION_CREATE", ({ application, guild_id }) => {
  if (application?.id && guild_id) integrationChanged({ applicationId: application.id, guildId: guild_id, added: true });
});
on<{ application_id?: string; guild_id: string }>("INTEGRATION_DELETE", ({ application_id, guild_id }) => {
  if (application_id && guild_id) integrationChanged({ applicationId: application_id, guildId: guild_id, added: false });
});
on<{ id: string; unavailable?: boolean }>("GUILD_DELETE", ({ id, unavailable }) => {
  if (id && !unavailable) integrationChanged({ leftGuild: id });
});

export async function loadDirectoryGuildIds(): Promise<void> {
  const account = getCurrentUserId();
  const state = useGuilds.getState();
  if (!account || !useLurkingStore.getState().connected || state.changes) return;
  const now = Date.now();
  if ((state.lastFetchTimeMs != null && state.lastFetchTimeMs + GUILD_IDS_TTL > now) || (state.nextFetchRetryTimeMs ?? 0) > now) return;
  const changes: IntegrationChange[] = [];
  state.changes = changes;
  const current = () => useGuilds.getState().changes === changes && account === getCurrentUserId();
  try {
    const rows = await api<Record<string, string[]>>("GET", "/users/@me/guilds/integration-application-ids");
    if (!current()) return;
    const byApp = new Map<string, string[]>();
    for (const [guildId, applications] of Object.entries(rows)) {
      for (const id of applications) {
        const ids = byApp.get(id);
        if (!ids) byApp.set(id, [guildId]);
        else if (ids.at(-1) !== guildId) ids.push(guildId);
      }
    }
    for (const change of changes) updateGuilds(byApp, change);
    useGuilds.setState({ byApp, lastFetchTimeMs: Date.now(), nextFetchRetryTimeMs: undefined, changes: undefined });
  } catch (error) {
    if (!current()) return;
    const retry = error instanceof DiscordAPIError && error.status === 429 ? error.body.retry_after : undefined;
    useGuilds.setState({ changes: undefined, nextFetchRetryTimeMs: retry == null ? undefined : Date.now() + retry * 1000 });
    if (retry == null) return;
  }
  saveGuilds(account);
}

export function getDirectoryGuildIds(applicationId?: string): readonly string[] {
  if (!applicationId || !useLurkingStore.getState().connected) return emptyGuilds;
  return useGuilds.getState().byApp.get(applicationId) ?? emptyGuilds;
}

export function useDirectoryGuildIds(applicationId?: string): readonly string[] {
  const session = useLurkingStore((s) => s.connected ? s.generation : null);
  useEffect(() => {
    if (session != null && session === useLurkingStore.getState().generation) void loadDirectoryGuildIds();
  }, [session]);
  return useGuilds(() => getDirectoryGuildIds(applicationId));
}
