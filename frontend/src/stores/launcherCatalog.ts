import { useCallback, useMemo, useState } from "react";
import { byPosition, type DirectoryApplication, type DirectoryCollectionResponse, type DirectorySearchResponse } from "@/discord/appDirectory";
import { ApplicationFlag, applicationFlags } from "@/discord/applicationFlags";
import { gameIsRestricted, type ApplicationRecord } from "@/discord/games";
import { useLocale } from "@/i18n";
import { proxied } from "@/platform/native";
import { cdnSize } from "@/utils/cdn";
import { snowflake } from "@/utils/snowflake";
import { api } from "./actions/messages";
import { directoryResource } from "./appDirectory";
import { rememberShelfCovers } from "./applicationCovers";
import { getApplication } from "./applications";
import { currentDeveloperShelf, type DeveloperShelf } from "./developerShelf";
import { recordLauncherNews, type LabelledActivity } from "./launcherNews";
import { useLurkingStore } from "./lurking";
import { getCurrentUser, useCurrentUser } from "./user";
import { useApplicationTestMode, isApplicationInTestMode } from "./testMode";

export interface LauncherItem {
  app: DirectoryApplication;
  image?: string;
  teamCover?: string | null;
  promoted?: boolean;
  inDevelopment?: boolean;
}
export interface LauncherSection { id: string; title: string; look: "row" | "medium" | "large"; items: LauncherItem[] }

interface Shelf {
  activities?: ({ application_id: string; supported_platforms?: string[]; requires_age_gate?: boolean } & LabelledActivity)[];
  applications?: DirectoryApplication[];
  assets?: Record<string, { name: string; id: string }[]>;
}

const APPENDS_REMAINING_ACTIVITIES = 1;
const PROMOTED_ITEM = 1;
const APPLICATION_BANNER = 3;
const PAGE_LIMIT = 5;

const { useResult: useCollections, load: loadLauncherCollections } = directoryResource(async (locale) => {
  const rows = await api<DirectoryCollectionResponse[]>("GET", "/application-directory-static/collections", undefined, {
    surface: ["2"], active_state: ["1"], platform: ["4"], locale: [locale], cache: ["true"],
  });
  for (const row of rows) row.application_directory_collection_items.sort(byPosition);
  return rows.sort(byPosition);
});

const voiceBanner = directoryResource(async (locale) => {
  const [row] = (await api<DirectoryCollectionResponse[]>("GET", "/application-directory-static/collections", undefined, {
    surface: ["3"], active_state: ["1"], platform: ["4"], locale: [locale], cache: ["true"],
  })).sort(byPosition);
  const item = row?.application_directory_collection_items.sort(byPosition)[0];
  const image = item && collectionImage(item, 584);
  return item?.type === APPLICATION_BANNER && item.application && image ? { app: item.application, image, description: item.description ?? "" } : null;
});

export const useVoiceBanner = () => voiceBanner.useResult().data;

const { useResult: useShelf, load: loadLauncherShelf } = directoryResource(async (_, guildId?: string) => {
  const generation = useLurkingStore.getState().generation;
  const shelf = await api<Shelf>("GET", "/activities/shelf", undefined, guildId ? { guild_id: [guildId] } : undefined);
  const ids = new Set<string>();
  for (const activity of shelf.activities ?? []) if (snowflake(activity.application_id)) ids.add(activity.application_id);
  recordLauncherNews(shelf.activities ?? []);
  if (shelf.assets) rememberShelfCovers(generation, ids, shelf.assets);
  return { ...shelf, ids: [...ids] };
}, 20, 0);

const hydration = directoryResource(async (_, ids: string[]) => {
  const apps: DirectoryApplication[] = [], missing: string[] = [];
  for (const id of ids) {
    const cached: (ApplicationRecord & Pick<DirectoryApplication, "embedded_activity_config">) | undefined = getApplication(id);
    if (cached?.embedded_activity_config) {
      apps.push({ ...cached, description: cached.description ?? undefined });
    } else missing.push(id);
  }
  if (missing.length) {
    const rows = await api<DirectoryApplication[]>("GET", "/applications/public", undefined, { application_ids: missing });
    apps.push(...rows);
  }
  return apps;
}, 20);

function allowed(app: DirectoryApplication, nsfwAllowed: boolean | null | undefined) {
  return !(nsfwAllowed === false && app.embedded_activity_config?.requires_age_gate) && !gameIsRestricted(app, nsfwAllowed);
}

export interface LauncherTestMode {
  app: DirectoryApplication;
  activity: boolean;
  authorizationGeneration: number;
}

