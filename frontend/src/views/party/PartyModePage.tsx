import { useEffect, useRef, useState } from "react";
import { Checkbox, ConfirmModal, Heading } from "@/components/common";
import { shakeApp } from "@/components/common/shake";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { TrophyIcon, type IconProps } from "@/icons";
import { t, type MessageKey } from "@/i18n";
import { playSound } from "@/stores/notifications";
import { partyActive, updatePartySettings, usePartyMode, type ConfettiLocation, type PartySettings, type ShakeLocation } from "@/stores/partyMode";
import { assetURL } from "@/utils";
import { openModal } from "@/views/menus/shared";
import { useSettingsNavigation } from "@/views/settings/navigation";
import { closeSettings } from "@/views/settings/store";
import { ButtonSetting, Category, FieldSet, NavigatorSetting, Panel, SliderSetting, ToggleSetting } from "@/views/settings/ui";
import { ACHIEVEMENTS } from "./achievements";
import { fireConfetti } from "./confetti";
import { useLottie } from "./lottie";
import { AchievementRow, partyVolume } from "./PartyHost";
import { drawPrize } from "./triggers";
import "./party.css";

const art = () => import("./enable.json");
const range = (from: number, to: number, step = 1) => Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step);
const SCORES = range(0, 10), SHAKES = range(0, 2, 0.25), COUNTS = range(1, 10), SIZES = range(1, 25);
const shakes: [ShakeLocation, MessageKey, MessageKey][] = [["chatInput", "vUcvPP", "y00OrF"], ["voiceUser", "TcRO54", "YJCxVY"], ["mention", "oW4shO", "mqfw/H"]];
const bursts: [ConfettiLocation, MessageKey, MessageKey][] = [["chatInput", "elTtyz", "HtKfMi"], ["reaction", "Ik4VIa", "y4rqK0"], ["memberUser", "ZXBlAn", "m9RD+c"], ["callTile", "V66giQ", "fiHV7u"]];

type Preview = "confetti" | "shake";
type Update = (patch: Partial<PartySettings>, preview?: Preview) => void;

export function PartyIcon({ className }: IconProps) {
  return <img alt="" className={className ?? "partyIcon"} src={assetURL("9ef67270f224a06d.svg")} />;
}

function EnableAnimation({ onEnd }: { onEnd(): void }) {
  return <div ref={useLottie(art, undefined, () => undefined, onEnd)} className="partyEnable" aria-hidden />;
}

function Locations<K extends string>({ title, options, value, disabled, onChange }: { title: string; options: [K, MessageKey, MessageKey][]; value: Record<K, boolean>; disabled: boolean; onChange(value: Record<K, boolean>): void }) {
  return <FieldSet title={title}>{options.map(([key, label, description]) =>
    <Checkbox key={key} checked={value[key]} disabled={disabled} description={t(description)} onChange={(on) => onChange({ ...value, [key]: on })}>{t(label)}</Checkbox>)}</FieldSet>;
}

function usePartyUpdate(celebrate: () => void): Update {
  const pointer = useRef({ x: 0, y: 0 });
  useEffect(() => {
    const move = (event: MouseEvent) => { pointer.current = { x: event.clientX, y: event.clientY }; };
    window.addEventListener("mousemove", move);
    return () => window.removeEventListener("mousemove", move);
  }, []);
  return (patch, preview) => {
    const before = partyActive(usePartyMode.getState());
    updatePartySettings(patch);
    const state = usePartyMode.getState();
    if (!before && partyActive(state)) {
      celebrate();
      playSound("poggermode_enabled", partyVolume());
      shakeApp(2000, state.shakeIntensity);
    }
    if (!partyActive(state)) return;
    if (preview === "confetti" && state.confettiEnabled) fireConfetti(pointer.current.x, pointer.current.y);
    if (preview === "shake" && state.screenshakeEnabled) shakeApp(1000, state.shakeIntensity);
  };
}

function Achievements() {
  const unlocked = usePartyMode((s) => s.unlocked);
  const done = ACHIEVEMENTS.filter(({ id }) => unlocked[id] != null).sort((a, b) => (unlocked[b.id] ?? 0) - (unlocked[a.id] ?? 0));
  const locked = ACHIEVEMENTS.filter(({ id }) => unlocked[id] == null).sort((a, b) => a.rarity - b.rarity);
  return <Panel><Category id="achievements" title={t("6jI0hd")} subtitle={t("GuUItX")}>
    {done.length > 0 && <div className="partyAchievements">{done.map((achievement) => <AchievementRow key={achievement.id} achievement={achievement} date={unlocked[achievement.id]} />)}</div>}
    {locked.length > 0 && <div className="partyAchievements">
      <Heading variant="heading-md/semibold">{t("GFyMg1")}</Heading>
      {locked.map((achievement) => <AchievementRow key={achievement.id} achievement={achievement} />)}
    </div>}
  </Category></Panel>;
}

