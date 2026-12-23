import { useCallback, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Layer, Spinner, useEscapeLayer } from "@/components/common";
import type { SoundboardSound } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { getLocalVoiceState, getVoiceSessionId, useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { getUserExperimentBucket, useExperimentStore } from "@/stores/experiments";
import { useUserStore } from "@/stores/user";
import { murmurhash3 } from "@/utils/murmurhash";
import { usePickerSettings } from "@/views/expression/pickerSettings";
import { SoundIcon } from "@/views/expression/SoundmojiPicker";
import { useCallControl } from "./callShortcuts";
import { useCallSounds } from "./callSounds";
import { streamConnection, type LiveCall } from "./liveVoice";
import { wheelHit, wheelSize, wheelSlots, wheelSounds } from "./wheelSounds";
import "./soundboardWheel.css";

const experiment = murmurhash3("2026-05-global-soundboard-wheel-popout");
const enabled = () => getUserExperimentBucket(experiment) === 1;
const pageSize = wheelSlots.length;
type Point = { x: number; y: number };
interface Target { call: LiveCall; guildId: string }
interface Hold extends Point {
  active(): boolean;
  release?: () => void;
}

export function SoundboardWheel(props: Target) {
  return useExperimentStore(enabled) ? <WheelShortcut {...props} /> : null;
}

function WheelShortcut({ call, guildId }: Target) {
  const auth = useUserStore((s) => s.authSession);
  const session = useVoiceSessionId();
  const pointer = useRef<Point | null>(null);
  const pending = useRef<AbortController | null>(null);
  const [held, setHeld] = useState<Hold>();
  const cancel = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
    setHeld(undefined);
  }, []);
  const id = call.channelId;

  useLayoutEffect(() => {
    const ctrl = new AbortController();
    const { signal } = ctrl;
    function track(event: PointerEvent) {
      if (event.isTrusted && event.pointerType === "mouse") pointer.current = { x: event.clientX, y: event.clientY };
    }
    function reset() { pointer.current = null; cancel(); }
    window.addEventListener("pointermove", track, { capture: true, signal });
    window.addEventListener("pointerdown", track, { capture: true, signal });
    window.addEventListener("blur", reset, { signal });
    document.addEventListener("visibilitychange", reset, { signal });
    document.documentElement.addEventListener("pointerleave", reset, { signal });
    return () => { ctrl.abort(); reset(); };
  }, [auth, session, cancel]);

  useCallControl("soundboardHold", () => {
    const signal = streamConnection(id)?.signal;
    if (!signal || pending.current || !auth || !session) return false;
    const active = () => !signal.aborted && streamConnection(id)?.signal === signal && enabled() &&
      getVoiceSessionId() === session && getLocalVoiceState(guildId)?.channel_id === id && useUserStore.getState().authSession === auth &&
      document.hasFocus() && !document.hidden && !document.querySelector('[role="dialog"]:not(.soundWheelLayer), [role="alertdialog"], [role="menu"]');
    if (!active()) return false;
    const hold: Hold = { active, x: pointer.current?.x ?? innerWidth / 2, y: pointer.current?.y ?? innerHeight / 2 };
    const ctrl = new AbortController();
    pending.current = ctrl;
    function release(event: KeyboardEvent) {
      const commit = event.isTrusted && !event.defaultPrevented && !event.isComposing &&
        (event.code === "Backquote" || event.key === "`" || event.key === "Control");
      if (commit && active()) hold.release?.();
      cancel();
    }
    window.addEventListener("keyup", release, { capture: true, signal: ctrl.signal });
    signal.addEventListener("abort", cancel, { signal: ctrl.signal });
    setHeld(hold);
  });
  return held && <Wheel call={call} hold={held} close={cancel} />;
}

function useWheelCancellation(close: () => void) {
  useEscapeLayer(close);
  useLayoutEffect(() => {
    const cancel = (event: KeyboardEvent) => { if (!event.repeat && event.key !== "Escape") close(); };
    window.addEventListener("keydown", cancel, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", cancel, true);
      window.removeEventListener("resize", close);
    };
  }, [close]);
}

function useWheelPaging(change: (step: number) => void) {
  const layer = useRef<HTMLDivElement>(null);
  const move = useEffectEvent(change);
  useLayoutEffect(() => {
    const root = layer.current;
    if (!root) return;
    function scroll(event: WheelEvent) {
      if (!event.isTrusted) return;
      event.preventDefault();
      if (event.deltaY) move(Math.sign(event.deltaY));
    }
    root.addEventListener("wheel", scroll, { passive: false });
    return () => root.removeEventListener("wheel", scroll);
  }, []);
  return layer;
}

