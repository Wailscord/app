import { t } from "@/i18n";
import type { LocalClip } from "./library";

export interface ClipPicker {
  eligible(clip: LocalClip): boolean;
  pick(clip: LocalClip): void;
}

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

export interface ClipGroup { id: string; clips: LocalClip[] }

const SESSION_GAP = 4 * 60 * 60 * 1000;

export function clipSessions(clips: readonly LocalClip[]) {
  const sessions: ClipGroup[] = [];
  for (const clip of [...clips].sort((a, b) => b.createdAt - a.createdAt)) {
    const last = sessions.at(-1), previous = last?.clips.at(-1);
    if (last && previous && previous.applicationId === clip.applicationId && previous.createdAt - clip.createdAt <= SESSION_GAP) last.clips.push(clip);
    else sessions.push({ id: clip.id, clips: [clip] });
  }
  return sessions;
}

export function clipMonths(clips: readonly LocalClip[], now = new Date()) {
  const today = now.toDateString();
  const groups = new Map<string, LocalClip[]>([[t("kB2R/0"), []]]);
  for (const clip of clips) {
    const date = new Date(clip.createdAt);
    const title = date.toDateString() === today ? t("kB2R/0") : date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    const group = groups.get(title);
    if (group) group.push(clip); else groups.set(title, [clip]);
  }
  return Array.from(groups, ([id, clips]) => ({ id, clips })).filter((group) => group.clips.length);
}
