import { Window } from "@wailsio/runtime";
import { useEffect, useLayoutEffect } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { applyHooks, onHookChange, useHook } from "@/extensions/hooks";
import { setMinimumToastDuration, showToast } from "@/extensions/registry";
import type { ZoomAction } from "@/keybinds";
import { isMock } from "@/platform/native";
import { isCompact, setting, useUserSetting, type ProtoJSON } from "@/stores";
import { updateUserSettings } from "@/stores/actions";
import { editUserSettings, isEditingSettings, onSettingsReset } from "@/stores/actions/settingsDraft";
import { readJSON, writeJSON } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import type { MotionSetting } from "@/stores/motionOverrides";
import { clearMotionOverride, getTheme, overrideMotionSettings, readSaved, useUserSettingsStore, type Theme } from "@/stores/userSettings";
import { readColors, type ClientTheme, type CustomColors } from "@/utils/clientTheme";
import { themePreset, type ThemePreset } from "@/utils/themePresets";
import { getCurrentUser, useCurrentUser } from "@/stores/user";

export function protoPatch(path: readonly string[], value: unknown): ProtoJSON {
  return path.toReversed().reduce<unknown>((acc, key) => ({ [key]: acc }), value) as ProtoJSON;
}

export function settingError(err: unknown): void {
  if (err instanceof DOMException && err.name === "AbortError") return;
  console.error("[settings] update failed", err);
  showToast(err instanceof Error ? err.message : String(err), { kind: "error" });
}

export function saveSetting(path: readonly string[], value: unknown): void {
  editUserSettings(protoPatch(path, value)).catch(settingError);
}

function restoresDefault(path: readonly string[], value: unknown, fallback: unknown): boolean {
  return isEditingSettings() && path.length === 2 && value === fallback && readSaved(() => setting(...path)) == null;
}

export function useProto<T>(path: readonly string[], fallback: T): [T, (value: T) => void] {
  const raw = useUserSetting(() => setting(...path));
  const value = raw == null || typeof raw !== typeof fallback ? fallback : (raw as T);
  return [value, (v: T) => saveSetting(path, restoresDefault(path, v, fallback) ? undefined : v)];
}

export const FONT_SIZES = [12, 14, 15, 16, 18, 20, 24] as const;
export const GROUP_SPACINGS = [0, 4, 8, 16, 24] as const;
export const ZOOM_SCALES = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200] as const;
export const SATURATION_INCREMENTS = Array.from({ length: 21 }, (_, i) => i / 20);

export type RoleStyle = "username" | "dot" | "hidden";
export type OfficialMessageStyle = "default" | "no_text_color" | "no_gradient" | "hidden";

type DeviceMode = "light" | "dark";
type ModeChoices = Record<DeviceMode, Theme | number> & { enabled: boolean };

export interface LocalPrefs {
  fontSize: number;
  messageGroupSpacing: number | null;
  callHeaderHeight: number | null;
  messageRequestSidebarWidth: number;
  disableVoiceChannelChangeAlert: boolean;
  submitButtonEnabled: boolean;
  appsButtonEnabled: boolean;
  expressionPickerFormat: "flexible" | "condensed" | "hidden";
  expressionPickerWidth: "min" | "max" | number;
  condensePickerWhenNarrow: boolean;
  emojiButtonEnabled: boolean;
  gifButtonEnabled: boolean;
  stickerButtonEnabled: boolean;
  spellcheck: boolean;
  learnedWords: string[];
  zoom: number;
  saturation: number;
  desaturateUserColors: boolean;
  highContrastMode: boolean;
  syncForcedColors: boolean;
  switchIconsEnabled: boolean;
  reducedMotion: boolean;
  syncReducedMotion: boolean;
  roleStyle: RoleStyle;
  displayNameStylesEnabled: boolean;
  hdrDynamicRange: "no-limit" | "standard";
  enableCustomCursor: boolean;
  officialMessageStyle: OfficialMessageStyle | null;
  alwaysShowLinkDecorations: boolean;
  minToastSeconds: number;
  useSystemTheme: boolean;
  syncProfileThemeWithUserTheme: boolean;
  deviceTheme: { theme: Theme | "system"; darkSidebar: boolean; custom?: CustomColors; presetId?: number } | null;
  deviceModes: ModeChoices | null;
  set(patch: Partial<Omit<LocalPrefs, "set">>): void;
}