export function launcherTestMode(): LauncherTestMode | undefined {
  const { application, originURL, authorizationGeneration } = useApplicationTestMode.getState();
  if (!application || !isApplicationInTestMode(application.id)) return;
  const app: DirectoryApplication = { ...application, description: application.description ?? undefined };
  const config = app.embedded_activity_config;
  const activity = !!originURL && Array.isArray(app.embedded_surfaces) && app.embedded_surfaces.includes(0) &&
    typeof config === "object" && config != null &&
    (!("application_id" in config) || config.application_id === app.id) &&
    Array.isArray(config.supported_platforms) && config.supported_platforms.includes("web");
  return { app, activity, authorizationGeneration };
}

function currentAuthorization(mode: LauncherTestMode) {
  return mode.authorizationGeneration === useApplicationTestMode.getState().authorizationGeneration &&
    isApplicationInTestMode(mode.app.id);
}

export function launcherAppCurrent(app: DirectoryApplication, mode: LauncherTestMode | undefined, developers?: DeveloperShelf) {
  const card = developers?.get(app.id);
  if (developers && card && (!currentDeveloperShelf(developers) || !allowed(card, getCurrentUser()?.nsfw_allowed))) return false;
  if (mode?.app.id !== app.id) return !isApplicationInTestMode(app.id);
  return currentAuthorization(mode) && allowed(mode.app, getCurrentUser()?.nsfw_allowed);
}

export function launcherActivityLabel(app: DirectoryApplication, now: number) {
  const web = app.embedded_activity_config?.client_platform_config?.web;
  if (!web || (web.label_type !== 1 && web.label_type !== 2) || !app.embedded_surfaces?.includes(0) ||
    !web.label_from || !web.label_until) return;
  const from = Date.parse(web.label_from), until = Date.parse(web.label_until);
  if (!(from < until) || now >= until) return;
  if (now <= from) return { next: from + 1 };
  return { next: until, key: web.label_type === 1 ? "y2b7CA" : "/qdhkk" } as const;
}

function shelfActivities(shelf: Shelf | undefined, hydrated: DirectoryApplication[] | undefined,
  nsfwAllowed: boolean | null | undefined, mode: LauncherTestMode | undefined, developers?: DeveloperShelf) {
  const apps = new Map<string, DirectoryApplication>();
  for (const app of shelf?.applications ?? []) apps.set(app.id, app);
  for (const app of hydrated ?? []) {
    const seed = apps.get(app.id);
    apps.set(app.id, seed ? { ...seed, ...app } : app);
  }
  const activities: DirectoryApplication[] = [];
  for (const config of shelf?.activities ?? []) {
    const app = apps.get(config.application_id);
    if (!app || app.id === mode?.app.id || developers?.has(app.id) || !snowflake(app.id) || !config.supported_platforms?.includes("web")) continue;
    if ((config.requires_age_gate && nsfwAllowed === false) || !allowed(app, nsfwAllowed)) continue;
    apps.delete(app.id);
    activities.push(app);
  }
  for (let i = 1; i < activities.length; i++) {
    const app = activities[i], config = app.embedded_activity_config;
    const label = config?.client_platform_config?.web?.label_type, rank = config?.shelf_rank;
    if ((label === 1 || label === 2) && rank != null && rank > 0 && rank <= i) {
      activities.splice(i, 1);
      activities.splice(rank - 1, 0, app);
    }
  }
  const duplicate = mode && developers?.get(mode.app.id);
  if (mode?.activity && allowed(mode.app, nsfwAllowed) && (!duplicate || allowed(duplicate, nsfwAllowed))) activities.unshift(mode.app);
  if (!developers?.size) return activities;
  const leading: DirectoryApplication[] = [];
  for (const app of developers.values()) {
    if (app.id !== mode?.app.id && allowed(app, nsfwAllowed)) leading.push(app);
  }
  return leading.concat(activities);
}

function collectionImage({ id, image_hash }: DirectoryCollectionResponse["application_directory_collection_items"][number], width: number) {
  if (!image_hash || !snowflake(id) || !/^[a-zA-Z0-9_-]+$/.test(image_hash)) return;
  return proxied(`https://cdn.discordapp.com/app-assets/application-directory/collection-items/${id}/${image_hash}.webp?size=${cdnSize(width * (globalThis.devicePixelRatio ?? 1))}`);
}

function itemFor(app: DirectoryApplication, mode: LauncherTestMode | undefined, developers?: DeveloperShelf,
  item?: DirectoryCollectionResponse["application_directory_collection_items"][number]): LauncherItem {
  const image = item && collectionImage(item, 500);
  const developer = developers?.get(app.id);
  const teamCover = developer ? developer.cover_id ?? null : undefined;
  const promoted = !!((item?.flags ?? 0) & PROMOTED_ITEM) || (applicationFlags(app) & ApplicationFlag.Promoted) !== 0n;
  return { app, image, teamCover, promoted, inDevelopment: app === mode?.app || !!developer };
}

