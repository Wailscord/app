import type { Recap, Stats, StatsScreen, Topic, Trait } from "./types";

export function hasPersonal(topic: Topic, stats: Stats | null) {
  if (!stats) return false;
  switch (topic) {
    case "voice": return Math.round(stats.voice.total_voice_minutes) > 0;
    case "messages": return Math.round(stats.messages.num_messages_sent) > 0;
    case "servers": return stats.guilds.guilds.length > 0;
    case "emoji": return Math.round(stats.emojis.num_emojis_sent) > 0 && stats.emojis.emojis.length > 0;
    case "games": return Math.round(stats.games.total_games_played) > 0 && stats.games.games.length > 0;
    case "game_time": return Math.round(stats.games.total_days_played) > 0;
  }
}

export function topPercent(percentile?: number | null) {
  return percentile == null || percentile < 50 ? null : Math.max(1, Math.ceil(100 - percentile));
}

export type Chapter = Topic | "friends" | "finalize" | "summary";
export type Page =
  | { kind: "home" | "introduction"; chapter?: undefined }
  | { kind: "stats"; screen: StatsScreen; chapter: Topic | "friends" }
  | { kind: "edit"; trait: Trait | "finalize"; chapter: Topic | "finalize" }
  | { kind: "summary"; chapter: "summary" }
  | { kind: "share"; chapter?: undefined };

const topics = [
  ["voice", "face"], ["messages", "outfit"], ["servers", "hat"], ["emoji", "shoes"], ["games", "wearable"], ["game_time", "aura"],
] as const;

export function tour({ stats }: Pick<Recap, "stats">) {
  const pages: Page[] = [{ kind: "home" }, { kind: "introduction" }];
  for (const [chapter, trait] of topics) {
    if (stats && chapter !== "game_time" && !hasPersonal(chapter, stats)) {
      pages.push({ kind: "stats", chapter, screen: `${chapter}_intro` });
    }
    pages.push({ kind: "stats", chapter, screen: chapter });
    if (chapter === "servers" && hasPersonal(chapter, stats)) pages.push({ kind: "stats", chapter, screen: "top_server" });
    pages.push({ kind: "edit", trait, chapter });
  }
  if (stats?.sidekick) {
    if (stats.users.length) pages.push({ kind: "stats", chapter: "friends", screen: "squad_transition" },
      { kind: "stats", chapter: "friends", screen: "squad" });
    pages.push({ kind: "stats", chapter: "friends", screen: "sidekick" }, { kind: "stats", chapter: "friends", screen: "sidekick_leave" });
  }
  pages.push({ kind: "edit", chapter: "finalize", trait: "finalize" }, { kind: "summary", chapter: "summary" });
  if (stats) pages.push({ kind: "share" });
  return pages;
}
