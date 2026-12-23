import { t } from "@/i18n";
import type { LocalClip } from "./library";

export const datePresets = {
  today: "yOAWWM", yesterday: "PtV/Ti", threeDays: "xfmv7I", year: "+eE7zX", lastYear: "Nwj9v0", custom: "tv9apA",
} as const;

export interface ClipFilter {
  favorites?: boolean;
  games: string[];
  query: string;
  date?: keyof typeof datePresets;
  after?: string;
  before?: string;
  oldest?: boolean;
}

export function clipName(clip: LocalClip) {
  return clip.title || t("YMk5qU", { time: new Date(clip.createdAt).toLocaleString(undefined,
    { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) });
}

function days({ date, after, before }: ClipFilter, now: Date) {
  const year = now.getFullYear();
  const day = (offset: number) => new Date(year, now.getMonth(), now.getDate() + offset).getTime();
  switch (date) {
    case "today": return [day(0), day(1)];
    case "yesterday": return [day(-1), day(0)];
    case "threeDays": return [day(-2), day(1)];
    case "year": return [+new Date(year, 0), +new Date(year + 1, 0)];
    case "lastYear": return [+new Date(year - 1, 0), +new Date(year, 0)];
    case "custom": {
      const end = before ? new Date(`${before}T00:00:00`) : null;
      return [after ? Date.parse(`${after}T00:00:00`) : -Infinity, end ? end.setDate(end.getDate() + 1) : Infinity];
    }
    default: return [-Infinity, Infinity];
  }
}

export function filterClips(clips: readonly LocalClip[], filter: ClipFilter, now = new Date()) {
  const [start, end] = days(filter, now);
  const query = filter.query.toLocaleLowerCase().trim();
  const results = clips.filter(clip => (!filter.favorites || clip.isFavorite) && clip.createdAt >= start && clip.createdAt < end &&
    (!filter.games.length || clip.applicationId && filter.games.includes(clip.applicationId)) &&
    (!query || clipName(clip).toLocaleLowerCase().includes(query) || clip.applicationName?.toLocaleLowerCase().includes(query)));
  return results.sort(filter.oldest ? (a, b) => a.createdAt - b.createdAt : (a, b) => b.createdAt - a.createdAt);
}

export function gameFacets(clips: readonly LocalClip[]) {
  const games = new Map<string, { id: string; name: string; count: number }>();
  for (const { applicationId: id, applicationName: name } of clips) {
    if (!id || !name) continue;
    const game = games.get(id);
    if (game) game.count++;
    else games.set(id, { id, name, count: 1 });
  }
  return Array.from(games.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
