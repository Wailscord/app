import type { GlobalStats, Recap, Stats } from "./types";
import { validCharacter } from "./traits";

const count = (n: number) => Number.isFinite(n) && n >= 0;
const rank = (n: number | null | undefined) => n == null || count(n) && n <= 100;
const id = (v: string) => typeof v === "string" && /^[1-9]\d{0,19}$/.test(v);
const hash = (v?: string | null) => v == null || typeof v === "string" && /^(a_)?[a-f0-9]{32}$/.test(v);
const text = (v: string) => typeof v === "string" && v.length > 0;
const each = <T>(list: T[], valid: (item: T) => boolean) => Array.isArray(list) && list.every(entry => entry != null && valid(entry));
const person = ({ user }: Stats["users"][number]) => !!user && id(user.id) && text(user.username) &&
  (user.global_name == null || typeof user.global_name === "string") && hash(user.avatar) &&
  (user.discriminator == null || typeof user.discriminator === "string");
const server = ({ guild }: GlobalStats["guilds"]["guilds_by_members"][number]) => !!guild && id(guild.id) && text(guild.name) && hash(guild.icon);
const game = ({ game }: GlobalStats["games"]["games_by_players"][number]) => !!game && id(game.id) && text(game.name) &&
  hash(game.icon_hash) && hash(game.banner_hash) && hash(game.cover_image_hash);
const emoji = (e: Stats["emojis"]["emojis"][number]) => !!e && text(e.name) && (e.id == null || id(e.id)) &&
  (e.animated == null || typeof e.animated === "boolean");

function globalStats(v: GlobalStats) {
  if (!v?.voice || !v.messages || !v.emojis || !v.guilds || !v.games) return false;
  const { voice, messages, emojis, guilds, games } = v;
  const hour = voice.peak_hour_utc;
  return (hour === null || Number.isInteger(hour) && hour >= 0 && hour < 24) && count(messages.num_words_sent) &&
    count(emojis.num_emojis_sent) && count(emojis.num_reactions_added) && each(emojis.emojis, e => emoji(e.emoji)) &&
    each(guilds.guilds_by_members, server) && count(games.num_users_played_every_day) && each(games.games_by_players, game) &&
    each(games.indie_games_by_players, game) && each(games.new_games_by_players, game) && each(games.games_by_stream_watch_minutes, game);
}

function personal(s: Stats) {
  if (!s?.voice || !s.messages || !s.guilds || !s.emojis || !s.games || !s.power) return false;
  const { voice, messages, guilds, emojis, games, users, sidekick, power } = s;
  return count(voice.total_voice_minutes) && rank(voice.total_voice_minutes_percentile) &&
    count(messages.num_messages_sent) && rank(messages.num_messages_sent_percentile) &&
    each(guilds.guilds, g => server(g) && count(g.num_messages_sent) && count(g.num_voice_minutes) &&
      count(g.num_days_interacted) && rank(g.num_days_interacted_percentile)) &&
    count(emojis.num_emojis_sent) && rank(emojis.num_emojis_sent_percentile) && each(emojis.emojis, emoji) &&
    count(games.total_games_played) && rank(games.total_games_played_percentile) && count(games.total_days_played) &&
    rank(games.total_days_played_percentile) && each(games.games, g => game(g) && count(g.num_sessions)) &&
    each(users, person) && (sidekick == null || person(sidekick) && count(sidekick.num_messages_sent) && count(sidekick.num_voice_minutes)) &&
    count(power.power_level) && rank(power.power_level_percentile);
}

export function parseRecap(value: unknown): Recap {
  const v = value as Recap;
  if (!globalStats(v?.global_stats) || v.stats != null && !personal(v.stats) || v.character != null && !validCharacter(v.character)) {
    throw new Error("Invalid Checkpoint response");
  }
  return { global_stats: v.global_stats, stats: v.stats ?? null, character: v.character ?? null };
}
