import { defineStore, touch, type Versioned } from "./core";
import { on } from "./dispatcher";
import { coverMotionSettings, motionOverride, setGameActive, uncoverMotionSetting, type MotionSetting } from "./motionOverrides";
import type { ReadyPayload } from "./normalize";

export type ProtoJSON = Record<string, unknown>;

interface UserSettingsState extends Versioned {
  settings: ProtoJSON;
  frecency: ProtoJSON;
  draft: ProtoJSON | null;
}

export const useUserSettingsStore = defineStore<UserSettingsState>(() => ({ v: 0, settings: {}, frecency: {}, draft: null }));

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v != null && !Array.isArray(v);
}

export function settingsDataVersion(settings: ProtoJSON): number {
  const versions = settings.versions;
  return isRecord(versions) && typeof versions.dataVersion === "number" ? versions.dataVersion : 0;
}

function unwrap(v: unknown): unknown {
  return isRecord(v) && Object.keys(v).length === 1 && "value" in v ? v.value : v;
}

export function mergeSections(base: ProtoJSON, patch: ProtoJSON): ProtoJSON {
  const next: ProtoJSON = { ...base };
  for (const [k, v] of Object.entries(patch)) next[k] = isRecord(v) && isRecord(base[k]) ? { ...base[k], ...v } : v;
  return next;
}

let savedOnly = false;
let preview: { settings: ProtoJSON; draft: ProtoJSON; merged: ProtoJSON } | undefined;

export function readSaved<T>(read: () => T): T {
  const previous = savedOnly;
  savedOnly = true;
  try { return read(); }
  finally { savedOnly = previous; }
}

function visibleSettings(): ProtoJSON {
  const { settings, draft } = useUserSettingsStore.getState();
  if (!draft || savedOnly) return settings;
  if (preview?.settings !== settings || preview.draft !== draft) preview = { settings, draft, merged: mergeSections(settings, draft) };
  return preview.merged;
}

export function setting(...path: string[]): unknown {
  let cur: unknown = visibleSettings();
  for (const k of path) {
    if (!isRecord(cur)) return undefined;
    cur = cur[k];
  }
  return unwrap(cur);
}

function bool(def: boolean, ...path: string[]): boolean {
  const v = setting(...path);
  return typeof v === "boolean" ? v : def;
}

function str(def: string, ...path: string[]): string {
  const v = setting(...path);
  return typeof v === "string" && v !== "" ? v : def;
}

export type Theme = "dark" | "darker" | "midnight" | "light";

export const getTheme = (): Theme => {
  switch (setting("appearance", "theme")) {
    case "LIGHT": case 2: return "light";
    case "DARKER": case 3: return "darker";
    case "MIDNIGHT": case 4: return "midnight";
    default: return "dark";
  }
};
export const getLocaleSetting = () => str("en-US", "localization", "locale");
export const isDeveloperMode = () => bool(false, "appearance", "developerMode");
export const isCompact = () => bool(false, "textAndImages", "messageDisplayCompact");
export const crossDMSearchEnabled = () => bool(false, "textAndImages", "isCrossDmSearchEnabled");
export const displayCompactAvatars = () => bool(true, "textAndImages", "displayCompactAvatars");
export const viewImageDescriptions = () => bool(false, "textAndImages", "viewImageDescriptions");
export const inlineEmbedMedia = () => bool(true, "textAndImages", "inlineEmbedMedia");
export const inlineAttachmentMedia = () => bool(true, "textAndImages", "inlineAttachmentMedia");
export const renderEmbeds = () => bool(true, "textAndImages", "renderEmbeds");
export const renderReactions = () => bool(true, "textAndImages", "renderReactions");
export const animateEmoji = () => motionOverride("animateEmoji") ?? bool(true, "textAndImages", "animateEmoji");
export const gifAutoPlay = () => motionOverride("gifAutoPlay") ?? bool(true, "textAndImages", "gifAutoPlay");
export const convertEmoticons = () => bool(true, "textAndImages", "convertEmoticons");
export function animateStickers() {
  switch (motionOverride("animateStickers") ?? Number(setting("textAndImages", "animateStickers"))) {
    case 1: return "interaction";
    case 2: return "never";
    default: return "always";
  }
}
export const renderSpoilers = () => str("ON_CLICK", "textAndImages", "renderSpoilers");
export const getStatusSetting = () => expired(setting("status", "statusExpiresAtMs")) ? "online" : str("online", "status", "status");
export const isQuietMode = () => setting("notifications", "quietMode") === true && !expired(setting("notifications", "focusModeExpiresAtMs"));
export function getHourCycle() {
  const cycle = str("AUTO", "appearance", "timestampHourCycle").replace(/^TIMESTAMP_HOUR_CYCLE_/, "");
  return cycle === "H12" || cycle === "H23" ? cycle : "AUTO";
}

export interface CustomStatus {
  text?: string;
  emojiId?: string;
  emojiName?: string;
  expiresAtMs?: string;
  createdAtMs?: string;
  label?: string;
}

