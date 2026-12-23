import { api } from "@/stores/actions";
import { defineStore } from "@/stores/core";
import { getCurrentUser, getCurrentUserId } from "@/stores/user";
import { DEFAULT_COLORS, readColors, type ClientTheme } from "@/utils/clientTheme";
import type { ThemePreset } from "@/utils/themePresets";
import { getCustomColors, getEffectiveTheme, saveColorTheme, useLocalPrefs } from "./prefs";
import { closeSettings, openSettings } from "./store";

interface ThemeDraft {
  original: ClientTheme;
  value: ClientTheme;
  fromSettings: boolean;
  fromGallery: boolean;
  saving: boolean;
}

export const useThemeEditor = defineStore<{
  v: number;
  draft: ThemeDraft | null;
  gallery: boolean;
  preview?: ThemePreset;
}>(() => ({ v: 0, draft: null, gallery: false }));

function firstSavedTheme(themes: unknown): ClientTheme | undefined {
  if (!Array.isArray(themes)) return;
  for (const row of themes) {
    const mode = row?.base_theme;
    if (!Number.isInteger(mode) || mode < 0 || mode > 4 || row.gradient_angle == null || row.base_mix == null) continue;
    const colors = readColors({ colors: row.colors, gradientAngle: row.gradient_angle, baseMix: row.base_mix });
    if (colors) return { ...colors, theme: mode === 2 ? "light" : "darker" };
  }
}

export const useSavedTheme = defineStore<{ v: number; account?: string; value?: ClientTheme; loading?: boolean }>(() => ({ v: 0 }));

export async function loadSavedTheme(): Promise<void> {
  const account = getCurrentUserId();
  const previous = useSavedTheme.getState();
  if (!account || (previous.loading && previous.account === account)) return;
  const v = previous.v + 1;
  useSavedTheme.setState({ v, account, loading: true, value: previous.account === account ? previous.value : undefined });
  try {
    const result = await api<{ custom_themes?: unknown }>("GET", "/users/@me/custom-themes");
    if (useSavedTheme.getState().v === v && account === getCurrentUserId()) useSavedTheme.setState({ value: firstSavedTheme(result?.custom_themes) });
  } finally {
    if (useSavedTheme.getState().v === v) useSavedTheme.setState({ loading: false });
  }
}

export function openThemeGallery(preview?: ThemePreset): void {
  if (!getCurrentUser() || useThemeEditor.getState().draft?.saving) return;
  closeSettings();
  useThemeEditor.setState({ draft: null, gallery: true, preview });
}

export async function selectPreset(preset: ThemePreset): Promise<void> {
  const user = getCurrentUser();
  if (!user) return;
  if (user.premium_type !== 2) return openThemeGallery(preset);
  await saveColorTheme(preset, () => getCurrentUserId() === user.id);
  if (useThemeEditor.getState().preview) useThemeEditor.setState({ preview: undefined });
}

export function previewTheme(shared?: ClientTheme): void {
  if (!getCurrentUser() || useThemeEditor.getState().draft?.saving) return;
  const custom = getCustomColors();
  const saved = useSavedTheme.getState();
  const restore = !custom && saved.account === getCurrentUserId() ? saved.value : undefined;
  const original: ClientTheme = restore ?? { ...(custom ?? DEFAULT_COLORS), theme: getEffectiveTheme() === "light" ? "light" : "darker" };
  const fromGallery = !shared && useThemeEditor.getState().gallery;
  if (!shared) closeSettings();
  useThemeEditor.setState(({ v }) => ({ v: v + 1, gallery: false, preview: undefined,
    draft: { original, value: shared ?? original, fromSettings: !shared && !fromGallery, fromGallery, saving: false } }));
}

export function editTheme(value: ClientTheme): void {
  const { draft } = useThemeEditor.getState();
  if (draft && !draft.saving) useThemeEditor.setState({ draft: { ...draft, value } });
}

export function cancelTheme(returnToSettings = true): void {
  const { draft, gallery } = useThemeEditor.getState();
  if (draft?.saving || (!draft && !gallery)) return;
  if (returnToSettings && draft?.fromGallery) return openThemeGallery();
  useThemeEditor.setState({ draft: null, gallery: false, preview: undefined });
  if (returnToSettings && (gallery || draft?.fromSettings)) openSettings("appearance");
}

export async function applyTheme(): Promise<void> {
  const { draft } = useThemeEditor.getState();
  if (!draft || draft.saving || getCurrentUser()?.premium_type !== 2) return;
  const pending = { ...draft, saving: true };
  useThemeEditor.setState({ draft: pending });
  const active = () => useThemeEditor.getState().draft === pending;
  try {
    const synced = !useLocalPrefs.getState().deviceTheme;
    await saveColorTheme(draft.value, active);
    if (!active()) return;
    if (synced) useSavedTheme.setState(({ v }) => ({ v: v + 1, account: getCurrentUserId() ?? undefined, value: draft.value, loading: false }));
    useThemeEditor.setState({ draft: null });
  } catch (error) {
    if (active()) useThemeEditor.setState({ draft });
    throw error;
  }
}
