import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Button, Heading, Text, TextBadge, TextButton } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { SoundboardSound } from "@/discord/types";
import { ChevronSmallLeftIcon, ChevronSmallRightIcon, NitroWheelIcon, VoiceNormalIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { markNitroSoundsSeen } from "@/stores/nitroSounds";
import { NitroButton } from "@/views/nitroSubscription/NitroOffer";
import { usePickerSettings } from "./pickerSettings";
import { SoundIcon, SoundTile } from "./SoundTile";
import type { useSoundmojiPlayback } from "./soundmoji";
import "./nitroSounds.css";

const SLIDE_LIMIT = 700;
const PAUSE = 3000;
type Direction = 1 | -1;
type Playback = ReturnType<typeof useSoundmojiPlayback>;

function CardContent({ sound }: { sound: SoundboardSound }) {
  return <span className="soundCardContent">
    <SoundIcon sound={{ ...sound, emoji_name: sound.emoji_id || sound.emoji_name ? sound.emoji_name : "\u{1F50A}" }} size={20} />
    <Text tag="span" variant="body-md/medium" color="text-default" lineClamp={1}>{sound.name}</Text>
  </span>;
}

function useSlides(count: number, paused: boolean) {
  const reduced = useReducedMotion();
  const [current, setCurrent] = useState(0);
  const [moving, setMoving] = useState<Direction>();
  const wrap = (index: number) => (index + count) % count;
  const settle = useCallback(() => {
    if (!moving) return;
    setCurrent((index) => (index + moving + count) % count);
    setMoving(undefined);
  }, [moving, count]);
  const go = useCallback((step: Direction) => {
    if (count < 2 || moving) return;
    if (reduced) setCurrent((index) => (index + step + count) % count);
    else setMoving(step);
  }, [count, moving, reduced]);
  useEffect(() => {
    if (!moving) return;
    const timer = setTimeout(settle, SLIDE_LIMIT);
    return () => clearTimeout(timer);
  }, [moving, settle]);
  useEffect(() => {
    if (reduced || paused || moving || count < 2) return;
    const timer = setTimeout(() => go(1), PAUSE);
    return () => clearTimeout(timer);
  }, [reduced, paused, moving, count, go, current]);
  const target = wrap(current + (moving ?? 0));
  return { front: moving === -1 ? target : current % count, target, moving, go, settle, reduced };
}

function Carousel({ sounds, playback }: { sounds: SoundboardSound[]; playback: Playback }) {
  const [hovered, hover] = useState(false);
  const [focused, focus] = useState(false);
  const { front, target, moving, go, settle, reduced } = useSlides(sounds.length, hovered || focused);
  const at = (offset: number) => sounds[(front + offset) % sounds.length];
  const shown = sounds[target];
  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    event.stopPropagation();
    go((event.key === "ArrowLeft") === (document.dir === "rtl") ? 1 : -1);
  }
  return <div className="soundCarousel" role="group" aria-roledescription={t("fUfSsZ")} aria-label={t("ZDndBD")} data-moving={moving} onKeyDown={onKeyDown}
    onMouseEnter={() => hover(true)} onMouseLeave={() => hover(false)} onFocus={() => focus(true)} onBlur={() => focus(false)}>
    <Button className="soundCarouselArrow" variant="icon-only" size="small" icon={ChevronSmallLeftIcon} aria-label={t("vgfxaA")} disabled={sounds.length < 2} onClick={() => go(-1)} />
    <button type="button" className="soundFan" dir="ltr" aria-label={t("/8fYO5", { emojiName: shown.emoji_name ?? "", soundName: shown.name })}
      onClick={() => { settle(); playback.play(shown); }}>
      {sounds.length > 2 && <span className="soundCard soundCardBack" aria-hidden><CardContent sound={at(2)} /></span>}
      {sounds.length > 1 && <span className="soundCard soundCardMiddle" aria-hidden><CardContent sound={at(1)} /></span>}
      <span className="soundCard soundCardFront" aria-hidden onAnimationEnd={(event) => { if (event.target === event.currentTarget) settle(); }}><CardContent sound={at(0)} /></span>
      <span className="soundCardPreview" aria-hidden><VoiceNormalIcon size="sm" color="currentColor" /></span>
    </button>
    <Button className="soundCarouselArrow" variant="icon-only" size="small" icon={ChevronSmallRightIcon} aria-label={t("XiOHRX")} disabled={sounds.length < 2} onClick={() => go(1)} />
    <div className="hiddenVisually" aria-live={focused || reduced ? "polite" : "off"} aria-atomic>
      {t("gi5HMy", { soundName: at(0).name, position: front + 1, total: sounds.length })}
    </div>
  </div>;
}

