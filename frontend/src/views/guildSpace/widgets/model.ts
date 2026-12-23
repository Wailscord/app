import type { PermissionOverwrite } from "@/discord/types";
import type { GuildSpaceWidgetConfig } from "@/discord/guildSpace";

export const ACTIVITY_PERMISSION = 1n << 39n;
export interface LeaderboardEntry { user_id: string; rank: number; value: number; time_played_seconds: number; application_ids: string[]; application_count: number }
export interface LeaderboardData { stat: number; next_stat?: number; entries: LeaderboardEntry[]; week_start_ts: number; day_pt?: string | null; computed_at?: string | null }
export interface PopularGame { application_id: string; user_ids: string[]; total_users: number }
export interface GamesData { games: PopularGame[]; user_ids: string[]; total_users: number; total_games: number }
export interface Song { track_external_id: string; track_title?: string | null; artist_name?: string | null; cover_art_hash?: string | null; plays?: number }
export interface Artist { artist_external_id: string; artist_name?: string | null; artist_image_hash?: string | null }
export interface Listener { user_id: string; tracks?: Song[] | null; latest_track_external_id?: string | null; latest_track_title?: string | null; latest_artist_name?: string | null; latest_cover_art_hash?: string | null }
export interface MusicData { ranked_songs: (Song & { plays: number })[]; ranked_artists: Artist[]; top_listeners: Listener[] }
export type MusicTab = "top_songs" | "top_artists" | "top_listeners";

function record(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nullableString = (value: unknown) => value == null || typeof value === "string";
function song(value: unknown): value is Song { return record(value) && typeof value.track_external_id === "string" && nullableString(value.track_title) && nullableString(value.artist_name) && nullableString(value.cover_art_hash) && (value.plays == null || finite(value.plays)); }
export function leaderboardData(value: unknown): LeaderboardData | undefined {
  if (!record(value) || !finite(value.stat) || !finite(value.week_start_ts) || !nullableString(value.day_pt) || !nullableString(value.computed_at) || !Array.isArray(value.entries)) return;
  if (!value.entries.every((entry) => record(entry) && typeof entry.user_id === "string" && finite(entry.rank) && finite(entry.value) && finite(entry.time_played_seconds) && strings(entry.application_ids) && finite(entry.application_count))) return;
  return { stat: value.stat, next_stat: typeof value.next_stat === "number" ? value.next_stat : undefined, week_start_ts: value.week_start_ts, day_pt: value.day_pt as string | null | undefined, computed_at: value.computed_at as string | null | undefined, entries: value.entries as LeaderboardEntry[] };
}
export function gamesData(value: unknown): GamesData | undefined {
  if (!record(value) || !Array.isArray(value.games) || !strings(value.user_ids) || !finite(value.total_users) || !finite(value.total_games)) return;
  if (!value.games.every((entry) => record(entry) && typeof entry.application_id === "string" && strings(entry.user_ids) && finite(entry.total_users))) return;
  return { games: value.games as PopularGame[], user_ids: value.user_ids, total_users: value.total_users, total_games: value.total_games };
}
export function musicData(value: unknown): MusicData | undefined {
  if (!record(value) || !Array.isArray(value.ranked_songs) || !value.ranked_songs.every((entry): entry is Song & { plays: number } => song(entry) && finite(entry.plays)) || !Array.isArray(value.ranked_artists) || !Array.isArray(value.top_listeners)) return;
  if (!value.ranked_artists.every((artist) => record(artist) && typeof artist.artist_external_id === "string" && nullableString(artist.artist_name) && nullableString(artist.artist_image_hash))) return;
  if (!value.top_listeners.every((listener) => record(listener) && typeof listener.user_id === "string" && nullableString(listener.latest_track_external_id) && nullableString(listener.latest_track_title) && nullableString(listener.latest_artist_name) && nullableString(listener.latest_cover_art_hash) && (listener.tracks == null || (Array.isArray(listener.tracks) && listener.tracks.every(song))))) return;
  return { ranked_songs: value.ranked_songs, ranked_artists: value.ranked_artists as Artist[], top_listeners: value.top_listeners as Listener[] };
}
export function filterLeaderboard(data: LeaderboardData, currentId: string | null, contributing: boolean) {
  if (contributing || !currentId) return data;
  if (!data.entries.some((entry) => entry.user_id === currentId)) return data;
  return { ...data, entries: data.entries.filter((entry) => entry.user_id !== currentId).map((entry, index) => ({ ...entry, rank: index + 1 })) };
}
export function filterMusic(data: MusicData, currentId: string | null, contributing: boolean, status: string) {
  if (contributing && status !== "offline" && status !== "invisible" || !currentId) return data;
  if (!data.top_listeners.some((listener) => listener.user_id === currentId)) return data;
  return { ...data, top_listeners: data.top_listeners.filter((listener) => listener.user_id !== currentId) };
}
export function leaderboardPodium(data: LeaderboardData) {
  const day = data.day_pt == null ? NaN : Date.parse(data.day_pt);
  return data.entries.length >= 3 && Number.isFinite(day) && Math.floor(day / 86_400_000) === Math.floor(data.week_start_ts / 86_400) + 6;
}
export function musicEmpty(data: MusicData) { return data.ranked_songs.reduce((plays, entry) => plays + (entry.plays ?? 0), 0) < 1; }
export function selectedActivityRoles(overwrites: readonly PermissionOverwrite[], guildId: string): string[] {
  if (!(BigInt(overwrites.find((entry) => entry.type === 0 && entry.id === guildId)?.deny ?? "0") & ACTIVITY_PERMISSION)) return [];
  return overwrites.filter((entry) => entry.type === 0 && entry.id !== guildId && (BigInt(entry.allow) & ACTIVITY_PERMISSION) !== 0n).map((entry) => entry.id);
}
export function activityOverwrites(overwrites: readonly PermissionOverwrite[], guildId: string, selected: readonly string[]): PermissionOverwrite[] {
  const roles = new Set(selected);
  const next = overwrites.map((entry) => {
    if (entry.type !== 0) return entry;
    let allow = BigInt(entry.allow) & ~ACTIVITY_PERMISSION;
    let deny = BigInt(entry.deny) & ~ACTIVITY_PERMISSION;
    if (roles.size && entry.id === guildId) deny |= ACTIVITY_PERMISSION;
    else if (roles.has(entry.id)) allow |= ACTIVITY_PERMISSION;
    return { ...entry, allow: String(allow), deny: String(deny) };
  });
  if (roles.size && !next.some((entry) => entry.type === 0 && entry.id === guildId)) next.push({ id: guildId, type: 0, allow: "0", deny: String(ACTIVITY_PERMISSION) });
  for (const id of roles) if (id !== guildId && !next.some((entry) => entry.type === 0 && entry.id === id)) next.push({ id, type: 0, allow: String(ACTIVITY_PERMISSION), deny: "0" });
  return next;
}
export function imageTextConfig(original: GuildSpaceWidgetConfig, title: string, text: string, image: string | null | undefined): GuildSpaceWidgetConfig | undefined {
  if (title.length > 100 || text.length > 500 || !text.length && !(image !== undefined ? image !== null : original.image_hash != null)) return;
  return { type: "image_text", image_hash: original.image_hash, title: title.length ? title : null, text: text.length ? text : null, ...(image !== undefined ? { image } : {}) };
}
