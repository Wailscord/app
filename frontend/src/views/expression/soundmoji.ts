import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SoundboardSound } from "@/discord/types";
import { t } from "@/i18n";
import { surrogateToName } from "@/markdown/emoji";
import { getChannel } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { on } from "@/stores/dispatcher";
import { getUserExperimentBucket, useExperimentBucket } from "@/stores/experiments";
import { getEmojis } from "@/stores/guild";
import { useRelationshipStore } from "@/stores/relationship";
import { canBrowseGuildSounds, getGuildSounds } from "@/stores/soundboard";
import { canPostExpression } from "@/stores/stickerAccess";
import { fuzzy } from "@/utils/fuzzy";
import { murmurhash3 } from "@/utils/murmurhash";
import { snowflake } from "@/utils/snowflake";
import { useAudio } from "@/views/audio/media";
import { externalSounds, getDefaultSound, useSoundLibrary, type SoundGroup } from "@/views/audio/soundLibrary";
import { playSoundboard } from "@/views/audio/soundPreview";
import { unicodeByFirstName } from "./emojiData";

export { canUseSoundsEverywhere } from "@/views/audio/soundLibrary";

const sending = "2026-03-soundmoji-sending";
const sendingId = murmurhash3(sending);

export function useSoundmojiRendering() {
  return useExperimentBucket("2026-03-soundmoji-rendering") === 1;
}

export function useSoundmojiSending() {
  return useExperimentBucket(sending) === 1;
}

export function soundmojiText(sound: SoundboardSound) {
  return `<sound:${sound.guild_id}:${sound.sound_id}>`;
}

export function useSoundmojiTarget(channelId?: string) {
  const enabled = useSoundmojiSending();
  const select = () => enabled && !!channelId && canPostExpression(getChannel(channelId));
  useRelationshipStore(select);
  return useAccess(select);
}

export function getSoundmoji(guildId: string, soundId: string) {
  if (guildId === "0") return getDefaultSound(soundId);
  if (!canBrowseGuildSounds(guildId)) return;
  return getGuildSounds(guildId)?.find((sound) => sound.sound_id === soundId);
}

function valid(sound: SoundboardSound) {
  return sound.available !== false && snowflake(sound.sound_id) && (sound.guild_id === "0" || snowflake(sound.guild_id)) &&
    typeof sound.name === "string" && !!sound.name && (!sound.emoji_id || snowflake(sound.emoji_id)) &&
    Number.isFinite(sound.volume) && sound.volume >= 0 && sound.volume <= 1;
}

export function canInsertSoundmoji(channelId: string, sound: SoundboardSound) {
  if (getUserExperimentBucket(sendingId) !== 1 || !canPostExpression(getChannel(channelId)) || !valid(sound)) return false;
  const { guild_id, sound_id } = sound;
  return (guild_id === "0" || getChannel(channelId)?.guild_id === guild_id || externalSounds(channelId)) &&
    getSoundmoji(guild_id, sound_id) === sound;
}

export function useSoundmojiLibrary(channelId: string | undefined, picker = false) {
  const active = useSoundmojiTarget(channelId);
  const { groups, loading, error, retry } = useSoundLibrary(active ? channelId : undefined, picker ? "picker" : "draft");
  const visible = useMemo(() => groups.map((group) => ({ ...group, sounds: group.sounds.filter(valid) })), [groups]);
  return { groups: visible, loading, error, retry };
}

function emojiAliases(sound: SoundboardSound) {
  if (sound.emoji_id) {
    const name = getEmojis(sound.guild_id).find((emoji) => emoji.id === sound.emoji_id)?.name;
    return name ? [name.toLocaleLowerCase()] : [];
  }
  const name = sound.emoji_name && surrogateToName(sound.emoji_name);
  const emoji = name && unicodeByFirstName(name);
  return emoji && emoji.type === "unicode" ? emoji.names : [];
}

export function searchSoundmoji(query: string, groups: readonly SoundGroup[], locked?: ReadonlySet<string>) {
  const q = query.toLocaleLowerCase();
  const matches: { sound: SoundboardSound; score: number }[] = [];
  for (const group of groups) for (const sound of group.sounds) {
    const name = sound.name.toLocaleLowerCase();
    const aliases = emojiAliases(sound);
    let score = 0;
    if (name === q) score += 8;
    if (aliases.includes(q)) score += 7;
    if (name.startsWith(q)) score += 6;
    if (aliases.some((s) => s.startsWith(q))) score += 5;
    if (name.endsWith(q)) score += 4;
    if (aliases.some((s) => s.endsWith(q))) score += 3;
    if (fuzzy(q, name)) score += 2;
    if (aliases.some((s) => fuzzy(q, s))) score++;
    if (score) matches.push({ sound, score: score + (locked?.has(group.id) ? 0 : 100) });
  }
  return matches.sort((a, b) => b.score - a.score).map((match) => match.sound);
}

let playingSound: AbortController | undefined;
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => playingSound?.abort());

export function useSoundmojiPlayback() {
  const owned = useRef<AbortController>(undefined);
  const [playing, setPlaying] = useState<string>();
  const [error, setError] = useState("");
  const stop = useCallback(() => owned.current?.abort(), []);
  useEffect(() => stop, [stop]);
  const play = useCallback((sound: SoundboardSound) => {
    if (!snowflake(sound.sound_id) || !Number.isFinite(sound.volume) || sound.volume < 0 || sound.volume > 1) return;
    playingSound?.abort();
    setError("");
    const controller = new AbortController();
    playingSound = owned.current = controller;
    setPlaying(sound.sound_id);
    controller.signal.addEventListener("abort", () => {
      playingSound = owned.current = undefined;
      setPlaying(undefined);
    }, { once: true });
    void playSoundboard({ id: sound.sound_id, volume: sound.volume, soundmoji: true }, controller, () => !useAudio.getState().deafened)
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        controller.abort();
        setError(reason instanceof Error ? reason.message : t("6w+Dyr"));
      });
  }, []);
  return { playing, play, stop, error };
}
