import { canonicalGameId, type ApplicationRecord, type GameRecord, type GameStatistic } from "@/discord/games";
import type { EmbedMedia, Message } from "@/discord/types";
import type { MarkdownNode } from "@/markdown/ast";
import { parserFor, RULES } from "@/markdown/parser";
import { proxied } from "@/platform/native";
import { useDataConsents } from "@/stores/actions/consent";
import { api, DiscordAPIError } from "@/stores/actions/messages";
import { cacheGameRecords, getCachedGame } from "@/stores/actions/statusGames";
import { getApplication } from "@/stores/applications";
import { defineStore, touch } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { loadGameStatistics } from "@/stores/gameStatistics";
import { useLurkingStore } from "@/stores/lurking";
import { getCurrentUserId } from "@/stores/user";
import { cdnSize } from "@/utils/cdn";
import { snowflake } from "@/utils/snowflake";
import { AttachmentFlags, hasFlag, messageText, MessageFlags, previewEmbed, sensitiveMedia, showsEmbeds } from "@/views/chat/constants";
import { discoveryGameVisible } from "./shared";

const MINUTE = 60_000;
const UPDATE_TTL = 15 * MINUTE;
const QUERY_TTL = 5 * MINUTE;
export const excludedSimilarGames: Record<string, true> = {
  "700136079562375258": true, "1402418693958275202": true, "1402418696126992445": true, "1417993715611467826": true,
};

interface History { source: ReadonlyMap<string, GameStatistic>; recent: GameStatistic[]; seeds: GameStatistic[] }
export interface RecentGame { game: GameRecord; applicationId: string; playedAt: number }
interface Recommendations { seed: GameRecord; games: GameRecord[] }
interface Announcement { game_id: string; message: Message | null }
interface Preview { text: string; image?: { src: string; alt: string } }
interface Update { preview?: Preview; fetchedAt?: number; delay?: number; retryAt?: number }
interface Failure { until: number; delay: number; attempts: number; automatic: boolean }
interface Session {
  request?: Promise<void>;
  history?: History;
  applications: Map<string, string | null>;
  unavailable: Map<string, number>;
  similar: Map<string, string[]>;
  updates: Map<string, Update>;
  checked?: { query: string; at: number };
  failures: Map<string, Failure>;
  nextRetry?: number;
}

function initial() {
  const session: Session = { applications: new Map(), unavailable: new Map(), similar: new Map(), updates: new Map(), failures: new Map() };
  return { v: 0, session, recent: undefined as RecentGame[] | undefined, because: undefined as Recommendations | null | undefined, retryAt: 0 };
}

export const usePersonalGames = defineStore(initial);
const { setState, getState } = usePersonalGames;
on(["READY", "CONNECTION_CLOSED", "AUTH_SESSION_CHANGE"], () => setState(initial(), true));
useDataConsents.subscribe((next, prev) => {
  if (prev.values?.personalization && !next.values?.personalization) setState(initial(), true);
});

function current(session: Session) {
  return getState().session === session && !!getCurrentUserId() && useLurkingStore.getState().connected &&
    useDataConsents.getState().values?.personalization === true;
}

function history(source: ReadonlyMap<string, GameStatistic>): History {
  const sorted = Array.from(source.values()).sort((a, b) => b.playedAt - a.playedAt);
  const seeds: GameStatistic[] = [];
  for (const row of sorted) {
    if (row.duration >= 30 * 60) seeds.push(row);
    if (seeds.length === 5) break;
  }
  return { source, recent: sorted.slice(0, 5), seeds };
}

async function resolveApplications(session: Session, rows: History) {
  const missing = new Set<string>();
  for (const { applicationId } of [...rows.recent, ...rows.seeds]) {
    if (session.applications.has(applicationId)) continue;
    const app = getApplication(applicationId);
    if (app) session.applications.set(applicationId, canonicalGameId(app) ?? null);
    else missing.add(applicationId);
  }
  if (!missing.size) return;
  const apps = await api<ApplicationRecord[]>("GET", "/applications/public", undefined, { application_ids: [...missing] }).catch(() => undefined);
  if (!current(session) || !Array.isArray(apps)) return;
  for (const id of missing) session.applications.set(id, null);
  for (const app of apps) {
    if (missing.has(app?.id)) session.applications.set(app.id, canonicalGameId(app) ?? null);
  }
}

async function loadGames(session: Session, ids: string[]) {
  if (!ids.length || !current(session)) return;
  const now = Date.now();
  const missing = ids.filter((id) => !getCachedGame(id) && (session.unavailable.get(id) ?? 0) <= now);
  const batches: Promise<void>[] = [];
  for (let i = 0; i < missing.length; i += 20) {
    const game_ids = missing.slice(i, i + 20);
    batches.push(api<GameRecord[]>("GET", "/games", undefined, { game_ids }).then((games) => {
      if (!current(session)) return;
      if (!Array.isArray(games)) return;
      cacheGameRecords(games.filter((game) => game_ids.includes(game?.id)));
      for (const id of game_ids) if (!getCachedGame(id)) session.unavailable.set(id, Infinity);
    }, () => {
      if (!current(session)) return;
      const retryAt = Date.now() + 15_000;
      for (const id of game_ids) session.unavailable.set(id, retryAt);
    }));
  }
  await Promise.all(batches);
}