function Combos({ settings: s, update }: { settings: PartySettings; update: Update }) {
  const off = !s.enabled || !s.combosEnabled;
  return <Category id="party-combos" title={t("Xz0ole")}>
    <ToggleSetting title={t("o3iV7B")} subtitle={t("31Z8Ee")} value={s.combosEnabled} disabled={!s.enabled} onChange={(combosEnabled) => update({ combosEnabled })} />
    <ToggleSetting title={t("Ax+IoW")} subtitle={t("9rgQEr")} value={s.comboSoundsEnabled} disabled={!s.enabled} onChange={(comboSoundsEnabled) => update({ comboSoundsEnabled })} />
    <SliderSetting title={t("L0oQuh")} subtitle={t("/OOFpL")} value={s.combosRequiredCount} markers={SCORES} disabled={off} format={String} onChange={(combosRequiredCount) => update({ combosRequiredCount })} />
  </Category>;
}

function Screenshake({ settings: s, update, reduced }: { settings: PartySettings; update: Update; reduced: boolean }) {
  const off = !s.enabled || !s.screenshakeEnabled || reduced;
  return <Category id="party-shake" title={t("wVS5Sd")}>
    <ToggleSetting title={t("N004zO")} subtitle={t(reduced ? "GckHGw" : "Qq5W3v")} value={s.screenshakeEnabled && !reduced} disabled={!s.enabled || reduced} onChange={(screenshakeEnabled) => update({ screenshakeEnabled }, "shake")} />
    <SliderSetting title={t("UxnnC4")} subtitle={t("CEOEOb")} value={s.shakeIntensity} markers={SHAKES} disabled={off} format={(value) => value === 2 ? t("4rbMWc") : `${100 * value}%`} onChange={(shakeIntensity) => update({ shakeIntensity }, "shake")} />
    <Locations title={t("bWVN1D")} options={shakes} value={s.shakeLocations} disabled={off} onChange={(shakeLocations) => update({ shakeLocations }, "shake")} />
  </Category>;
}

function Confetti({ settings: s, update }: { settings: PartySettings; update: Update }) {
  const off = !s.enabled || !s.confettiEnabled;
  return <Category id="party-confetti" title={t("mqxwJO")}>
    <ToggleSetting title={t("s0KCgF")} subtitle={t("O1Vflg")} value={s.confettiEnabled} disabled={!s.enabled} onChange={(confettiEnabled) => update({ confettiEnabled }, "confetti")} />
    <SliderSetting title={t("vd0D81")} subtitle={t("a18Sug")} value={s.confettiCount} markers={COUNTS} disabled={off} format={String} onChange={(confettiCount) => update({ confettiCount }, "confetti")} />
    <SliderSetting title={t("sPO3ij")} subtitle={t("xoldVn")} value={s.confettiSize} markers={SIZES} disabled={off} format={String} onChange={(confettiSize) => update({ confettiSize }, "confetti")} />
    <Locations title={t("bWVN1D")} options={bursts} value={s.confettiLocations} disabled={off} onChange={(confettiLocations) => update({ confettiLocations }, "confetti")} />
  </Category>;
}

function Main() {
  const settings = usePartyMode();
  const reduced = useReducedMotion();
  const { navigate } = useSettingsNavigation();
  const [celebrating, setCelebrating] = useState(false);
  const update = usePartyUpdate(() => setCelebrating(!reduced));
  useEffect(drawPrize, []);
  const enable = (on: boolean) => {
    if (!on || settings.warningSeen && !reduced) return update({ enabled: on });
    openModal((close) => <ConfirmModal title={t(reduced ? "FxT+p0" : "TAZ4F9")} subtitle={t(reduced ? "gmixrx" : "jN3t3K")} confirmText={t("JFfins")} onClose={close}
      onConfirm={() => update(reduced ? { enabled: true, combosEnabled: true, screenshakeEnabled: false, confettiEnabled: false } : { enabled: true, warningSeen: true })} />);
  };
  const hide = () => { update({ enabled: false, settingsVisible: false }); closeSettings(); };
  return <><Panel>
    <Category id="party-mode">
      <ToggleSetting title={t("vuiXm9")} subtitle={t("KuYbWN")} value={settings.enabled} onChange={enable} />
      <NavigatorSetting title={t("6jI0hd")} subtitle={t("GuUItX")} icon={TrophyIcon} onClick={() => navigate("party-mode", null, "party-achievements")} />
    </Category>
    <Combos settings={settings} update={update} />
    <Screenshake settings={settings} update={update} reduced={reduced} />
    <Confetti settings={settings} update={update} />
    <Category id="party-hide"><ButtonSetting title={t("EuXv2q")} subtitle={t("1SLnki")} label={t("qz65yY")} onClick={hide} /></Category>
  </Panel>{celebrating && <EnableAnimation onEnd={() => setCelebrating(false)} />}</>;
}

export function PartyModePage() {
  return useSettingsNavigation().subpage === "party-achievements" ? <Achievements /> : <Main />;
}
