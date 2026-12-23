import { snowflake } from "@/utils/snowflake";
import { validCharacter } from "./traits";
import type { Character, Stats } from "./types";

interface Highlights {
  top_guild?: { guild_id: string; guild_name: string; guild_icon?: string | null } | null;
  top_emoji?: { emoji_id?: string | null; emoji_name: string } | null;
  top_game?: { application_id: string; application_name: string; application_image_id?: string | null } | null;
}

interface Totals extends Highlights {
  total_voice_minutes: number;
  num_messages_sent: number;
  num_emojis_sent: number;
  power_level: number;
  power_level_percentile: number;
}

export interface CardStats extends Totals {
  total_days_played: number;
  top_guild_num_days_interacted: number;
}

export function cardStats(data: Stats): CardStats {
  const server = data.guilds.guilds[0];
  const emoji = data.emojis.emojis[0];
  const game = data.games.games[0]?.game;
  return {
    total_voice_minutes: data.voice.total_voice_minutes,
    num_messages_sent: data.messages.num_messages_sent,
    num_emojis_sent: data.emojis.num_emojis_sent,
    total_days_played: data.games.total_days_played,
    top_emoji: emoji && { emoji_id: emoji.id, emoji_name: emoji.name },
    top_guild: server && { guild_id: server.guild.id, guild_name: server.guild.name, guild_icon: server.guild.icon ?? undefined },
    top_guild_num_days_interacted: server?.num_days_interacted ?? 0,
    top_game: game && { application_id: game.id, application_name: game.name, application_image_id: game.icon_hash ?? undefined },
    power_level: data.power.power_level,
    power_level_percentile: data.power.power_level_percentile ?? 0,
  };
}

const basePalettes = [0, 1, 5, 2, 2, 4, 3, 1, 6, 3, 5, 3, 4, 1, 6, 2];
const themes = [
  { primary: "#34E2F1", secondary: "#94CCD1", tertiary: "#A5E3E9", shadow: "#0C9BA7", start: "#12606D" },
  { primary: "#7D53DE", secondary: "#BCB1D5", tertiary: "#CFC3EB", shadow: "#411D96", start: "#2F156B" },
  { primary: "#FF4CD2", secondary: "#D5A9D6", tertiary: "#E9BBE9", shadow: "#B20086", start: "#80005F" },
  { primary: "#35ED7E", secondary: "#B2C5B1", tertiary: "#B5DCB3", shadow: "#0FA44A", start: "#0A7535" },
  { primary: "#EF3054", secondary: "#E5A1AE", tertiary: "#F6AFBC", shadow: "#A60D2A", start: "#76091E" },
  { primary: "#FFE047", secondary: "#E6CBA8", tertiary: "#FFE0B8", shadow: "#B29400", start: "#806A00" },
];

export function cardPalette(character: Character | null): number {
  return character ? basePalettes[character.base] ?? 0 : 0;
}

export function cardTheme(palette: number) {
  return themes[palette - 1] ?? themes[0];
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const name = (value: unknown) => typeof value === "string" && value.length <= 256 && value.trim() !== "" &&
  !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value);
const hash = (value: unknown) => value == null || typeof value === "string" && /^(a_)?[a-f0-9]{32}$/.test(value);
const amount = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
const count = (value: unknown): value is number => amount(value) && Number.isInteger(value);

function validHighlights(value: Record<string, unknown>): value is Record<string, unknown> & Highlights {
  const { top_guild: guild, top_emoji: emoji, top_game: game } = value;
  return (guild == null || record(guild) && snowflake(guild.guild_id) && name(guild.guild_name) && hash(guild.guild_icon)) &&
    (emoji == null || record(emoji) && name(emoji.emoji_name) && (emoji.emoji_id == null || typeof emoji.emoji_id === "string")) &&
    (game == null || record(game) && snowflake(game.application_id) && name(game.application_name) && hash(game.application_image_id));
}

function validTotals(value: Record<string, unknown>): value is Record<string, unknown> & Totals {
  return amount(value.total_voice_minutes) && count(value.num_messages_sent) && count(value.num_emojis_sent) &&
    amount(value.power_level) && amount(value.power_level_percentile) && value.power_level_percentile <= 100 && validHighlights(value);
}

function validStats(value: unknown): value is CardStats {
  return record(value) && count(value.total_days_played) && count(value.top_guild_num_days_interacted) && validTotals(value);
}

export type LegacyCard = Totals & { version: 0; card_id: number };
type CardData = LegacyCard | { version: 1; character: Character | null; stats: CardStats | null; palette: number };

export function parseCheckpointCard(value: unknown, cardsEnabled: boolean): CardData | null {
  if (!record(value)) return null;
  if (value.version === 0) {
    if (!count(value.card_id) || value.card_id > 9) return null;
    const { total_voice_minutes = 0, num_messages_sent = 0, num_emojis_sent = 0, top_emoji, top_game, top_guild } = value;
    const card = {
      version: 0 as const, card_id: value.card_id, total_voice_minutes, num_messages_sent, num_emojis_sent,
      power_level: value.power_level ?? 0, power_level_percentile: value.power_level_percentile ?? 0, top_emoji, top_game, top_guild,
    };
    return validTotals(card) ? card : null;
  }
  if (value.version !== 1 || !cardsEnabled) return null;
  const { character, stats, card_color_palette: palette } = value;
  if (character == null && stats == null || character != null && !validCharacter(character) || stats != null && !validStats(stats)) return null;
  return { version: 1, character: character ?? null, stats: stats ?? null, palette: count(palette) ? palette : 0 };
}