export function launcherCatalog(rows: DirectoryCollectionResponse[] | undefined, shelf: Shelf | undefined,
  hydrated: DirectoryApplication[] | undefined, nsfwAllowed: boolean | null | undefined, mode?: LauncherTestMode, developers?: DeveloperShelf) {
  if (mode && !currentAuthorization(mode)) mode = undefined;
  if (developers && !currentDeveloperShelf(developers)) developers = undefined;
  const activities = shelfActivities(shelf, hydrated, nsfwAllowed, mode, developers);
  const sections: LauncherSection[] = [];
  const seen = new Set<string>();
  let appendTo: LauncherSection | undefined;
  for (const row of rows ?? []) {
    const look = row.type === 5 ? "large" : row.type === 6 ? "medium" : "row";
    const section: LauncherSection = { id: row.id, title: row.title, look, items: [] };
    for (const item of row.application_directory_collection_items) {
      const app = item.application;
      if (item.type !== 1 || !app || !snowflake(app.id) || seen.has(app.id) || !allowed(app, nsfwAllowed)) continue;
      const record = mode?.app.id === app.id ? mode.app : app;
      const developer = developers?.get(app.id);
      if (record !== app && !allowed(record, nsfwAllowed) || developer && !allowed(developer, nsfwAllowed)) continue;
      seen.add(app.id);
      section.items.push(itemFor(record, mode, developers, item));
    }
    if ((row.flags ?? 0) & APPENDS_REMAINING_ACTIVITIES) appendTo ??= section;
    if (section.items.length || section === appendTo) sections.push(section);
  }
  if (appendTo) {
    for (const app of activities) if (!seen.has(app.id)) appendTo.items.push(itemFor(app, mode, developers));
    if (!appendTo.items.length) sections.splice(sections.indexOf(appendTo), 1);
  }
  return { sections, activities };
}

export function useLauncherCatalog(guildId: string | undefined, mode: LauncherTestMode | undefined, developers?: DeveloperShelf) {
  const collections = useCollections();
  const shelf = useShelf(guildId);
  const publicApps = hydration.useResultWhen(!!shelf.data?.ids.length, shelf.data?.ids ?? []);
  const nsfwAllowed = useCurrentUser()?.nsfw_allowed;
  const catalog = useMemo(() => launcherCatalog(collections.data, shelf.data, publicApps.data, nsfwAllowed, mode, developers),
    [collections.data, shelf.data, publicApps.data, nsfwAllowed, mode, developers]);
  return { ...catalog, loading: collections.loading || shelf.loading, error: collections.error || shelf.error };
}

interface SearchPage { apps: DirectoryApplication[]; more: boolean }
const search = directoryResource(async (locale, query: string, guildId: string | undefined, page: number): Promise<SearchPage> => {
  const params: Record<string, string[]> = {
    query: [query], page: [String(page)], locale: [locale], integration_type: ["1"], min_user_install_command_count: ["1"],
    exclude_apps_with_custom_install_url: ["true"], exclude_non_embedded_apps: ["false"],
    exclude_embedded_apps_without_primary_entry_point_app_command: ["true"], source: ["1"],
  };
  if (guildId) params.guild_id = [guildId];
  const body = await api<DirectorySearchResponse>("GET", "/application-directory-static/search", undefined, params);
  const apps: DirectoryApplication[] = [];
  for (const row of body.results) if ((row.type === 1 || row.type === 2) && snowflake(row.data?.id)) apps.push(row.data);
  return { apps, more: body.results.length > 0 && page < body.num_pages && page < PAGE_LIMIT };
}, 20);
export { loadLauncherCollections, loadLauncherShelf };
export const loadLauncherHydration = hydration.load;
export const loadLauncherSearchPage = search.load;

export function launcherSearchApps(pages: SearchPage[], nsfwAllowed: boolean | null | undefined) {
  const seen = new Set<string>(), apps: DirectoryApplication[] = [];
  for (const page of pages) for (const app of page.apps) {
    if (seen.has(app.id) || !allowed(app, nsfwAllowed)) continue;
    seen.add(app.id);
    apps.push(app);
  }
  return apps;
}

export function useLauncherSearch(query: string, guildId?: string) {
  const locale = useLocale();
  const session = useLurkingStore((s) => s.generation);
  const nsfwAllowed = useCurrentUser()?.nsfw_allowed;
  const key = JSON.stringify([session, locale, guildId, query]);
  const [cursor, setCursor] = useState<{ key: string; previous: SearchPage[] }>({ key, previous: [] });
  const previous = cursor.key === key ? cursor.previous : [];
  if (cursor.key !== key) setCursor({ key, previous });
  const { data, loading, error } = search.useResultWhen(query.length > 0, query, guildId, previous.length + 1);
  const apps = useMemo(() => launcherSearchApps(data ? [...previous, data] : previous, nsfwAllowed), [previous, data, nsfwAllowed]);
  const more = !loading && data?.more === true;
  const loadMore = useCallback(() => {
    if (more) setCursor((current) => current === cursor ? { key, previous: [...previous, data] } : current);
  }, [cursor, key, previous, data, more]);
  return { apps, loading, error, more, loadMore };
}