export function expired(value: unknown): boolean {
  const expires = Number(value);
  return expires > 0 && expires <= Date.now();
}

export function getCustomStatus(): CustomStatus | null {
  const v = setting("status", "customStatus");
  if (!isRecord(v) || expired(v.expiresAtMs)) return null;
  if (!v.text && !v.emojiName && !(v.emojiId && v.emojiId !== "0")) return null;
  return v as CustomStatus;
}

export function customStatusEmoji(custom: CustomStatus | null) {
  const id = custom?.emojiId && custom.emojiId !== "0" ? custom.emojiId : null;
  return id || custom?.emojiName ? { id, name: custom?.emojiName ?? "" } : null;
}

let statusTimer: number | NodeJS.Timeout | undefined;

function scheduleStatusExpiry() {
  clearTimeout(statusTimer);
  const visibility = Number(setting("status", "statusExpiresAtMs"));
  const custom = Number(setting("status", "customStatus", "expiresAtMs"));
  const focus = setting("notifications", "quietMode") === true ? Number(setting("notifications", "focusModeExpiresAtMs")) : 0;
  const next = Math.min(visibility > 0 ? visibility : Infinity, custom > 0 ? custom : Infinity, focus > 0 ? focus : Infinity);
  if (!Number.isFinite(next)) return;
  const delay = next - Date.now();
  if (delay > 0) {
    statusTimer = setTimeout(scheduleStatusExpiry, Math.min(delay, 2_147_483_647));
    return;
  }
  const status: ProtoJSON = expired(visibility) ? { status: "online", statusExpiresAtMs: "0" } : {};
  if (expired(custom)) status.customStatus = null;
  const patch: ProtoJSON = {};
  if (expired(visibility) || expired(custom)) patch.status = status;
  if (expired(focus)) patch.notifications = { quietMode: false, focusModeExpiresAtMs: "0" };
  mergeSettingsLocal(patch);
}

useUserSettingsStore.subscribe((next, prev) => {
  if (next.settings.status !== prev.settings.status || next.settings.notifications !== prev.settings.notifications) scheduleStatusExpiry();
});

export interface GuildFolder {
  id: string | null;
  name: string | null;
  color: number | null;
  guildIds: string[];
}

export function getGuildFolders(): GuildFolder[] {
  const raw = setting("guildFolders", "folders");
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).map((f) => ({
    id: unwrap(f.id) != null ? String(unwrap(f.id)) : null,
    name: (unwrap(f.name) as string | undefined) ?? null,
    color: unwrap(f.color) != null ? Number(unwrap(f.color)) : null,
    guildIds: Array.isArray(f.guildIds) ? f.guildIds.map(String) : [],
  }));
}

export function getGuildPositions(): string[] {
  const raw = setting("guildFolders", "guildPositions");
  return Array.isArray(raw) ? raw.map(String) : [];
}

export const useUserSetting = <T,>(read: () => T): T => useUserSettingsStore(() => read());

export function overrideMotionSettings(on: boolean): void {
  coverMotionSettings(on);
  touch(useUserSettingsStore);
}

export function clearMotionOverride(name: MotionSetting): void {
  if (uncoverMotionSetting(name)) touch(useUserSettingsStore);
}

export function pauseMotionForGame(on: boolean): void {
  if (setGameActive(on)) touch(useUserSettingsStore);
}

on("LOGOUT", () => overrideMotionSettings(false));

on<ReadyPayload>("READY", (raw) => {
  useUserSettingsStore.setState({
    settings: isRecord(raw.user_settings) ? raw.user_settings : {},
    frecency: isRecord(raw.frecency_settings) ? raw.frecency_settings : {},
  });
  touch(useUserSettingsStore);
});

on<{ settings?: { type: number }; decoded?: ProtoJSON; partial?: boolean }>("USER_SETTINGS_PROTO_UPDATE", (d) => {
  if (!isRecord(d.decoded)) return;
  if (d.settings?.type === 1 && d.partial !== true && settingsDataVersion(d.decoded) < settingsDataVersion(useUserSettingsStore.getState().settings)) return;
  if (d.settings?.type === 2) useUserSettingsStore.setState({ frecency: d.decoded });
  else {
    const motion = ["gifAutoPlay", "animateEmoji", "animateStickers"] as const;
    const before = motion.map((name) => setting("textAndImages", name));
    useUserSettingsStore.setState({ settings: d.decoded });
    motion.forEach((name, index) => { if (setting("textAndImages", name) !== before[index]) uncoverMotionSetting(name); });
  }
  touch(useUserSettingsStore);
});

export function mergeSettingsLocal(patch: ProtoJSON, type: 1 | 2 = 1): void {
  const s = useUserSettingsStore.getState();
  const next = mergeSections(type === 1 ? s.settings : s.frecency, patch);
  useUserSettingsStore.setState(type === 1 ? { settings: next } : { frecency: next });
  touch(useUserSettingsStore);
}