function canonicalRows(session: Session, rows: GameStatistic[]) {
  const result = new Map<string, GameStatistic>();
  for (const row of rows) {
    const id = session.applications.get(row.applicationId);
    if (snowflake(id) && !result.has(id)) result.set(id, row);
  }
  return result;
}

function nextDelay(delay: number) {
  return Math.min(QUERY_TTL, delay * (1 + 2 * Math.random()));
}

async function query<T>(session: Session, key: string, initialDelay: number, lockout: number, request: () => Promise<T>) {
  if (!current(session)) return;
  const failure = session.failures.get(key);
  if (failure && Date.now() < failure.until) {
    if (failure.automatic) session.nextRetry = Math.min(session.nextRetry ?? Infinity, failure.until);
    return;
  }
  try {
    const data = await request();
    if (!current(session)) return;
    session.failures.delete(key);
    return data;
  } catch (error) {
    if (!current(session)) return;
    const attempts = failure?.automatic ? failure.attempts + 1 : 1;
    const automatic = attempts <= 5 && error instanceof DiscordAPIError && (error.status === 429 || error.status >= 500);
    const delay = automatic ? nextDelay(failure?.delay ?? initialDelay) : initialDelay;
    const after = error instanceof DiscordAPIError ? error.body.retry_after : undefined;
    const wait = Math.max(automatic ? delay : lockout, after && Number.isFinite(after) ? after * 1000 : 0);
    const until = Date.now() + wait;
    session.failures.set(key, { attempts, delay, until, automatic });
    if (automatic) session.nextRetry = Math.min(session.nextRetry ?? Infinity, until);
  }
}

async function recommendations(session: Session, seeds: Map<string, GameStatistic>): Promise<Recommendations | null> {
  for (const id of seeds.keys()) {
    const seed = getCachedGame(id);
    if (!seed || excludedSimilarGames[id] || !discoveryGameVisible(seed)) continue;
    let ids = session.similar.get(id);
    if (!ids) {
      const path = `/content-inventory/users/@me/similar-games/${id}`;
      const data = await query(session, path, 5_000, MINUTE, () => api<{ similar_games?: string[] }>("GET", path));
      if (!current(session) || !data) return null;
      ids = [...new Set(Array.isArray(data.similar_games) ? data.similar_games : [])]
        .filter((other) => snowflake(other) && other !== id && !excludedSimilarGames[other]);
      session.similar.set(id, ids);
    }
    await loadGames(session, ids);
    if (!current(session)) return null;
    const games: GameRecord[] = [];
    for (const other of ids) {
      const game = getCachedGame(other);
      if (!game || !discoveryGameVisible(game) || !(game.media?.cover?.value?.trim() || game.media?.icon?.value?.trim())) continue;
      games.push(game);
      if (games.length === 8) break;
    }
    if (games.length) return { seed, games };
  }
  return null;
}

const parse = parserFor(RULES);
function plain(nodes: MarkdownNode[]): string {
  let text = "";
  for (const node of nodes) {
    if (node.type === "spoiler") continue;
    if ("content" in node) text += typeof node.content === "string" ? node.content : plain(node.content);
    else if (node.type === "emoji") text += node.surrogate;
    else if (node.type === "list") text += node.items.map(plain).join(" ");
    else if (node.type === "br" || node.type === "newline") text += " ";
  }
  return text;
}

