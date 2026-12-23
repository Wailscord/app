import { useEffect, useMemo, useState } from "react";
import { canonicalGameId, gameIsRestricted, type ApplicationRecord, type GameRecord } from "@/discord/games";
import { api } from "@/stores/actions/messages";
import { useLinkedApplicationIds } from "@/stores/applicationAuthorization";
import { isApplicationRestricted, useApplications } from "@/stores/applications";
import { codedLinkSession } from "@/stores/codedLinks";
import { useGameStatistics } from "@/stores/gameStatistics";
import { useCurrentUser } from "@/stores/user";
import { isDeveloperMode, useUserSetting } from "@/stores/userSettings";
import { snowflake } from "@/utils/snowflake";
import { boardKey, type BoardGameType } from "./boardDraft";
import type { ProfileWidget } from "./contentTypes";

interface ImageField {
  presentation_type: string;
  value_type: string;
  value: string;
  fallback?: ImageField;
}
interface WidgetConfig {
  application_id: string;
  surfaces: {
    widget_top?: unknown;
    widget_bottom?: unknown;
    add_widget_preview?: { layout: string; components?: Record<string, { fields?: { image?: ImageField } }> };
  };
  resolved_assets?: { key: string; asset_id: string; metadata?: { width?: number; is_animated?: boolean } }[];
}
interface Catalog {
  applications: ApplicationRecord[];
  configs: Record<string, WidgetConfig[]>;
}
export interface AppChoice {
  app: ApplicationRecord;
  config: WidgetConfig;
  featured: boolean;
  linked: boolean;
  lastPlayed: number;
  recent: number;
  duration: number;
}
type Interest = BoardGameType | "clips_gallery";
export type Choice = Interest | AppChoice;
export interface BoardOptions { interests: Interest[]; apps: AppChoice[]; suggestions: Choice[] }
const interests: BoardGameType[] = ["favorite_games", "played_games", "current_games", "want_to_play_games"];

export function choiceKey(choice: Choice) {
  return typeof choice === "string" ? choice : `application:${choice.app.id}`;
}

export function applicationOptions(featured?: Catalog, developer?: Catalog) {
  const options = new Map<string, Pick<AppChoice, "app" | "config" | "featured">>();
  for (const catalog of [featured, developer]) {
    if (!catalog?.configs || !Array.isArray(catalog.applications)) continue;
    const byId = new Map(catalog.applications.map((app) => [app.id, app]));
    for (const [id, rows] of Object.entries(catalog.configs)) {
      const config = rows?.[0], app = byId.get(id);
      if (!snowflake(id) || options.has(id) || !app?.name || config?.application_id !== id) continue;
      const surfaces = config.surfaces;
      if (surfaces?.widget_top == null || surfaces.widget_bottom == null || surfaces.add_widget_preview == null) continue;
      options.set(id, { app, config, featured: catalog === featured });
    }
  }
  return [...options.values()];
}

export function boardChoices(widgets: ProfileWidget[], applications: AppChoice[], offerClips = false, highlights?: ReadonlySet<string>): BoardOptions {
  const used = new Set(widgets.map(({ data }) => boardKey(data)));
  const available: Interest[] = interests.filter((key) => !used.has(key));
  if (offerClips && widgets.length < 10 && !used.has("clips_gallery")) available.unshift("clips_gallery");
  const apps = applications.filter((option) => !used.has(choiceKey(option)));
  const suggestions: Choice[] = apps.filter((option) => option.featured && (option.linked || option.recent > 0))
    .sort((a, b) => Number(b.linked) - Number(a.linked) || b.duration - a.duration || b.lastPlayed - a.lastPlayed).slice(0, 2);
  function suggest(key: string) {
    const choice = available.find((type) => type === key) ?? apps.find(({ app }) => app.id === key);
    if (choice && !suggestions.includes(choice)) suggestions.push(choice);
  }
  suggest("clips_gallery");
  suggest("favorite_games");
  suggest("played_games");
  suggest("1346069614634864772");
  suggest("current_games");
  suggest("want_to_play_games");
  suggest("1323482066758930452");
  apps.sort((a, b) => (highlights ? Number(highlights.has(b.app.id)) - Number(highlights.has(a.app.id)) : 0) ||
    b.recent - a.recent || a.app.name.toLowerCase().localeCompare(b.app.name.toLowerCase()));
  return { interests: available, apps, suggestions: suggestions.slice(0, 6) };
}

