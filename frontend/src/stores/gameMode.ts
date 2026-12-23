import { useEffect } from "react";
import { create } from "zustand";
import { AppService } from "@/platform/native";
import { readJSON, writeJSON } from "./core";
import { useExperimentBucket } from "./experiments";
import { useCurrentUser } from "./user";
import { pauseMotionForGame } from "./userSettings";

const key = "GameModeStore";
interface Saved { enabled?: boolean; hasDetectedGame?: boolean }
interface GameMode extends Saved { running: boolean }
export const useGameMode = create<GameMode>(() => ({ ...readJSON<Saved>(key, {}), running: false }));

const experiment = "2026-08-game-mode";
const POLL = 5_000, SETTLE = 2_000;

function save(change: Saved) {
  useGameMode.setState(change);
  const { enabled, hasDetectedGame } = useGameMode.getState();
  writeJSON(key, { enabled, hasDetectedGame });
}
export const setGameMode = (enabled: boolean) => save({ enabled });

export function useGameModeSetting(): boolean {
  const enabled = useExperimentBucket(experiment) === 1;
  return useGameMode((state) => state.hasDetectedGame === true) && enabled;
}

function setRunning(running: boolean) {
  if (running && !useGameMode.getState().hasDetectedGame) save({ hasDetectedGame: true });
  if (running !== useGameMode.getState().running) useGameMode.setState({ running });
}

export function watchAttention(): () => void {
  const root = document.documentElement;
  let focused = document.hasFocus(), hovered = root.matches(":hover");
  const timers: { focus?: ReturnType<typeof setTimeout>; hover?: ReturnType<typeof setTimeout> } = {};
  const update = () => pauseMotionForGame(!focused && !hovered);
  const focusChanged = () => {
    clearTimeout(timers.focus);
    timers.focus = setTimeout(() => { focused = document.hasFocus(); update(); }, SETTLE);
  };
  const enter = () => { clearTimeout(timers.hover); hovered = true; update(); };
  const leave = () => { clearTimeout(timers.hover); timers.hover = setTimeout(() => { hovered = false; update(); }, SETTLE); };
  window.addEventListener("focus", focusChanged);
  window.addEventListener("blur", focusChanged);
  root.addEventListener("mouseenter", enter);
  root.addEventListener("mouseleave", leave);
  update();
  return () => {
    clearTimeout(timers.focus); clearTimeout(timers.hover);
    window.removeEventListener("focus", focusChanged);
    window.removeEventListener("blur", focusChanged);
    root.removeEventListener("mouseenter", enter);
    root.removeEventListener("mouseleave", leave);
    pauseMotionForGame(false);
  };
}

export function watchGames(account: string): () => void {
  let active = true;
  const check = () => { AppService.registeredGames(account).then(({ current }) => { if (active) setRunning(current !== ""); }, () => undefined); };
  check();
  const timer = setInterval(check, POLL);
  return () => { active = false; clearInterval(timer); setRunning(false); };
}

export function useGameModeWatcher(): void {
  const available = useExperimentBucket(experiment) === 1;
  const account = useCurrentUser()?.id;
  const active = useGameMode((state) => state.running && state.enabled !== false);
  useEffect(() => { if (available && account) return watchGames(account); }, [available, account]);
  useEffect(() => { if (active) return watchAttention(); }, [active]);
}
