import { gameIsRestricted, type GameRecord } from "@/discord/games";
import { eligibleGameId } from "@/discord/gameSuggestions";
import { snowflake } from "@/utils/snowflake";
import type { BoardClip, BoardClipUpload, ProfileGame, ProfileWidget } from "./contentTypes";
import { profileWidgets } from "./profileContent";

export type BoardGames = Extract<ProfileWidget["data"], { games: ProfileGame[] }>;
export type BoardGameType = BoardGames["type"];
export const gameLimits = { favorite_games: 1, current_games: 5, played_games: 20, want_to_play_games: 20 } as const;

export function canAddBoardGame(game: GameRecord) {
  return eligibleGameId(game.id) && !gameIsRestricted(game, false);
}

export function boardKey(data: ProfileWidget["data"]) {
  return data.type === "application" ? "application:" + data.application_id : data.type;
}

export function inRotation(widgets: ProfileWidget[], gameId: string) {
  return widgets.some(({ data }) => data.type === "current_games" && data.games.some((game) => game.game_id === gameId));
}

export function addToRotation(widgets: ProfileWidget[], game: GameRecord) {
  if (!canAddBoardGame(game) || inRotation(widgets, game.id)) return widgets;
  const entry = { game_id: game.id };
  const existing = widgets.find(({ data }) => data.type === "current_games");
  if (existing?.data.type === "current_games") {
    const data: BoardGames = { ...existing.data, games: [entry, ...existing.data.games] };
    return widgets.map((widget) => widget === existing ? { ...widget, data } : widget);
  }
  if (widgets.length >= 10) return;
  const widget: ProfileWidget = { id: "draft:current_games", data: { type: "current_games", games: [entry] } };
  return [widget, ...widgets];
}

export function toggleBoardGame(widgets: ProfileWidget[], type: BoardGameType, gameId: string) {
  const existing = widgets.find(({ data }) => data.type === type);
  if (existing?.data.type !== type) {
    if (widgets.length >= 10) return;
    const widget: ProfileWidget = { id: `draft:${type}`, data: { type, games: [{ game_id: gameId }] } };
    return [widget, ...widgets];
  }
  const { games } = existing.data;
  const listed = games.some((game) => game.game_id === gameId);
  if (!listed && games.length >= gameLimits[type]) return widgets;
  const data: BoardGames = { ...existing.data, games: listed ? games.filter((game) => game.game_id !== gameId) : [{ game_id: gameId }, ...games] };
  return widgets.map((widget) => widget === existing ? { ...widget, data } : widget);
}

export function toggleBoardApplication(widgets: ProfileWidget[], applicationId: string) {
  const key = `application:${applicationId}`;
  const rest = widgets.filter(({ data }) => boardKey(data) !== key);
  if (rest.length < widgets.length) return rest;
  if (widgets.length >= 10) return;
  const widget: ProfileWidget = { id: `draft:${key}`, data: { type: "application", application_id: applicationId } };
  return [widget, ...widgets];
}

function unique(items: ProfileWidget[]) {
  return items.length <= 10 && new Set(items.map(({ data }) => boardKey(data))).size === items.length &&
    new Set(items.map(({ id }) => id)).size === items.length;
}

export const boardClipLimit = 4;

export function clipKey(clip: BoardClip) {
  return "id" in clip ? clip.id : `local:${clip.local_clip_id}`;
}

export function validClipFilename(filename: unknown): filename is string {
  return typeof filename === "string" && /^[\w.-]+(?:\/[\w.-]+)*$/.test(filename) && !/(^|\/)\.{1,2}(\/|$)/.test(filename);
}

function validClips(clips: BoardClip[]) {
  const ids = new Set<string>(), localIds = new Set<string>(), uploads = new Set<string>();
  for (const clip of clips) {
    if (clip.local_clip_id != null) {
      if (typeof clip.local_clip_id !== "string" || !/^[\w-]+$/.test(clip.local_clip_id) || localIds.has(clip.local_clip_id)) return false;
      localIds.add(clip.local_clip_id);
    }
    if ("id" in clip) {
      if (!snowflake(clip.id) || ids.has(clip.id) || typeof clip.file_id !== "string" || !/^[\w.-]+$/.test(clip.file_id) ||
        "upload_filename" in clip || (clip.game_id != null && !snowflake(clip.game_id))) return false;
      ids.add(clip.id);
    } else {
      if (!eligibleGameId(clip.game_id) || !clip.local_clip_id || "file_id" in clip ||
        !validClipFilename(clip.upload_filename) || uploads.has(clip.upload_filename)) return false;
      uploads.add(clip.upload_filename);
    }
  }
  return true;
}

