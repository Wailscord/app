import { expect, test } from "vitest";
import { cardPalette, cardStats, cardTheme, parseCheckpointCard } from "./card";
import { initialCharacter } from "./traits";
import type { Stats } from "./types";

const person = { id: "9", username: "Private sidekick" };
const recap: Stats = {
  voice: { total_voice_minutes: 59.6, total_voice_minutes_percentile: 85 },
  messages: { num_messages_sent: 1245, num_messages_sent_percentile: 81 },
  guilds: { guilds: [
    { guild: { id: "1", name: "Top", icon: "a_0123456789abcdef0123456789abcdef" }, num_days_interacted: 21, num_messages_sent: 65, num_voice_minutes: 8 },
    { guild: { id: "2", name: "Private" }, num_days_interacted: 7, num_messages_sent: 82, num_voice_minutes: 10 },
  ] },
  emojis: { emojis: [{ name: "wave", id: "12345678901234567" }, { name: "private" }], num_emojis_sent: 9 },
  games: { games: [{ game: { id: "4", name: "Game", icon_hash: "11111111111111111111111111111111", banner_hash: "22222222222222222222222222222222" }, num_sessions: 30 }],
    total_days_played: 13, total_games_played: 10 },
  sidekick: { user: person, num_messages_sent: 13, num_voice_minutes: 9 }, users: [{ user: person }],
  power: { power_level: 201, power_level_percentile: 88.4 },
};

test("card stats keep the ranked first entries without the private recap, other servers or session counts", () => {
  expect(cardStats(recap)).toEqual({
    total_voice_minutes: 59.6, num_messages_sent: 1245, num_emojis_sent: 9, total_days_played: 13,
    top_guild: { guild_id: "1", guild_name: "Top", guild_icon: "a_0123456789abcdef0123456789abcdef" }, top_guild_num_days_interacted: 21,
    top_emoji: { emoji_name: "wave", emoji_id: "12345678901234567" },
    top_game: { application_id: "4", application_name: "Game", application_image_id: "11111111111111111111111111111111" },
    power_level: 201, power_level_percentile: 88.4,
  });
});

test("only 2026 cards depend on the cards experiment, including character-only shares", () => {
  const legacy = { version: 0, card_id: 0, num_messages_sent: 12 };
  expect(parseCheckpointCard(legacy, false)).toMatchObject(legacy);
  const character = initialCharacter();
  expect(parseCheckpointCard({ version: 1, character }, false)).toBeNull();
  expect(parseCheckpointCard({ version: 1, character }, true)).toMatchObject({ character, stats: null });
  expect(parseCheckpointCard({ version: 1, character, stats: cardStats(recap) }, true)?.version).toBe(1);
});

test("stats-only shares retain the original base color without disclosing the character", () => {
  const palette = cardPalette({ ...initialCharacter(), base: 4 });
  const stats = cardStats({ ...recap, guilds: { guilds: [] } });
  const data = parseCheckpointCard({ version: 1, stats, card_color_palette: palette }, true);
  expect(data).toMatchObject({ character: null, stats: { top_guild_num_days_interacted: 0 } });
  expect(data?.version === 1 && cardTheme(data.palette).primary).toBe("#7D53DE");
  expect(stats.top_guild).toBeUndefined();
});

test("unknown versions, unusable characters and malformed ranked assets never produce a launchable card", () => {
  const stats = cardStats(recap);
  for (const payload of [
    null, { version: 0, card_id: 10 }, { version: 1 }, { version: 2, stats }, { version: "1", stats },
    { version: 1, stats, character: { ...initialCharacter(), hat: 9999 } },
    { version: 1, stats: { ...stats, total_voice_minutes: Number.NaN } },
    { version: 1, stats: { ...stats, top_game: { ...stats.top_game, application_image_id: "../private" } } },
    { version: 1, stats: { ...stats, top_guild: { ...stats.top_guild, guild_id: "../1" } } },
    { version: 0, card_id: 3, top_emoji: { emoji_name: {} } },
  ]) expect(parseCheckpointCard(payload, true)).toBeNull();
});