export const useLocalPrefs = create<LocalPrefs>()(
  persist(
    (set) => ({
      fontSize: 16,
      messageGroupSpacing: null,
      callHeaderHeight: null,
      messageRequestSidebarWidth: 650,
      disableVoiceChannelChangeAlert: false,
      submitButtonEnabled: false,
      appsButtonEnabled: true,
      expressionPickerFormat: "flexible",
      expressionPickerWidth: "min",
      condensePickerWhenNarrow: true,
      emojiButtonEnabled: true,
      gifButtonEnabled: true,
      stickerButtonEnabled: true,
      spellcheck: true,
      learnedWords: [],
      zoom: 100,
      saturation: 1,
      desaturateUserColors: false,
      highContrastMode: false,
      syncForcedColors: true,
      switchIconsEnabled: false,
      reducedMotion: false,
      syncReducedMotion: true,
      roleStyle: "username",
      displayNameStylesEnabled: true,
      hdrDynamicRange: "no-limit",
      enableCustomCursor: true,
      officialMessageStyle: null,
      alwaysShowLinkDecorations: false,
      minToastSeconds: 3,
      useSystemTheme: false,
      syncProfileThemeWithUserTheme: false,
      deviceTheme: null,
      deviceModes: null,
      set: (patch) => set(patch),
    }),
    {
      name: "wailscord:settings-local",
      version: 1,
      migrate(saved) {
        const { streamerMode, hidePersonalInformation, hideInstantInvites, disableSounds, disableNotifications, ...prefs } =
          saved as LocalPrefs & Record<string, unknown>;
        if (typeof streamerMode === "boolean") {
          writeJSON("StreamerModeStore", { enabled: streamerMode, autoToggle: true, hidePersonalInformation, hideInstantInvites, disableSounds, disableNotifications });
        }
        return prefs;
      },
    },
  ),
);

export const setLocalPrefs = (patch: Partial<Omit<LocalPrefs, "set">>) => useLocalPrefs.getState().set(patch);

const systemReducesMotion = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

export function prefersReducedMotion(): boolean {
  const { reducedMotion, syncReducedMotion } = useLocalPrefs.getState();
  return syncReducedMotion ? systemReducesMotion() : reducedMotion;
}

export function setReducedMotion(choice: boolean | "auto"): void {
  const before = prefersReducedMotion();
  setLocalPrefs(choice === "auto" ? { syncReducedMotion: true } : { syncReducedMotion: false, reducedMotion: choice });
  const after = prefersReducedMotion();
  if (before !== after) overrideMotionSettings(after);
}

export function followComputerMotion(sync: boolean): void {
  setReducedMotion(sync ? "auto" : systemReducesMotion());
}

export function saveMotionSetting(name: MotionSetting, value: boolean | number): void {
  clearMotionOverride(name);
  saveSetting(["textAndImages", name], value);
}

let colorScheme: MediaQueryList | undefined;
function systemScheme() {
  return colorScheme ??= window.matchMedia("(prefers-color-scheme: dark)");
}

export function canSyncForcedColors(): boolean {
  return globalThis.document?.documentElement?.classList.contains("platform-win") === true;
}

let contrastQuery: MediaQueryList | undefined;
function systemContrast() {
  if (!globalThis.window?.matchMedia || (!canSyncForcedColors() && !isMock)) return;
  return contrastQuery ??= window.matchMedia("(forced-colors: active)");
}

export function getForcedColors() {
  if (!systemContrast()?.matches) return "none";
  return useLocalPrefs.getState().syncForcedColors ? "enabled" : "disabled";
}

interface AccountTheme {
  premium: boolean;
  theme: Theme;
  presetId?: unknown;
  custom?: unknown;
}

const ACCOUNT_THEME = "LastAccountTheme";
let remembered = readJSON<AccountTheme | null>(ACCOUNT_THEME, null);

const settingsLoaded = () => Object.keys(useUserSettingsStore.getState().settings).length > 0;

const hasThemePerk = () => getCurrentUser()?.premium_type === 2;
export const themesUnlocked = () => hasThemePerk() || applyHooks("theme.unlocked", false);

export function useThemesUnlocked(): boolean {
  const unlocked = useHook("theme.unlocked", false);
  return useCurrentUser()?.premium_type === 2 || unlocked;
}

function accountTheme(): AccountTheme {
  if (remembered && !getCurrentUser() && !settingsLoaded()) return remembered;
  return {
    premium: themesUnlocked(),
    theme: getTheme(),
    presetId: setting("appearance", "clientThemeSettings", "backgroundGradientPresetId"),
    custom: setting("appearance", "clientThemeSettings", "customUserThemeSettings"),
  };
}