export function previewImage(message: Message, width?: number): Preview["image"] {
  let media: EmbedMedia | undefined;
  let alt = "";
  if (hasFlag(message.flags, MessageFlags.IS_COMPONENTS_V2)) {
    const gallery = message.components?.find((item) => item.type === 12 && !item.spoiler);
    const first = Array.isArray(gallery?.items) ? gallery.items[0] : undefined;
    if (first && !first.spoiler) {
      media = first.media;
      if (typeof first.description === "string") alt = first.description;
    }
  }
  if (!media) {
    const attachments = message.attachments?.filter((item) => !item.filename?.startsWith("SPOILER_") && !hasFlag(item.flags, AttachmentFlags.IS_SPOILER) && !sensitiveMedia(item.flags));
    const file = attachments?.find((item) => item.content_type?.startsWith("image/")) ?? attachments?.find((item) => item.content_type?.startsWith("video/"));
    if (file) {
      media = { url: file.url, proxy_url: file.proxy_url, content_type: file.content_type, width: file.width ?? undefined, height: file.height ?? undefined };
      alt = file.description ?? "";
    } else if (showsEmbeds(message.flags)) {
      const embeds = message.embeds;
      media = embeds?.find((e) => previewEmbed(e) && e.video && e.thumbnail && !sensitiveMedia(e.video.flags) && !hasFlag(e.video.flags, AttachmentFlags.IS_SPOILER))?.thumbnail
        ?? embeds?.find((e) => previewEmbed(e) && !e.video && e.image)?.image
        ?? embeds?.find((e) => previewEmbed(e) && !e.video && e.thumbnail)?.thumbnail;
    }
  }
  if (!media || sensitiveMedia(media.flags) || hasFlag(media.flags, AttachmentFlags.IS_SPOILER) || (media.content_type?.startsWith("video/") && !media.proxy_url)) return;
  const source = media.proxy_url ?? media.url;
  if (!URL.canParse(source)) return;
  const url = new URL(source);
  if (url.protocol !== "https:" || url.username || url.password || url.port || !["media.discordapp.net", "cdn.discordapp.com"].includes(url.hostname)) return;
  const size = cdnSize((width ?? 48) * (globalThis.devicePixelRatio ?? 1));
  const ratio = width ? media.width && media.height ? media.width / media.height : 16 / 9 : 1;
  url.searchParams.set("format", "webp");
  url.searchParams.set("width", String(size));
  url.searchParams.set("height", String(Math.round(size / ratio)));
  const src = proxied(url.href);
  if (src) return { src, alt };
}

export function usesEmbed(message: Message, content: string) {
  return showsEmbeds(message.flags) && (!content.trim() || /^https?:\/\/\S+$/.test(content.trim()));
}

export function announcementPreview(message: Message): Preview {
  let content = messageText(message, "summary");
  if (usesEmbed(message, content)) {
    const embed = message.embeds?.find(previewEmbed);
    content = embed?.title?.trim() || embed?.description || content;
  }
  const heading = /^#{1,3}[ \t]+([^\r\n]+)/.exec(content);
  const source = heading?.[1].trim() || content;
  const text = plain(parse(source, { inline: true, allowLinks: true, allowHeading: true, allowList: true, formatInline: true })).trim();
  return { text, image: previewImage(message) };
}

async function announcements(session: Session, ids: string[]) {
  if (!ids.length) return;
  const key = ids.join(",");
  const now = Date.now();
  if (session.checked?.query === key && now - session.checked.at < QUERY_TTL) return;
  const game_ids = ids.filter((id) => {
    const row = session.updates.get(id);
    return (row?.fetchedAt == null || now - row.fetchedAt >= UPDATE_TTL) && (row?.retryAt ?? 0) <= now;
  });
  if (!game_ids.length) return;
  const data = await query(session, key, 30_000, QUERY_TTL, () =>
    api<{ announcements: Announcement[] }>("GET", "/games/announcements/latest", undefined, { game_ids }));
  if (!current(session) || !data || !Array.isArray(data.announcements)) return;
  const fetchedAt = Date.now();
  for (const id of game_ids) {
    const item = data.announcements.find((row) => row.game_id === id);
    if (item) {
      session.updates.set(id, { fetchedAt, preview: item.message ? announcementPreview(item.message) : undefined });
    } else {
      const previous = session.updates.get(id);
      const delay = nextDelay(previous?.delay ?? 30_000);
      session.updates.set(id, { ...previous, delay, retryAt: fetchedAt + delay });
    }
  }
  if (ids.some((id) => session.updates.get(id)?.fetchedAt != null)) session.checked = { query: key, at: fetchedAt };
  touch(usePersonalGames);
}

async function populate(session: Session) {
  const stats = await loadGameStatistics();
  if (!current(session)) return;
  if (!stats) {
    setState({ recent: [], because: session.history ? getState().because : null });
    return;
  }
  if (session.history?.source !== stats) session.history = history(stats);
  const rows = session.history;
  await resolveApplications(session, rows);
  if (!current(session)) return;
  const recent = canonicalRows(session, rows.recent);
  const seeds = canonicalRows(session, rows.seeds);
  await loadGames(session, [...new Set([...recent.keys(), ...seeds.keys()])]);
  if (!current(session)) return;
  const entries: RecentGame[] = [];
  for (const [id, { applicationId, playedAt }] of recent) {
    const game = getCachedGame(id);
    if (game && discoveryGameVisible(game)) entries.push({ applicationId, game, playedAt });
  }
  setState({ recent: entries });
  await Promise.all([
    announcements(session, [...recent.keys()]),
    recommendations(session, seeds).then((because) => { if (current(session)) setState({ because }); }),
  ]);
}

export function loadPersonalShelves(): Promise<void> {
  const { session } = getState();
  if (!current(session)) return Promise.resolve();
  if (session.request) return session.request;
  session.nextRetry = undefined;
  session.request = populate(session).finally(() => {
    if (!current(session)) return;
    session.request = undefined;
    setState({ retryAt: session.nextRetry ?? 0 });
  });
  return session.request;
}
