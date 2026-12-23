import { defineStore, readJSON, writeJSON } from "./core";
import { VOICE_LAUNCHER_BADGE, useVersionDismissed } from "./discovery";

const KEY = "voiceLauncherNews";
interface News { from: number; until: number }
interface Label { label_from?: string | null; label_until?: string | null; omit_badge_from_surfaces?: string[] }
export interface LabelledActivity { client_platform_config?: { web?: Label | null } | null }

const useNews = defineStore(() => ({ v: 0, news: readJSON<News | null>(KEY, null) }));

export function launcherNews(activities: readonly LabelledActivity[], now = Date.now()): News | null {
  let newest: News | null = null;
  for (const { client_platform_config: config } of activities) {
    const label = config?.web;
    if (!label?.label_from || !label.label_until || label.omit_badge_from_surfaces?.includes("voice_launcher")) continue;
    const from = Date.parse(label.label_from), until = Date.parse(label.label_until);
    if (from <= now && until >= now && (!newest || from > newest.from)) newest = { from, until };
  }
  return newest;
}

export function recordLauncherNews(activities: readonly LabelledActivity[]) {
  const news = launcherNews(activities);
  writeJSON(KEY, news);
  useNews.setState({ news });
}

export function useLauncherBadge(): number {
  const news = useNews((state) => state.news), now = Date.now();
  const version = news && news.from < now && news.until > now ? Math.floor(news.from / 1000) : 0;
  return useVersionDismissed(VOICE_LAUNCHER_BADGE, version) ? 0 : version;
}