export function rememberAccountTheme(): void {
  if (!getCurrentUser() || !settingsLoaded()) return;
  const next = accountTheme();
  if (JSON.stringify(next) === JSON.stringify(remembered)) return;
  remembered = next;
  writeJSON(ACCOUNT_THEME, next);
}

export function getThemeChoice(): Theme | "system" {
  const { deviceModes, deviceTheme, useSystemTheme } = useLocalPrefs.getState();
  if (deviceModes?.enabled) return "system";
  return deviceTheme?.theme ?? (useSystemTheme ? "system" : accountTheme().theme);
}

function systemMode(): DeviceMode {
  return systemScheme().matches ? "dark" : "light";
}

export function modeChoice(mode: DeviceMode): Theme | number {
  const value = useLocalPrefs.getState().deviceModes?.[mode];
  if (typeof value === "number" && accountTheme().premium) {
    const preset = themePreset(value);
    if (preset && (preset.theme === "light") === (mode === "light")) return value;
  }
  if (mode === "light") return "light";
  return value === "dark" || value === "midnight" ? value : "darker";
}

function configuredTheme(choice: Theme | "system"): Theme {
  if (choice !== "system") return choice;
  const mode = systemMode();
  if (mode === "light") return "light";
  const preferred = useLocalPrefs.getState().deviceModes?.enabled ? modeChoice(mode) : "darker";
  return typeof preferred === "number" ? "darker" : preferred;
}

export function getEffectiveTheme(): Theme {
  return configuredTheme(getForcedColors() === "enabled" ? "system" : getThemeChoice());
}

function configuredDarkSidebar(): boolean {
  const { deviceTheme, deviceModes } = useLocalPrefs.getState();
  if (deviceModes?.enabled) return false;
  return deviceTheme?.darkSidebar ?? (setting("appearance", "darkSidebar") === true);
}

export function getDarkSidebar(): boolean {
  return getForcedColors() !== "enabled" && configuredDarkSidebar();
}

export function subscribeAppearance(listener: () => void): () => void {
  const offAccount = useUserSettingsStore.subscribe(listener);
  const offDevice = useLocalPrefs.subscribe((prefs, previous) => {
    if (prefs.deviceTheme !== previous.deviceTheme || prefs.useSystemTheme !== previous.useSystemTheme || prefs.deviceModes !== previous.deviceModes ||
      prefs.highContrastMode !== previous.highContrastMode || prefs.syncForcedColors !== previous.syncForcedColors) listener();
  });
  const offHooks = onHookChange(listener);
  const media = systemScheme();
  const contrast = systemContrast();
  const onContrast = () => listener();
  contrast?.addEventListener("change", onContrast);
  const onChange = () => { if (getThemeChoice() === "system" || getForcedColors() === "enabled") listener(); };
  media.addEventListener("change", onChange);
  return () => {
    offAccount();
    offDevice();
    offHooks();
    media.removeEventListener("change", onChange);
    contrast?.removeEventListener("change", onContrast);
  };
}

export function getPreset(): ThemePreset | undefined {
  const { deviceTheme, deviceModes } = useLocalPrefs.getState();
  if (deviceModes?.enabled) return themePreset(modeChoice(systemMode()));
  const account = accountTheme();
  if (!account.premium || getThemeChoice() === "system") return;
  return themePreset(deviceTheme ? deviceTheme.presetId : account.presetId);
}

export function getCustomColors(): CustomColors | undefined {
  const account = accountTheme();
  if (!account.premium || getThemeChoice() === "system") return;
  const { deviceTheme } = useLocalPrefs.getState();
  return readColors(deviceTheme ? deviceTheme.custom : account.custom);
}

export async function saveColorTheme(choice: ClientTheme | ThemePreset, current: () => boolean): Promise<void> {
  const { theme } = choice;
  const presetId = "id" in choice ? choice.id : undefined;
  const custom = "colors" in choice ? { colors: choice.colors, gradientAngle: choice.gradientAngle, baseMix: choice.baseMix } : undefined;
  const { deviceTheme } = useLocalPrefs.getState();
  const canSave = () => current() && themesUnlocked();
  if (deviceTheme || !hasThemePerk()) {
    if (canSave()) saveDeviceTheme({ theme, darkSidebar: configuredDarkSidebar(), custom, presetId });
    return;
  }
  await editUserSettings(() => {
    if (!canSave() || !hasThemePerk() || useLocalPrefs.getState().deviceTheme) throw new DOMException("Theme selection changed", "AbortError");
    const clientThemeSettings = custom ? { customUserThemeSettings: { ...custom, gradientColorStops: [] } } : { backgroundGradientPresetId: presetId };
    return { appearance: { theme: theme.toUpperCase(), clientThemeSettings } };
  });
  if (canSave() && !useLocalPrefs.getState().deviceTheme) followSystemTheme(false);
}

