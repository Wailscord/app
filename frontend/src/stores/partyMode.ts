import { create } from "zustand";
import { shakeApp } from "@/components/common/shake";
import type { Message } from "@/discord/types";
import { readJSON, writeJSON } from "./core";
import { on } from "./dispatcher";
import { comboAchievements, comboScore, interpolate, MENTION_LEVELS, type AchievementId, type Combo } from "./partyRules";
import { getCurrentUserId } from "./user";

export type ShakeLocation = "chatInput" | "voiceUser" | "mention";
export type ConfettiLocation = "chatInput" | "reaction" | "memberUser" | "callTile";

export interface PartySettings {
  settingsVisible: boolean;
  enabled: boolean;
  combosEnabled: boolean;
  combosRequiredCount: number;
  comboSoundsEnabled: boolean;
  screenshakeEnabled: boolean;
  shakeLocations: Record<ShakeLocation, boolean>;
  shakeIntensity: number;
  confettiEnabled: boolean;
  confettiLocations: Record<ConfettiLocation, boolean>;
  confettiSize: number;
  confettiCount: number;
  warningSeen: boolean;
}

interface PartyState extends PartySettings {
  unlocked: Partial<Record<AchievementId, number>>;
  combos: Record<string, Combo>;
  sent: { channelId: string; score: number; id: number } | null;
}

const SETTINGS = "PoggermodeSettingsStore";
const ACHIEVEMENTS = "PoggermodeAchievementStore";
const defaults: PartySettings = {
  settingsVisible: false, enabled: false, combosEnabled: true, combosRequiredCount: 5, comboSoundsEnabled: true,
  screenshakeEnabled: true, shakeLocations: { chatInput: true, voiceUser: false, mention: false }, shakeIntensity: 1,
  confettiEnabled: true, confettiLocations: { chatInput: true, reaction: true, memberUser: true, callTile: true },
  confettiSize: 16, confettiCount: 5, warningSeen: false,
};

export const usePartyMode = create<PartyState>(() => ({
  ...defaults, ...readJSON<Partial<PartySettings>>(SETTINGS, {}),
  unlocked: readJSON<PartyState["unlocked"]>(ACHIEVEMENTS, {}), combos: {}, sent: null,
}));

export const partyActive = (s: PartySettings) => s.settingsVisible && s.enabled;
export const shakeActive = (s: PartySettings, location: ShakeLocation) => partyActive(s) && s.screenshakeEnabled && s.shakeLocations[location];
export const confettiActive = (s: PartySettings, location: ConfettiLocation) => partyActive(s) && s.confettiEnabled && s.confettiLocations[location];
export const isComboing = (s: PartyState, combo: Combo | undefined) => !!combo && combo.value >= s.combosRequiredCount && (combo.value > 0 || combo.multiplier > 1);

const pending: AchievementId[] = [];
const announced = new Set<(id: AchievementId) => void>();
let announcing: ReturnType<typeof setTimeout> | undefined;

export function onAchievement(show: (id: AchievementId) => void) {
  announced.add(show);
  return () => { announced.delete(show); };
}

function announceNext() {
  const id = pending.shift();
  announcing = undefined;
  if (id == null) return;
  for (const show of announced) show(id);
  announcing = setTimeout(announceNext, 1000);
}

export function unlockAchievement(id: AchievementId) {
  const { unlocked } = usePartyMode.getState();
  if (unlocked[id] != null) return;
  const next = { ...unlocked, [id]: Date.now() };
  usePartyMode.setState({ unlocked: next });
  writeJSON(ACHIEVEMENTS, next);
  pending.push(id);
  announcing ??= setTimeout(announceNext, 2000);
}

export function updatePartySettings(patch: Partial<PartySettings>) {
  const before = usePartyMode.getState();
  usePartyMode.setState(patch);
  const after = usePartyMode.getState();
  writeJSON(SETTINGS, Object.fromEntries(Object.keys(defaults).map((key) => [key, after[key as keyof PartySettings]])));
  if (partyActive(after) && !partyActive(before)) {
    unlockAchievement(0);
  } else if (before.enabled && !after.enabled) {
    unlockAchievement(1);
  }
  if (!partyActive(after)) return resetCombos();
  if (after.confettiCount !== before.confettiCount || after.confettiSize !== before.confettiSize || after.confettiEnabled !== before.confettiEnabled || after.confettiLocations !== before.confettiLocations) unlockAchievement(14);
  if (after.shakeIntensity > before.shakeIntensity) unlockAchievement(15);
}

const decays = new Map<string, ReturnType<typeof setInterval>>();

function setCombo(channelId: string, combo: Combo) {
  usePartyMode.setState((s) => ({ combos: { ...s.combos, [channelId]: combo } }));
}

function resetCombos() {
  for (const timer of decays.values()) clearInterval(timer);
  decays.clear();
  usePartyMode.setState({ combos: {}, sent: null });
}

function decay(channelId: string) {
  const combo = usePartyMode.getState().combos[channelId];
  if (combo && combo.value > 0) return setCombo(channelId, { ...combo, value: combo.value - 1 });
  clearInterval(decays.get(channelId));
  decays.delete(channelId);
  setCombo(channelId, { value: 0, multiplier: 1 });
}

function restartDecay(channelId: string) {
  clearInterval(decays.get(channelId));
  decays.set(channelId, setInterval(decay, 1000, channelId));
}

export function growCombo(channelId: string) {
  const state = usePartyMode.getState();
  if (!partyActive(state)) return;
  const combo = state.combos[channelId] ?? { value: 0, multiplier: 1 };
  setCombo(channelId, { ...combo, value: combo.value + 1 });
  restartDecay(channelId);
}

let sentId = 0;

function bankCombo(channelId: string) {
  const state = usePartyMode.getState();
  if (!partyActive(state)) return;
  const combo = state.combos[channelId] ?? { value: 0, multiplier: 1 };
  if (state.combosEnabled && comboScore(combo) > 0) {
    const sent = { channelId, score: comboScore(combo), id: ++sentId };
    usePartyMode.setState({ sent });
    setTimeout(() => usePartyMode.setState((s) => (s.sent?.id === sent.id ? { sent: null } : s)), 2000);
  }
  for (const id of comboAchievements(combo)) unlockAchievement(id);
  setCombo(channelId, { value: 0, multiplier: combo.value > 0 ? Math.min(7, combo.multiplier + 1) : 1 });
  restartDecay(channelId);
}

on<Message>("MESSAGE_CREATE_OPTIMISTIC", (message) => {
  if (message.author?.id === getCurrentUserId() && !message.interaction) bankCombo(message.channel_id);
});

on<Message>("MESSAGE_CREATE", (message) => {
  const state = usePartyMode.getState();
  const me = getCurrentUserId();
  if (!partyActive(state) || !me || !message.mentions?.length) return;
  const own = message.author?.id === me;
  const mentioned = message.mentions.some((user) => user.id === me);
  if (own) unlockAchievement(2);
  else if (mentioned) unlockAchievement(3);
  if (!own || !mentioned || !shakeActive(state, "mention")) return;
  const combo = state.combos[message.channel_id];
  shakeApp(1000, combo ? interpolate(comboScore(combo), MENTION_LEVELS) : 4 * Math.random());
});

on(["LOGOUT", "AUTH_SESSION_CHANGE"], resetCombos);
