import type { Message } from "@/discord/types";
import { t, type FormatValues, type MessageKey } from "@/i18n";

type SpaceData = NonNullable<Message["guild_space_data"]>;
export interface GuildSpaceCaption { message: MessageKey; values: FormatValues }

const LEADERBOARD_KEYS: Record<number, Record<number, MessageKey>> = {
  1: { 1: "unVTUQ", 2: "/JyaTi", 3: "5D7LjH" },
  2: { 1: "ptD18B", 2: "2IbyWO", 3: "Y6K3qc" },
  3: { 1: "8MO3bp", 2: "+aHNgn", 3: "CHYFwK" },
};

export function hasMusicEvent(event: number | undefined) {
  return event === 1 || event === 2 || event === 3;
}

export function musicCaption(music: SpaceData["music"], username: string | null): GuildSpaceCaption | null {
  if (!music || !hasMusicEvent(music.event)) return null;
  const title = music.track_title;
  const artist = music.artist_name;
  const message = music.event === 1 ? title != null && title.length > 0 ? "vqPR3w" : "Cf11AE"
    : music.event === 2 ? artist != null && artist.length > 0 ? "ZbrKrk" : "ygm9YB"
      : username != null && username.length > 0 ? "k41/aX" : "OlxQF3";
  return { message, values: { trackTitle: title ?? "", artistName: artist ?? "", username: username ?? "" } };
}

export function leaderboardCaption(board: SpaceData["leaderboard"], username: string | null, previous: string | null): GuildSpaceCaption | null {
  const message = board && LEADERBOARD_KEYS[board.event ?? 0]?.[board.stat ?? 0];
  if (!message || board?.user_id == null || board.value == null) return null;
  const duration = board.secondary_value != null && board.secondary_value > 0 ? board.secondary_value : board.value;
  const minutes = Math.floor(Math.max(duration, 0) / 60000);
  const hours = Math.floor(minutes / 60);
  const gameTime = t(hours === 0 ? "5AjG8l" : "Sa+h68", { hours, minutes: minutes % 60 });
  return { message, values: { username: username ?? t("sKdZ6U"), previousUsername: board.event === 3 ? previous ?? t("sKdZ6U") : "", value: board.value, gameTime } };
}