function themeSnapshot() {
  return { theme: getThemeChoice(), darkSidebar: configuredDarkSidebar(), custom: getCustomColors(), presetId: getPreset()?.id };
}

export function setThemeSync(sync: boolean): void {
  if (useLocalPrefs.getState().deviceModes?.enabled) return;
  setLocalPrefs({ deviceTheme: sync ? null : themeSnapshot() });
}

function saveDeviceTheme(deviceTheme: NonNullable<LocalPrefs["deviceTheme"]>) {
  const { deviceModes } = useLocalPrefs.getState();
  setLocalPrefs({ deviceTheme, deviceModes: deviceModes?.enabled ? { ...deviceModes, enabled: false } : deviceModes });
}

export function setSameAsDevice(enabled: boolean): void {
  const { deviceModes } = useLocalPrefs.getState();
  if (!enabled) {
    if (deviceModes?.enabled) setLocalPrefs({ deviceModes: { ...deviceModes, enabled: false } });
    return;
  }
  if (deviceModes?.enabled || !getCurrentUser()) return;
  const snapshot = themeSnapshot();
  const base = configuredTheme(snapshot.theme);
  const modes: ModeChoices = deviceModes ? { ...deviceModes, enabled } : { enabled, light: "light", dark: "darker" };
  if (!deviceModes) modes[base === "light" ? "light" : "dark"] = snapshot.presetId ?? base;
  setLocalPrefs({ deviceTheme: { ...snapshot, theme: base }, deviceModes: modes });
}

export function chooseDeviceMode(mode: DeviceMode, value: Theme | number): void {
  const { deviceModes } = useLocalPrefs.getState();
  if (!deviceModes?.enabled || value === deviceModes[mode]) return;
  const base = typeof value === "number" ? themePreset(value)?.theme : value;
  if (!base || (base === "light") !== (mode === "light")) return;
  if (typeof value === "number" && !themesUnlocked()) return;
  setLocalPrefs({ deviceModes: { ...deviceModes, [mode]: value } });
}

on<{ isSwitchingAccount?: boolean } | null>("LOGOUT", (payload) => {
  const { deviceModes } = useLocalPrefs.getState();
  if (deviceModes) setLocalPrefs(deviceModes.enabled ? { deviceModes: null, deviceTheme: null } : { deviceModes: null });
  if (payload?.isSwitchingAccount || !remembered) return;
  remembered = null;
  writeJSON(ACCOUNT_THEME, null);
});

function followSystemTheme(useSystemTheme: boolean): void {
  const previous = useLocalPrefs.getState().useSystemTheme;
  if (previous === useSystemTheme) return;
  onSettingsReset(() => setLocalPrefs({ useSystemTheme: previous }));
  setLocalPrefs({ useSystemTheme });
}

function saveTheme(theme: Theme, save = editUserSettings): void {
  if (theme !== getTheme()) save(protoPatch(["appearance", "theme"], theme.toUpperCase())).catch(settingError);
}

export function watchOfficialMessageStyle() {
  function apply() {
    if (useLocalPrefs.getState().officialMessageStyle == null && configuredTheme(getThemeChoice()) === "light" && (getPreset() || getCustomColors())) {
      setLocalPrefs({ officialMessageStyle: "no_text_color" });
    }
  }
  apply();
  return subscribeAppearance(apply);
}

