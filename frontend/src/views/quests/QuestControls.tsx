import { useEffect, useState, type ComponentType, type RefObject } from "react";
import { Slider, Tooltip } from "@/components/common";
import { t, type MessageKey } from "@/i18n";
import {
  ClosedCaptionsIcon, ClosedCaptionsOutlineIcon, FullscreenEnterIcon, PaperIcon, PauseIcon, PlayIcon, RetryIcon, SkipBackwardIcon, SkipForwardIcon,
  VoiceNormalIcon, VoiceXIcon, type IconProps,
} from "@/icons";
import { mediaTime } from "@/views/chat/accessories/mediaTime";

const SKIP_SECONDS = 10;

interface Props {
  video: RefObject<HTMLVideoElement | null>;
  frame: RefObject<HTMLElement | null>;
  limit(): number;
  captions: boolean;
  transcript?: { open: boolean; toggle(): void };
}

function Control({ label, icon: Icon, onClick, disabled, active }: {
  label: MessageKey; icon: ComponentType<IconProps>; onClick(): void; disabled?: boolean; active?: boolean;
}) {
  return <Tooltip text={t(label)}><button type="button" className="wc-focus-ring" aria-label={t(label)} aria-pressed={active} aria-disabled={disabled}
    onClick={() => { if (!disabled) onClick(); }}><Icon size="sm" color="currentColor" /></button></Tooltip>;
}

function read(video: HTMLVideoElement | null) {
  return { playing: !!video && !video.paused && !video.ended, ended: !!video?.ended, time: video?.currentTime ?? 0,
    duration: video && Number.isFinite(video.duration) ? video.duration : 0, volume: video?.muted ? 0 : video?.volume ?? 1 };
}

function usePlayer(video: Props["video"]) {
  const [state, setState] = useState(() => read(null));
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const update = () => setState(read(element));
    const events = new AbortController();
    for (const name of ["play", "pause", "ended", "timeupdate", "seeked", "durationchange", "volumechange"]) element.addEventListener(name, update, { signal: events.signal });
    update();
    return () => events.abort();
  }, [video]);
  return state;
}

export function QuestControls({ video, frame, limit, captions, transcript }: Props) {
  const { playing, ended, time, duration, volume } = usePlayer(video);
  const [shown, showCaptions] = useState(false);
  const ahead = limit() > time + 1;
  function seek(position: number) {
    if (video.current) video.current.currentTime = Math.max(0, Math.min(position, limit()));
  }
  function toggle() {
    const element = video.current;
    if (!element) return;
    if (element.paused || element.ended) void element.play().catch(() => undefined);
    else element.pause();
  }
  function setVolume(next: number) {
    if (!video.current) return;
    video.current.muted = next === 0;
    if (next) video.current.volume = next;
  }
  function toggleCaptions() {
    const track = video.current?.textTracks[0];
    if (!track) return;
    track.mode = shown ? "hidden" : "showing";
    showCaptions(!shown);
  }
  function fullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void frame.current?.requestFullscreen().catch(() => undefined);
  }
  return <div className="quest-video-controls">
    <Slider mini value={time} max={duration || 1} step={0.1} disabled={!duration} aria-label={t("1c1np/")}
      aria-valuetext={t("bnnNER", { elapsed: mediaTime(time), duration: mediaTime(duration) })} onChange={seek} />
    <div>
      <Control label={ended ? "hsvh0i" : playing ? "ZcgDJX" : "RscU7I"} icon={ended ? RetryIcon : playing ? PauseIcon : PlayIcon} onClick={toggle} />
      <Control label="dRVF+Z" icon={SkipBackwardIcon} onClick={() => seek(time - SKIP_SECONDS)} />
      <Control label={ahead ? "yV2FLL" : "YWbiPw"} icon={SkipForwardIcon} disabled={!ahead} onClick={() => seek(time + SKIP_SECONDS)} />
      <Control label={volume ? "w4m945" : "YqAjXy"} icon={volume ? VoiceNormalIcon : VoiceXIcon} onClick={() => setVolume(volume ? 0 : video.current?.volume || 1)} />
      <Slider mini value={volume} max={1} step={0.1} aria-label={t("XiLvuG")} aria-valuetext={t("5L6uDs", { percent: Math.round(volume * 100) })} onChange={setVolume} />
      <span className="quest-video-time body-xs/medium">{mediaTime(time)} / {mediaTime(duration)}</span>
      {transcript && <Control label="6EjGUv" icon={PaperIcon} active={transcript.open} onClick={transcript.toggle} />}
      {captions && <Control label="0DbPcL" icon={shown ? ClosedCaptionsIcon : ClosedCaptionsOutlineIcon} active={shown} onClick={toggleCaptions} />}
      <Control label="z9Cnzv" icon={FullscreenEnterIcon} onClick={fullscreen} />
    </div>
  </div>;
}