export function useBoardResource<T>(path: string | null, query?: Record<string, string[]>) {
  const login = codedLinkSession();
  const [result, setResult] = useState<{ path: string; login: AbortSignal; data?: T }>();
  useEffect(() => {
    if (!path) { setResult(undefined); return; }
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, login]);
    queueMicrotask(() => {
      if (signal.aborted) return;
      void api<T>("GET", path, undefined, query, undefined, signal).then((data) => {
        if (!signal.aborted) setResult({ path, login, data });
      }, () => { if (!signal.aborted) setResult({ path, login }); });
    });
    return () => controller.abort();
  }, [path, login, query]);
  return path && path === result?.path && result.login === login && !login.aborted ? result : undefined;
}

function usePermittedGames(ids: string) {
  const [allowed, setAllowed] = useState<{ ids: string; games: Set<string> }>();
  useEffect(() => {
    if (!ids) { setAllowed(undefined); return; }
    let active = true;
    const games = ids.split(",");
    const batches = [];
    for (let i = 0; i < games.length; i += 20) {
      batches.push(api<GameRecord[]>("GET", "/games", undefined, { game_ids: games.slice(i, i + 20) }));
    }
    void Promise.allSettled(batches).then((results) => {
      if (!active) return;
      const permitted = new Set<string>();
      for (const result of results) if (result.status === "fulfilled") {
        for (const game of result.value) if (!gameIsRestricted(game, false)) permitted.add(game.id);
      }
      setAllowed({ ids, games: permitted });
    });
    return () => { active = false; };
  }, [ids]);
  return allowed?.ids === ids ? allowed.games : undefined;
}

export function useWidgetCatalog<T>(enabled: boolean) {
  const developer = useUserSetting(isDeveloperMode) && enabled;
  const featured = useBoardResource<T>(enabled ? "/widget-configs/featured" : null);
  const own = useBoardResource<T>(developer ? "/widget-configs/developer" : null);
  return { developer, featured, own };
}

function useEligibleWidgets(featured?: Catalog, developer?: Catalog) {
  const restricted = useCurrentUser()?.nsfw_allowed !== true;
  const revision = useApplications(s => s.revision);
  const options = useMemo(() => applicationOptions(featured, developer), [featured, developer]);
  const ids = useMemo(() => restricted ? [...new Set(options.map(({ app }) => canonicalGameId(app)).filter(snowflake))].join(",") : "",
    [restricted, options]);
  const allowed = usePermittedGames(ids);
  const eligible = useMemo(() => !restricted ? options : options.filter(({ app }) => {
    const id = canonicalGameId(app);
    return !isApplicationRestricted(app, false) && (!id || allowed?.has(id));
  }), [options, restricted, allowed, revision]);
  return { eligible, checking: !!ids && !allowed };
}

const recency = 90 * 86_400_000;

export function useFeaturedWidgetPlays() {
  const featured = useBoardResource<Catalog>("/widget-configs/featured");
  const { eligible } = useEligibleWidgets(featured?.data);
  const stats = useGameStatistics(eligible.length > 0);
  return useMemo(() => {
    const expires = new Map<string, number>();
    for (const { app } of eligible) {
      const id = canonicalGameId(app);
      const playedAt = id && stats?.get(id)?.playedAt;
      if (playedAt) expires.set(app.id, playedAt + recency);
    }
    return expires;
  }, [eligible, stats]);
}

export function useApplicationChoices(enabled: boolean, includeOffers: boolean) {
  const { developer, featured, own } = useWidgetCatalog<Catalog>(enabled);
  const { eligible, checking } = useEligibleWidgets(featured?.data, own?.data);
  const grants = useMemo(() => {
    const ids = new Set<string>();
    for (const { app, featured } of eligible) {
      ids.add(app.parent_id ?? app.id);
      if (includeOffers && featured) ids.add(app.id);
    }
    return [...ids].filter(snowflake);
  }, [eligible, includeOffers]);
  const linked = useLinkedApplicationIds(grants);
  const stats = useGameStatistics(eligible.some(({ featured }) => featured));
  const applications = useMemo(() => {
    const cutoff = Date.now() - recency;
    return eligible.map((option) => {
      const { app } = option;
      const game = canonicalGameId(app);
      const stat = game ? stats?.get(game) : undefined;
      const lastPlayed = stat?.playedAt ?? 0;
      return { ...option, linked: linked.has(app.parent_id ?? app.id), lastPlayed, recent: lastPlayed > cutoff ? lastPlayed : 0, duration: stat?.duration ?? 0 };
    });
  }, [eligible, linked, stats]);
  const loading = enabled && (!featured || (developer && !own) || checking);
  const error = enabled && !loading && (!featured?.data || (developer && !own?.data));
  return { applications, linked, loading, error };
}
