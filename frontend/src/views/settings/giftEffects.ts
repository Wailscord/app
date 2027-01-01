import { useEffect, useRef } from "react";
import { nameToSurrogate, surrogateToName } from "@/markdown/emoji";
import { emojiImageURL } from "@/markdown/emojiImage";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { snowflake } from "@/utils/snowflake";
import { useAudio } from "@/views/audio/media";
import { loadCatalog } from "@/views/audio/soundLibrary";
import { playSoundboard, soundboardVolume } from "@/views/audio/soundPreview";
import { fireConfetti, preloadConfetti } from "@/views/party/confetti";

export interface GiftEffects { emojiName?: string; soundId?: string }

async function playGiftSound(session: PrivatePanelSession, id: string, controller: AbortController) {
  function audible() {
    session.assertCurrent();
    const audio = useAudio.getState();
    return !controller.signal.aborted && !audio.deafened && audio.outputVolume > 0 && soundboardVolume() > 0;
  }
  if (!audible()) return;
  const { default_sounds } = await loadCatalog();
  const sound = default_sounds.find((item) => item.sound_id === id && item.available !== false);
  if (sound && sound.volume > 0 && audible()) await playSoundboard({ id, volume: sound.volume }, controller, audible);
}

export function useGiftSound(session: PrivatePanelSession, soundId: string | undefined, playing: boolean) {
  const audio = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!playing || !snowflake(soundId)) return;
    const controller = new AbortController();
    audio.current = controller;
    void playGiftSound(session, soundId, controller).catch(() => controller.abort());
    return () => controller.abort();
  }, [session, soundId, playing]);
  return () => audio.current?.abort();
}

function emojiImage(name?: string) {
  const emoji = name && (surrogateToName(name) ? name : nameToSurrogate(name));
  return emoji ? emojiImageURL(emoji) : undefined;
}

export function usePreloadedEmoji(name?: string) {
  useEffect(() => {
    const image = emojiImage(name);
    if (image) preloadConfetti(image);
  }, [name]);
}

function bursts(times: number, fire: () => void) {
  const timers = Array.from({ length: times }, (_, i) => setTimeout(fire, 60 * i));
  return () => timers.forEach(clearTimeout);
}

export function giftConfetti(dialog: Element | null | undefined, emojiName?: string) {
  const box = dialog?.getBoundingClientRect();
  if (!box) return;
  const image = emojiImage(emojiName);
  return bursts(5, () => fireConfetti(box.left, box.top - 25, { count: 50, image, sizes: [28, 28], drag: 1, spread: [100, 350], velocity: { x: [-120, 120], y: [-200, -80] } }));
}

export function emojiConfetti(dialog: Element | null | undefined, emojiName: string) {
  const box = dialog?.getBoundingClientRect();
  if (!box) return;
  const image = emojiImage(emojiName);
  return bursts(4, () => fireConfetti(box.left, box.top + 75, { count: 50, image, sizes: [28, 28], spread: [100, 350], velocity: { x: [-40, 40], y: [-70, -40] } }));
}