interface BannerProps {
  sounds: SoundboardSound[];
  playback: Playback;
  premium: boolean;
  close(): void;
  view(): void;
  buy(): void;
}

export function NitroSoundsBanner({ sounds, playback, premium, close, view, buy }: BannerProps) {
  const title = useId();
  const banner = useRef<HTMLElement>(null);
  function leave(next?: () => void) {
    if (banner.current?.contains(document.activeElement)) banner.current.closest(".soundmojiPicker")?.querySelector("input")?.focus({ preventScroll: true });
    close();
    next?.();
  }
  return <div className="nitroSoundsNotice"><section ref={banner} className="nitroSoundsBanner" aria-labelledby={title}>
    <div className="nitroSoundsLayout">
      <div className="nitroSoundsCopy">
        <div>
          <div className="nitroSoundsTitle">
            <NitroWheelIcon size="xs" color="var(--icon-default)" />
            <Heading id={title} variant="heading-xs/semibold" color="text-default">{t("zzXrvT")}</Heading>
            <TextBadge>{t("oW0eUd")}</TextBadge>
          </div>
          <Text variant="body-sm/medium" color="text-default">{t("codVim", { count: 10 })}</Text>
        </div>
        {premium ? <Button size="small" variant="secondary" onClick={() => leave(view)}>{t("2ChYpV")}</Button> :
          <NitroButton size="small" short onClick={() => leave(buy)}>{t("hIVbiP")}</NitroButton>}
      </div>
      <Carousel sounds={sounds} playback={playback} />
    </div>
    <Button className="nitroSoundsClose" variant="icon-only" size="small" icon={XSmallIcon} aria-label={t("WAI6xu")} onClick={() => leave()} />
    <hr className="nitroSoundsLine" />
  </section></div>;
}

export function NitroSoundsSeen() {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!marker.current) return;
    let timer: number | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      clearTimeout(timer);
      if (entry.isIntersecting) timer = window.setTimeout(markNitroSoundsSeen, 500);
    });
    observer.observe(marker.current);
    return () => { observer.disconnect(); clearTimeout(timer); };
  }, []);
  return <span ref={marker} className="nitroSoundsSeen" aria-hidden />;
}

interface TakeoverProps {
  sounds: SoundboardSound[];
  playback: Playback;
  premium: boolean;
  disabled?: boolean;
  view(): void;
  choose(sound: SoundboardSound): void;
}

export function NitroSoundsTakeover({ sounds, playback, premium, disabled, view, choose }: TakeoverProps) {
  const title = useId();
  const favorites = usePickerSettings().favoriteSoundboardSounds?.soundIds;
  return <section className="nitroSoundsTakeover" aria-labelledby={title}>
    <header>
      <div className="nitroSoundsTitle">
        <NitroWheelIcon size="xs" color="var(--icon-default)" />
        <Text id={title} variant="body-sm/medium" color="text-default">{t("sScunQ", { count: sounds.length })}</Text>
        <TextBadge>{t("oW0eUd")}</TextBadge>
      </div>
      <div className="nitroSoundsView">
        <TextButton textVariant="body-sm/medium" onClick={view}>{t("HO/oXl")}</TextButton>
        <ChevronSmallRightIcon size="xs" color="var(--text-brand)" />
      </div>
    </header>
    <ul className="suggestedGrid">
      {sounds.slice(0, 3).map((sound) => <SoundTile key={sound.sound_id} sound={sound} mode="voice" disabled={disabled} lock={premium ? undefined : "section"}
        favorite={!!favorites?.includes(sound.sound_id)} playing={playback.playing === sound.sound_id} choose={choose} play={playback.play} stop={playback.stop} />)}
    </ul>
  </section>;
}
