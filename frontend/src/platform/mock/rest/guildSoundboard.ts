import type { SoundboardSound } from "@/discord/types";
import { dispatch, on } from "../emitter";
import { E } from "../fixtures/emoji";
import { G, GUILDS } from "../fixtures/guilds";
import { ME, U } from "../fixtures/users";
import { expressionPermissions } from "../permissions";
import type { MockState } from "../state";
import { sf } from "../util";
import { fail, isRecord, noContent, notFound, ok, type Req, type Route } from "./core";

type Soundboard = Map<string, { sound: SoundboardSound; audio?: string }>;
let sessions = new WeakMap<MockState, Soundboard>();
let sequence = 0;

on("discord:connection", (event) => {
  if (isRecord(event) && event.state === "logged-out") sessions = new WeakMap();
});

export function mockSoundboard(state: MockState): Soundboard {
  const existing = sessions.get(state);
  if (existing) return existing;
  const board: Soundboard = new Map();
  for (const [sound_id, name, emoji_name] of [
    ["1", "Quack", E.wave], ["2", "Airhorn", E.tada], ["3", "Cricket", E.bug], ["4", "Drumroll", E.fire],
    ["5", "Meow", E.cat], ["6", "Applause", E.sparkles],
  ]) {
    board.set(sound_id, { sound: { sound_id, name, emoji_name, guild_id: "0", volume: 0.6 } });
  }
  if (GUILDS.includes(G.lounge)) {
    const sound: SoundboardSound = {
      sound_id: sf(Date.UTC(2022, 1, 3), 1), guild_id: G.lounge.id, name: "Chime", volume: 1,
      emoji_id: null, emoji_name: E.headphones, available: true, user_id: U.nova.id, user: U.nova,
    };
    board.set(sound.sound_id, { sound });
  }
  if (new URLSearchParams(globalThis.location?.search).has("soundmoji")) {
    const sound = { sound_id: "1234567890123456702", guild_id: "1234567890123456789", name: "Clink", volume: 0.6, emoji_name: E.sparkles };
    board.set(sound.sound_id, { sound });
  }
  sessions.set(state, board);
  return board;
}

export function clearGuildSounds(state: MockState, guildId: string) {
  const board = sessions.get(state);
  if (!board) return;
  for (const [id, { sound }] of board) if (sound.guild_id === guildId) board.delete(id);
}

const denied = () => fail(403, 50013, "Missing Permissions");
const invalid = () => fail(400, 50035, "Invalid soundboard sound");

function handle({ method, params: [guildId, soundId], body }: Req, state: MockState) {
  const guild = GUILDS.find((g) => g.id === guildId);
  if (!guild) return notFound("Guild");
  const { create, manage } = expressionPermissions(guild);
  if (!create && !manage) return denied();
  const board = mockSoundboard(state);
  const entry = board.get(soundId);
  const current = entry?.sound;
  if (soundId && current?.guild_id !== guildId) return notFound("Soundboard Sound");
  if (current && !manage && (current.user_id ?? current.user?.id) !== ME.id) return denied();
  if (method === "DELETE") {
    board.delete(soundId);
    dispatch("GUILD_SOUNDBOARD_SOUND_DELETE", { guild_id: guildId, sound_id: soundId });
    return noContent();
  }
  const { name = current?.name, volume = current?.volume } = body;
  const emoji = current && body.emoji_id === undefined && body.emoji_name === undefined ? current : body;
  const { emoji_id = null, emoji_name = null } = emoji;
  if (typeof name !== "string" || name.trim().length < 2 || name.length > 32 ||
      typeof volume !== "number" || !Number.isFinite(volume) || volume < 0 || volume > 1 ||
      (emoji_id !== null && (typeof emoji_id !== "string" || !/^\d+$/.test(emoji_id))) ||
      (emoji_name !== null && (typeof emoji_name !== "string" || !emoji_name))) return invalid();
  const fields = { name, volume, emoji_id, emoji_name };
  if (entry) {
    if (body.sound !== undefined) return invalid();
    entry.sound = { ...entry.sound, ...fields };
    dispatch("GUILD_SOUNDBOARD_SOUND_UPDATE", entry.sound);
    return ok(entry.sound);
  }
  if (!create) return denied();
  const { sound: audio } = body;
  if (typeof audio !== "string" || !/^data:audio\/ogg;base64,[A-Za-z0-9+/]+={0,2}$/.test(audio)) return invalid();
  const { id, username, discriminator, global_name, avatar } = ME;
  const sound: SoundboardSound = {
    ...fields, sound_id: sf(Date.now(), ++sequence), guild_id: guildId, available: true,
    user_id: id, user: { id, username, discriminator, global_name, avatar },
  };
  board.set(sound.sound_id, { sound, audio });
  dispatch("GUILD_SOUNDBOARD_SOUND_CREATE", sound);
  return ok(sound, 201);
}

const nitroSounds = new URLSearchParams(globalThis.location?.search).has("nitroSounds");

export const guildSoundboardRoutes: Route[] = [
  { method: "GET", pattern: /^\/soundboard-sounds\/catalog$/, handler: (_, state) => {
    const defaults = Array.from(mockSoundboard(state).values(), ({ sound }) => sound).filter((s) => s.guild_id === "0");
    const premium = nitroSounds ? defaults.slice(0, 6).map((sound, index) =>
      ({ ...sound, sound_id: `15745404824180491${index + 20}`, name: ["Bonk", "Knock", "Oof", "Womp womp", "Fanfare", "Record scratch"][index] })) : [];
    return ok({ default_sounds: defaults, premium_sounds: premium });
  } },
  { method: "GET", pattern: /^\/soundboard-sounds\/(\d+)\/guild\/(\d+)$/, handler: ({ params: [soundId, guildId] }, state) => {
    const sound = mockSoundboard(state).get(soundId)?.sound;
    if (guildId !== "1234567890123456789" || sound?.guild_id !== guildId) return notFound("Soundboard Sound");
    return ok({ id: guildId, name: "Chime Club", icon: null, features: ["DISCOVERABLE"], approximate_member_count: 600, approximate_presence_count: 44 });
  } },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/soundboard-sounds$/, handler: handle },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/soundboard-sounds\/(\d+)$/, handler: handle },
  { method: "DELETE", pattern: /^\/guilds\/(\d+)\/soundboard-sounds\/(\d+)$/, handler: handle },
];
