import type { Character, Recap } from "@/views/checkpoint/types";
import { cardPalette, cardStats } from "@/views/checkpoint/card";
import { validCharacter } from "@/views/checkpoint/traits";
import type { Channel } from "@/discord/types";
import type { SendMessageInput } from "../types";
import type { MockState } from "./state";
import { U } from "./fixtures/users";

const mode = () => new URLSearchParams(globalThis.location?.search).get("checkpoint");
const characters = new WeakMap<MockState, Character>();
const saved: Character = { base: 2, face: 3, hat: 8, aura: 1, outfit: 2, wearable: 3, shoes: 1 };
const games = ["Moonvale", "Orbit Ranch", "Pixel Foundry", "Wailscord Rally"].map((name, i) => ({
  game: { name, id: `140000000000008100${i + 1}` }, num_sessions: 124 - i * 31,
}));
const guilds = ["Wailscord Lounge", "Studio", "After Hours"].map((name, i) => ({
  guild: { name, id: `71680319815680000${i}` }, num_days_interacted: 248 - i * 46, num_days_interacted_percentile: 95 - i * 11,
  num_messages_sent: 3612 - i * 318, num_voice_minutes: 4000 - i * 1111,
}));
const emojis = [0x1f680, 0x1f389, 0x1f44b, 0x1f3ae, 0x1f3af].map(code => ({ name: String.fromCodePoint(code) }));
const friend = ({ id, username, global_name }: typeof U.milo) => ({ user: { id, username, global_name } });

export function checkpointFixture(variant: string): Recap {
  const zero = variant === "zero";
  return {
    character: variant === "saved" || variant === "images" || variant === "no-cards" ? saved : null,
    global_stats: {
      voice: { peak_hour_utc: 18 }, messages: { num_words_sent: 243_980_322_113 }, guilds: { guilds_by_members: guilds },
      emojis: { emojis: emojis.map(emoji => ({ emoji })), num_emojis_sent: 67_283_021, num_reactions_added: 23_012_440 },
      games: { games_by_players: games, new_games_by_players: games.slice(1), indie_games_by_players: games.slice(2),
        games_by_stream_watch_minutes: games.slice(3), num_users_played_every_day: 67265 },
    },
    stats: variant === "global" ? null : {
      voice: { total_voice_minutes: zero ? 0 : 3511, total_voice_minutes_percentile: zero ? null : 96.6 },
      messages: { num_messages_sent: zero ? 0 : 18952, num_messages_sent_percentile: zero ? null : 92 },
      guilds: { guilds: zero ? [] : guilds },
      emojis: { emojis: zero ? [] : emojis, num_emojis_sent: zero ? 0 : 810, num_emojis_sent_percentile: zero ? null : 65 },
      games: { total_games_played: zero ? 0 : 22, total_games_played_percentile: zero ? null : 77,
        games: zero ? [] : games, total_days_played: zero ? 0 : 83, total_days_played_percentile: zero ? null : 42 },
      users: zero ? [] : [friend(U.milo), friend(U.ada)],
      sidekick: zero ? null : { ...friend(U.nova), num_messages_sent: 1110, num_voice_minutes: 493 },
      power: { power_level: zero ? 0 : 14675, power_level_percentile: zero ? null : 75 },
    },
  };
}

function read(state: MockState) {
  const variant = mode();
  if (!variant || variant === "error") throw new Error("Checkpoint unavailable");
  const data = checkpointFixture(variant);
  data.character = characters.get(state) ?? data.character;
  return data;
}

export function checkpointCall(state: MockState, method: string, value: unknown) {
  const data = read(state);
  if (method === "ReadCheckpoint") return mode() === "malformed" ? { ...data, stats: {} } : structuredClone(data);
  if (method === "CompleteCheckpoint") {
    if (!validCharacter(value) || mode() === "save-error") throw new Error("Cannot save character");
    characters.set(state, { ...value });
    return;
  }
  if (method !== "SaveCheckpointImage" || mode() !== "images" || typeof value !== "string" || !value.startsWith("iVBORw0KGgo")) {
    throw new Error("Cannot save Checkpoint");
  }
  const link = document.createElement("a");
  link.download = "checkpoint.png";
  link.href = `data:image/png;base64,${value}`;
  link.click();
  return true;
}

export function mockCheckpointCard(state: MockState, type: 0 | 1 | 2) {
  const { character, stats } = read(state);
  if (type !== 2 && !character || type !== 1 && !stats) throw new Error("Incomplete Checkpoint");
  return { type: 20, id: 1, checkpoint_data: { version: 1, card_color_palette: cardPalette(character),
    character: type === 2 ? undefined : character, stats: type !== 1 && stats ? cardStats(stats) : undefined } };
}

export function validCheckpointTarget(channel: Channel, input: SendMessageInput) {
  const target = input.checkpoint_audience;
  const recipients = channel.recipient_ids ?? channel.recipients?.map(user => user.id) ?? [];
  return target && channel.type === target.type && channel.guild_id === target.guildId && recipients.length === (target.recipientIds?.length ?? 0) &&
    recipients.every((id, i) => id === target.recipientIds?.[i]) && (input.checkpoint_card_type != null || channel.type === 1 && input.content.trim() !== "");
}
