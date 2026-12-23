import { canonicalGameId, type GameRecord } from "@/discord/games";
import { snowflake } from "@/utils/snowflake";
import type { LocalClip } from "@/views/clips/library";
import type { ResolvedGame } from "@/views/guildSpace/widgets/actions";
import { boardClipLimit, canAddBoardGame } from "./boardDraft";
import type { BoardClip } from "./contentTypes";

export interface BoardClipChoice {
  clip: LocalClip & { applicationId: string; isFavorite?: boolean };
  game: GameRecord;
}

export function hasBoardApplication(clip: LocalClip): clip is BoardClipChoice["clip"] {
  return snowflake(clip.applicationId) && typeof clip.id === "string" && /^[\w-]+$/.test(clip.id) &&
    Number.isSafeInteger(clip.size) && clip.size > 0 && Number.isFinite(clip.durationMs) && clip.durationMs > 0 && clip.durationMs <= 30_000 &&
    Number.isSafeInteger(clip.createdAt) && clip.createdAt > 0 && clip.createdAt <= 8.64e15;
}

function allowed(game: GameRecord) {
  const classification = game.content_classification;
  if (typeof game.name !== "string" || !game.name.trim()) return false;
  if (classification != null && (typeof classification !== "object" || Array.isArray(classification))) return false;
  if (classification?.developer_age_restricted != null && typeof classification.developer_age_restricted !== "boolean") return false;
  const ratings = classification?.agency_ratings;
  if (ratings != null) {
    if (typeof ratings !== "object" || Array.isArray(ratings)) return false;
    if (ratings.esrb != null && !Number.isInteger(ratings.esrb.rating)) return false;
    if (ratings.gop != null && !Number.isInteger(ratings.gop.classification)) return false;
    if (ratings.igdb != null && (typeof ratings.igdb !== "object" || Array.isArray(ratings.igdb))) return false;
    const themes = ratings.igdb?.themes;
    if (themes != null && (!Array.isArray(themes) || !themes.every(Number.isInteger))) return false;
  }
  return canAddBoardGame(game);
}

export function boardClipGame(id: string, resolved?: ResolvedGame) {
  if (!resolved?.game || resolved.application?.id !== id) return;
  const { application, game } = resolved;
  if (!allowed(application) || !allowed(game)) return;
  if (application.linked_games != null && (!Array.isArray(application.linked_games) || application.linked_games.some((link) => !link))) return;
  if (canonicalGameId(application) !== game.id) return;
  if (application.id !== game.id) {
    const linked = application.linked_games?.find((row) => row.id === game.id)?.application;
    if (linked?.id !== game.id || !allowed(linked)) return;
  }
  return game;
}

export function boardClipChoices(clips: readonly LocalClip[], games?: ReadonlyMap<string, ResolvedGame>) {
  const choices = new Map<string, BoardClipChoice>();
  if (games) for (const clip of clips) {
    if (!hasBoardApplication(clip)) continue;
    const game = boardClipGame(clip.applicationId, games.get(clip.applicationId));
    if (game) choices.set(clip.id, { clip, game });
  }
  return choices;
}

export function availableBoardClips(choices: ReadonlyMap<string, BoardClipChoice>, gallery: BoardClip[]) {
  if (gallery.length >= boardClipLimit) return [];
  const options = [];
  for (const option of choices.values()) {
    if (!gallery.some((item) => item.local_clip_id === option.clip.id)) options.push(option);
  }
  return options;
}

export function suggestedBoardClips(options: BoardClipChoice[]) {
  const suggestions = [];
  for (const favorite of [true, false]) {
    for (const option of options) {
      if ((option.clip.isFavorite === true) !== favorite) continue;
      suggestions.push(option);
      if (suggestions.length === 3) return suggestions;
    }
  }
  return suggestions;
}