export function watchSystemThemeSync(): () => void {
  const media = systemScheme();
  const onChange = () => {
    const { deviceTheme, useSystemTheme } = useLocalPrefs.getState();
    if (deviceTheme == null && useSystemTheme && getForcedColors() !== "enabled") saveTheme(getEffectiveTheme(), updateUserSettings);
  };
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

export function selectTheme(theme: Theme | "system"): void {
  const { deviceTheme } = useLocalPrefs.getState();
  if (deviceTheme != null) {
    saveDeviceTheme({ theme, darkSidebar: deviceTheme.darkSidebar });
    return;
  }
  followSystemTheme(theme === "system");
  const next = theme === "system" ? getEffectiveTheme() : theme;
  if (setting("appearance", "clientThemeSettings") != null) {
    void editUserSettings({ appearance: { theme: next.toUpperCase(), clientThemeSettings: null } }).catch(settingError);
  } else saveTheme(next);
}

export function setDarkSidebar(darkSidebar: boolean): void {
  const { deviceTheme } = useLocalPrefs.getState();
  if (deviceTheme != null) setLocalPrefs({ deviceTheme: { ...deviceTheme, darkSidebar } });
  else saveSetting(["appearance", "darkSidebar"], darkSidebar);
}

function replaceClass(root: HTMLElement, prefix: string, next: string): void {
  for (const c of [...root.classList]) if (c.startsWith(prefix) && c !== next) root.classList.remove(c);
  root.classList.add(next);
}

export function adjustZoom(action: ZoomAction) {
  const { zoom } = useLocalPrefs.getState();
  let next = 100;
  if (action !== "zoomReset") {
    const index = ZOOM_SCALES.findIndex((value) => value === zoom);
    const step = action === "zoomIn" ? 1 : -1;
    next = ZOOM_SCALES[Math.max(0, Math.min(index + step, ZOOM_SCALES.length - 1))];
  }
  if (next !== zoom) setLocalPrefs({ zoom: next });
}

function useInterfaceZoom() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    let applied = 100;
    let mounted = true;
    let pending = Promise.resolve();
    function keepSliderVisible() {
      const focused = document.activeElement;
      if (focused?.matches(".settingsModal input[type=range]")) focused.scrollIntoView({ block: "nearest" });
    }
    function apply(zoom: number) {
      if (isMock) {
        root.classList.toggle("mock-zoom", zoom !== 100);
        if (zoom === 100) root.style.removeProperty("--mock-zoom");
        else root.style.setProperty("--mock-zoom", String(zoom / 100));
        keepSliderVisible();
        return;
      }
      pending = pending.then(async () => {
        if (!mounted || zoom === applied || useLocalPrefs.getState().zoom !== zoom) return;
        try {
          await Window.SetZoom(zoom / 100);
          applied = zoom;
          keepSliderVisible();
        } catch (error) {
          if (!mounted || useLocalPrefs.getState().zoom !== zoom) return;
          showToast(String(error), { kind: "error" });
          setLocalPrefs({ zoom: applied });
        }
      });
    }
    const unsubscribe = useLocalPrefs.subscribe(({ zoom }, previous) => {
      if (zoom !== previous.zoom) apply(zoom);
    });
    apply(useLocalPrefs.getState().zoom);
    return () => {
      mounted = false;
      unsubscribe();
      if (isMock) apply(100);
      else void pending.then(() => {
        if (applied !== 100) return Window.ZoomReset();
      }).catch((error: unknown) => console.error("[settings] zoom reset failed", error));
    };
  }, []);
}

const DENSITY_CLASS: Record<string, string> = { COMPACT: "density-compact", COZY: "density-cozy", DEFAULT: "density-default" };

export function ApplyLocalPrefs() {
  const prefs = useLocalPrefs();
  const compact = useUserSetting(isCompact);
  const density = useUserSetting(() => String(setting("appearance", "uiDensity") ?? "DEFAULT"));
  useLayoutEffect(() => setMinimumToastDuration(prefs.minToastSeconds * 1000), [prefs.minToastSeconds]);
  useInterfaceZoom();
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      const reduce = prefs.syncReducedMotion ? media.matches : prefs.reducedMotion;
      root.classList.toggle("reduce-motion", reduce);
      root.classList.toggle("full-motion", !reduce);
    };
    apply();
    replaceClass(root, "font-size-", `font-size-${prefs.fontSize}`);
    const spacing = prefs.messageGroupSpacing ?? (compact ? 0 : 16);
    replaceClass(root, "group-spacing-", `group-spacing-${spacing}`);
    replaceClass(root, "density-", DENSITY_CLASS[density] ?? "density-default");
    root.classList.toggle("always-underline-links", prefs.alwaysShowLinkDecorations);
    root.classList.toggle("switch-icons-enabled", prefs.switchIconsEnabled);
    root.classList.toggle("low-saturation", prefs.saturation <= 0.4);
    root.classList.toggle("desaturate-user-colors", prefs.desaturateUserColors);
    root.style.setProperty("--saturation-factor", String(prefs.saturation));
    root.style.setProperty("dynamic-range-limit", prefs.hdrDynamicRange);
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [prefs, compact, density]);
  useEffect(watchSystemThemeSync, []);
  useEffect(watchOfficialMessageStyle, []);
  return null;
}