export function settleBoardUpload(widgets: ProfileWidget[], upload: BoardClipUpload, filename?: string) {
  const gallery = widgets.find(({ data }) => data.type === "clips_gallery");
  if (gallery?.data.type !== "clips_gallery" || !gallery.data.clips.includes(upload)) return widgets;
  const clips = filename ? gallery.data.clips.map((clip) => clip === upload ? { ...upload, upload_filename: filename } : clip)
    : gallery.data.clips.filter((clip) => clip !== upload);
  return widgets.map((widget) => widget === gallery ? { ...widget, data: { type: "clips_gallery" as const, clips } } : widget);
}

export function withoutUploads(widgets: ProfileWidget[]) {
  let next = widgets;
  for (const { data } of widgets) {
    if (data.type !== "clips_gallery") continue;
    for (const clip of data.clips) if (!("id" in clip) && !clip.upload_filename) next = settleBoardUpload(next, clip);
  }
  return next;
}

export function readBoard(raw: unknown) {
  if (raw == null) return [];
  if (!Array.isArray(raw)) return;
  const widgets = profileWidgets(raw, true);
  if (!unique(widgets) || raw.length !== widgets.length) return;
  for (const [i, { data }] of widgets.entries()) {
    if ("games" in data && data.games.length !== raw[i].data.games.length) return;
    if (data.type === "clips_gallery" && (data.clips.length !== (raw[i].data.clips?.length ?? 0) || !validClips(data.clips))) return;
  }
  return widgets;
}

export function canSaveBoard(widgets: ProfileWidget[]) {
  return unique(widgets) && widgets.every(({ data }) => {
    if (data.type === "application") return snowflake(data.application_id);
    if (data.type === "clips_gallery") return data.clips.length <= boardClipLimit && validClips(data.clips) &&
      data.clips.every((clip) => (clip.title?.length ?? 0) <= 200);
    return data.games.length <= gameLimits[data.type] && new Set(data.games.map((game) => game.game_id)).size === data.games.length &&
      data.games.every((game) => snowflake(game.game_id));
  });
}

export function boardSubmission(widgets: ProfileWidget[]) {
  return widgets.filter(hasContent)
    .map(({ id, data }) => {
      const existing = snowflake(id) ? { id } : {};
      const { type } = data;
      if (type === "application") return { ...existing, data: { type, application_id: data.application_id } };
      if (type === "clips_gallery") {
        if (data.clips.length > boardClipLimit || !validClips(data.clips)) throw new Error("Invalid Board clips.");
        return { ...existing, data: { type, clips: data.clips.map((clip) => {
          const fields = { game_id: clip.game_id, title: clip.title ?? undefined, local_clip_id: clip.local_clip_id ?? undefined };
          return "id" in clip ? { ...fields, id: clip.id, file_id: clip.file_id, clip_events_timeline: clip.clip_events_timeline }
            : { ...fields, upload_filename: clip.upload_filename };
        }) } };
      }
      return { ...existing, data: { type, games: data.games.map(({ game_id, comment, tags }) => ({ game_id, comment, tags })) } };
    });
}

function sameGame(a: ProfileGame, b: ProfileGame, type: BoardGameType) {
  if (a.game_id !== b.game_id || (type === "favorite_games" && (a.comment || "") !== (b.comment || ""))) return false;
  if (type !== "favorite_games" && type !== "current_games") return true;
  return (a.tags?.length ?? 0) === (b.tags?.length ?? 0) && !a.tags?.some((tag, i) => tag !== b.tags?.[i]);
}

function hasContent({ data }: ProfileWidget) {
  return data.type === "application" || (data.type === "clips_gallery" ? data.clips.length : data.games.length) > 0;
}

function sameClip(saved: BoardClip, draft: BoardClip, confirming: boolean) {
  if (!("id" in saved) || saved.game_id !== draft.game_id || (saved.local_clip_id ?? "") !== (draft.local_clip_id ?? "") ||
    (saved.title ?? "") !== (draft.title ?? "")) return false;
  return "id" in draft ? draft.id === saved.id && draft.file_id === saved.file_id :
    confirming && !!draft.upload_filename && snowflake(saved.id) && !!saved.file_id && !("upload_filename" in saved);
}

export function boardChanged(saved: ProfileWidget[], draft: ProfileWidget[], confirming = false) {
  let index = 0;
  for (const widget of draft) {
    if (!hasContent(widget)) continue;
    const { id, data } = widget;
    while (index < saved.length && !hasContent(saved[index])) index++;
    const original = saved[index++];
    if (!original || (original.id !== id && (!confirming || snowflake(id)))) return true;
    const before = original.data;
    if (before === data) continue;
    if (boardKey(before) !== boardKey(data)) return true;
    if ("games" in before && "games" in data && (before.games.length !== data.games.length ||
      data.games.some((game, i) => !sameGame(before.games[i], game, data.type)))) return true;
    if (before.type === "clips_gallery" && data.type === "clips_gallery" && (before.clips.length !== data.clips.length ||
      data.clips.some((clip, i) => !sameClip(before.clips[i], clip, confirming)))) return true;
  }
  return saved.some((widget, i) => i >= index && hasContent(widget));
}
