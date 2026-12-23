export type Trait = "base" | "face" | "hat" | "outfit" | "shoes" | "wearable" | "aura";
export type Character = Record<Trait, number>;

interface Game {
  id: string;
  name: string;
  icon_hash?: string | null;
  banner_hash?: string | null;
  cover_image_hash?: string | null;
}
interface Guild { id: string; name: string; icon?: string | null }
interface Person { id: string; username: string; avatar?: string | null; global_name?: string | null; discriminator?: string }
interface Emoji { name: string; id?: string | null; animated?: boolean }

export interface Stats {
  voice: { total_voice_minutes: number; total_voice_minutes_percentile?: number | null };
  messages: { num_messages_sent: number; num_messages_sent_percentile?: number | null };
  guilds: { guilds: { guild: Guild; num_messages_sent: number; num_voice_minutes: number; num_days_interacted: number; num_days_interacted_percentile?: number | null }[] };
  emojis: { emojis: Emoji[]; num_emojis_sent: number; num_emojis_sent_percentile?: number | null };
  games: {
    total_games_played: number; total_games_played_percentile?: number | null;
    total_days_played: number; total_days_played_percentile?: number | null;
    games: { game: Game; num_sessions: number }[];
  };
  sidekick?: { user: Person; num_messages_sent: number; num_voice_minutes: number } | null;
  users: { user: Person }[];
  power: { power_level: number; power_level_percentile?: number | null };
}

export interface GlobalStats {
  voice: { peak_hour_utc: number | null };
  messages: { num_words_sent: number };
  guilds: { guilds_by_members: { guild: Guild }[] };
  emojis: { num_emojis_sent: number; num_reactions_added: number; emojis: { emoji: Emoji }[] };
  games: {
    games_by_players: { game: Game }[];
    new_games_by_players: { game: Game }[];
    indie_games_by_players: { game: Game }[];
    games_by_stream_watch_minutes: { game: Game }[];
    num_users_played_every_day: number;
  };
}

export interface Recap {
  stats: Stats | null;
  global_stats: GlobalStats;
  character: Character | null;
}

export type Topic = "voice" | "messages" | "servers" | "emoji" | "games" | "game_time";
export type StatsScreen = Topic | `${Exclude<Topic, "game_time">}_intro` | "top_server" | "squad_transition" | "squad" | "sidekick" | "sidekick_leave";