function movePuck(cursor: HTMLDivElement | null, x: number, y: number, slot: number) {
  if (!cursor) return;
  const scale = slot === -1 ? 0 : Math.min(.5, (wheelSize / 2 - 28.8) / (2 * Math.hypot(x, y)));
  cursor.style.transform = `translate(${x * scale}px, ${y * scale}px)`;
}

function Wheel({ call, hold, close }: { call: LiveCall; hold: Hold; close(): void }) {
  const { groups, loading, error, send } = useCallSounds(call, "wheel");
  const { favoriteSoundboardSounds } = usePickerSettings();
  const sounds = useMemo(() => wheelSounds(groups, new Set(favoriteSoundboardSounds?.soundIds)), [groups, favoriteSoundboardSounds]);
  const [page, setPage] = useState(0);
  const [selection, select] = useState<{ slot: number; sound: SoundboardSound }>();
  const start = page * pageSize;
  const chosen = selection && sounds[start + selection.slot] === selection.sound ? selection : undefined;
  const cursor = useRef<HTMLDivElement>(null);
  const sent = useRef(false);
  const moved = useRef(false);
  useWheelCancellation(close);
  const layer = useWheelPaging((step) => {
    const next = page + step;
    if (next < 0 || next * pageSize >= sounds.length) return;
    hold.release = undefined;
    setPage(next);
    const sound = chosen && sounds[next * pageSize + chosen.slot];
    select(chosen && sound && { slot: chosen.slot, sound });
  });

  function play(sound: SoundboardSound) {
    if (sent.current || !hold.active()) return;
    sent.current = true;
    close();
    void send(sound).catch((e: unknown) => {
      if (hold.active()) showToast(e instanceof Error ? e.message : t("/a5qY0"), { kind: "error" });
    });
  }
  useLayoutEffect(() => {
    hold.release = chosen && (() => play(chosen.sound));
    return () => { hold.release = undefined; };
  });
  useLayoutEffect(() => {
    if (!sounds.length && !loading) {
      if (error) showToast(error, { kind: "error" });
      close();
    } else if (start && start >= sounds.length) close();
  }, [close, error, loading, sounds.length, start]);

  const left = Math.max(0, Math.min(hold.x - wheelSize / 2, innerWidth - wheelSize));
  const top = Math.max(0, Math.min(hold.y - wheelSize / 2, innerHeight - wheelSize));
  function point(x: number, y: number) {
    const slot = wheelHit(x, y);
    movePuck(cursor.current, x, y, slot);
    const sound = slot < 0 ? undefined : sounds[start + slot];
    if (sound !== chosen?.sound || !chosen && selection) {
      hold.release = undefined;
      select(sound && { slot, sound });
    }
  }
  return <Layer><div ref={layer} role="dialog" className="layer soundWheelLayer" aria-label={t("IiA///")} aria-keyshortcuts="Control+`"
    onPointerMove={(event) => {
      if (!event.isTrusted || event.pointerType !== "mouse") return;
      if (!moved.current && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) < 4) return;
      moved.current = true;
      point(event.clientX - left - wheelSize / 2, event.clientY - top - wheelSize / 2);
    }}
    onPointerDown={(event) => { if (event.button !== 0) close(); }}
    onContextMenu={(event) => { event.preventDefault(); close(); }}
    onClick={(event) => {
      if (event.isTrusted && chosen && event.target !== event.currentTarget) play(chosen.sound);
      close();
    }}>
    <div className="soundWheel" style={{ top, left, height: wheelSize, width: wheelSize }}>
      <div className="soundWheelPuck" data-active={!!chosen} ref={cursor} />
      <button type="button" className="soundWheelCancel" aria-label={t("WAI6xu")} onClick={(event) => { event.stopPropagation(); close(); }}>
        {loading && !sounds.length ? <Spinner type="pulsingEllipsis" aria-label={t("pfChQr")} /> : <XSmallIcon size="md" />}
      </button>
      {sounds.length > pageSize && <span className="soundWheelHint">{t("Xy+S02")}</span>}
      {sounds.slice(start, start + pageSize).map((sound, slot) => <button type="button" key={sound.sound_id} className="soundWheelTile"
        aria-label={t("tuMUJ2", { emojiName: sound.emoji_name ?? "", soundName: sound.name })} title={sound.name}
        style={wheelSlots[slot]} data-selected={chosen?.sound === sound} onClick={(event) => {
          event.stopPropagation();
          if (event.isTrusted) play(sound);
        }}>
        <SoundIcon sound={sound} /><span className="body-xs/medium">{sound.name}</span>
      </button>)}
      <span className="hiddenVisually" role="status">{chosen?.sound.name}</span>
    </div>
  </div></Layer>;
}
