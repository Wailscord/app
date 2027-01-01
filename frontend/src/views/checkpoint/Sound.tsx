import { useLayoutEffect, useRef, useState } from "react";
import { Slider, useEscapeLayer } from "@/components/common";
import { VoiceLowIcon, VoiceNormalIcon, VoiceXIcon } from "@/icons";
import { t } from "@/i18n";
import { isMock, proxied } from "@/platform/native";
import { readJSON, writeJSON } from "@/stores/core";
import { useStreamerMode } from "@/views/settings/streamerMode";

const music = "https://cdn.discordapp.com/assets/content/d271231f4934992caed169c11586a1da060d37b5fd8804b56666b547f03836bd.mp3";
const effects = {
  back: "914f6f5e36c680d00944ba2e6278b45f8b1da722692e101b5986cf7be56c4979",
  next: "d1dfc8280cfbd578f18728598db893d807d9ece6b511389848b7308c399f07a0",
  save: "1514d999969512ff06ade75018213676ebaf3698af26c0b1b7d3243ec480f920",
  exit: "b1606a891842fe5460194fb2b7eccef78e635523e7109b9adefad72395f32eae",
  complete: "7ff087600e0a6a745646ef51b33c7e4b77ae940e4d6335769c630c356cb8c378",
  introduction: "05e7df987cb6150a2d6cbfe4aca2cdacfb4188166f8ff9bbde7421afcd85b382",
  stats: "04536b9e5b26d0b6e85116ce546b7d5ba97da31e7de7a1e02da262bcd5249bb0",
  edit: "aada5b40828140b41a56df82e81783cd43fd60e30ac1eb3c9f93a087b95dcf03",
};

export function useCheckpointSound(account: string) {
  const key = `Checkpoint2026Sound:${account}`;
  const [settings, setSettings] = useState(() => {
    const value = readJSON<{ volume: number; isMuted: boolean } | null>(key, null);
    const volume = value?.volume;
    return { volume: typeof volume === "number" && volume >= 0 && volume <= 1 ? volume : 1, isMuted: value?.isMuted === true };
  });
  const [expanded, setExpanded] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const bg = useRef<HTMLAudioElement>(null);
  const fx = useRef<HTMLAudioElement>(null);
  const mute = useStreamerMode(s => s.enabled && s.disableSounds);
  const effective = settings.isMuted || mute ? 0 : settings.volume;
  const Icon = !effective ? VoiceXIcon : effective > 0.5 ? VoiceNormalIcon : VoiceLowIcon;
  useEscapeLayer(() => { ref.current?.focus(); setExpanded(false); }, expanded);
  useLayoutEffect(() => {
    if (bg.current) bg.current.volume = effective;
    if (fx.current) fx.current.volume = effective;
  }, [effective]);
  function update(volume: number, isMuted: boolean) {
    const value = { volume, isMuted };
    setSettings(value);
    writeJSON(key, value);
    if (!isMuted && volume > 0 && !mute && bg.current?.paused) void bg.current.play().catch(() => undefined);
  }
  function play(effect: keyof typeof effects) {
    if (!effective || !fx.current) return;
    const url = proxied(`https://cdn.discordapp.com/assets/content/${effects[effect]}.mp3`);
    if (!url) return;
    fx.current.src = url;
    void fx.current.play().catch(() => undefined);
  }
  const control = <div className="cp-volume" onMouseEnter={() => setExpanded(true)} onMouseLeave={event => {
    if (!event.currentTarget.contains(document.activeElement)) setExpanded(false);
  }} onFocus={() => setExpanded(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false); }}>
    <button type="button" className="cp-button cp-top" disabled={mute} ref={ref} aria-label={t(!effective ? "GN0uv6" : "pjF33X")}
      onClick={() => update(settings.volume || 1, effective > 0)}><Icon size="xs" /></button>
    {expanded && <div className="cp-volume-slider"><Slider aria-label={t("xPHVBs")} min={0} max={100} disabled={mute} value={Math.round(effective * 100)}
      onChange={value => update(value / 100, false)} /></div>}
    {!isMock && <><audio ref={bg} src={proxied(music)} autoPlay muted={!effective} loop /><audio ref={fx} /></>}
  </div>;
  return { control, play };
}
