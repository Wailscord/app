import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDeviceSettings, onDeviceSettings } from "@/extensions/device";
import { addHook } from "@/extensions/hooks";
import { chatBarButtons } from "@/views/composer/chatBar";
import { getTheme, mergeSettingsLocal, useUserSettingsStore } from "@/stores/userSettings";
import { api, updateUserSettings } from "@/stores/actions";
import { decodeSettingsProto, settingsProto } from "@/discord/proto";
import { presetVariables } from "@/utils/clientTheme";
import { MEMORY_LANE, THEME_PRESETS } from "@/utils/themePresets";
import { emit } from "@/stores/dispatcher";
import { useStreamerMode } from "./streamerMode";
import { applyTheme, cancelTheme, editTheme, loadSavedTheme, previewTheme, selectPreset, useSavedTheme, useThemeEditor } from "./themeEditor";
import { useSettingsModal } from "./store";
import {
  adjustZoom, chooseDeviceMode, getCustomColors, getDarkSidebar, getEffectiveTheme, getForcedColors, getPreset, getThemeChoice, modeChoice, rememberAccountTheme, selectTheme, setDarkSidebar,
  setLocalPrefs, setSameAsDevice, setThemeSync, subscribeAppearance, useLocalPrefs, watchOfficialMessageStyle, watchSystemThemeSync,
} from "./prefs";

vi.mock("@wailsio/runtime", () => ({ Window: {} }));
vi.mock("@/platform/native", () => ({ isMock: true }));
vi.mock("@/extensions/registry", () => ({ showToast: vi.fn(), setMinimumToastDuration: vi.fn() }));
vi.mock("@/stores", () => vi.importActual("@/stores/userSettings"));
vi.mock("@/stores/actions", () => ({ api: vi.fn(), updateUserSettings: vi.fn() }));

const { media, contrast, storage } = vi.hoisted(() => {
  const media = Object.assign(new EventTarget(), { matches: false });
  const contrast = Object.assign(new EventTarget(), { matches: false });
  const storage = new Map<string, string>();
  vi.stubGlobal("window", {
    matchMedia: (query: string) => query === "(forced-colors: active)" ? contrast : media,
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
  vi.stubGlobal("localStorage", window.localStorage);
  return { media, contrast, storage };
});
afterAll(() => vi.unstubAllGlobals());

function changeScheme(dark: boolean) {
  media.matches = dark;
  media.dispatchEvent(new Event("change"));
}

it("moves earlier device privacy options to the first signed-in account without changing appearance", async ({ onTestFinished }) => {
  onTestFinished(() => {
    emit("LOGOUT", null);
    storage.clear();
    useLocalPrefs.setState(useLocalPrefs.getInitialState(), true);
  });
  const state = { zoom: 125, streamerMode: true, hideInstantInvites: false };
  storage.set("wailscord:settings-local", JSON.stringify({ version: 0, state }));
  await useLocalPrefs.persist.rehydrate();
  expect(useLocalPrefs.getState().zoom).toBe(125);
  const signIn = (id: string) => emit("READY", { user: { id, username: id }, users: [], guilds: [] });
  signIn("first");
  expect(useStreamerMode.getState()).toMatchObject({ enabled: true, hideInstantInvites: false, hidePersonalInformation: true });
  signIn("other");
  expect(useStreamerMode.getState()).toMatchObject({ enabled: false, hideInstantInvites: true });
  signIn("first");
  expect(useStreamerMode.getState()).toMatchObject({ enabled: true, hideInstantInvites: false });
});

it("steps from the slider choice, stops at both limits and saves the reset on this device", async ({ onTestFinished }) => {
  onTestFinished(() => {
    useLocalPrefs.setState(useLocalPrefs.getInitialState(), true);
    storage.clear();
  });
  setLocalPrefs({ zoom: 150 });
  for (const expected of [175, 200, 200]) {
    adjustZoom("zoomIn");
    expect(useLocalPrefs.getState().zoom).toBe(expected);
  }
  for (const expected of [175, 150, 125, 110, 100, 90, 80, 75, 67, 50, 50]) {
    adjustZoom("zoomOut");
    expect(useLocalPrefs.getState().zoom).toBe(expected);
  }
  adjustZoom("zoomReset");
  await useLocalPrefs.persist.rehydrate();
  expect(useLocalPrefs.getState().zoom).toBe(100);
  expect(updateUserSettings).not.toHaveBeenCalled();
});

it("keeps a color theme that an extension unlocks on this device and hides it without the extension", async ({ onTestFinished }) => {
  onTestFinished(() => {
    emit("LOGOUT", null);
    useLocalPrefs.setState(useLocalPrefs.getInitialState(), true);
    storage.clear();
  });
  emit("READY", { user: { id: "1", username: "free", premium_type: 0 }, guilds: [] });
  const changed = vi.fn();
  const stop = subscribeAppearance(changed);
  const [preset] = THEME_PRESETS;
  const lock = addHook("test", "theme.unlocked", () => true);
  expect(changed).toHaveBeenCalled();
  await selectPreset(preset);
  expect(getPreset()).toBe(preset);
  expect(useLocalPrefs.getState().deviceTheme).toMatchObject({ presetId: preset.id });
  expect(updateUserSettings).not.toHaveBeenCalled();
  lock();
  stop();
  expect(getPreset()).toBeUndefined();
});

it("tells extensions about device settings without the learned words", async ({ onTestFinished }) => {
  const seen = vi.fn();
  setLocalPrefs({ zoom: 125, learnedWords: ["sensitive"], deviceTheme: { theme: "midnight", darkSidebar: false }, highContrastMode: true });
  const stop = onDeviceSettings(seen);
  onTestFinished(() => {
    stop();
    useLocalPrefs.setState(useLocalPrefs.getInitialState(), true);
    storage.clear();
  });
  expect(getDeviceSettings()).toMatchObject({ zoom: 125, theme: "midnight", darkSidebar: false, officialMessageStyle: "default", highContrastMode: true });
  expect(getDeviceSettings()).not.toHaveProperty("learnedWords");
  setLocalPrefs({ zoom: 175, deviceTheme: null, spellcheck: false });
  expect(seen).toHaveBeenLastCalledWith(expect.objectContaining({ zoom: 175, theme: null, darkSidebar: null, spellcheck: false }));
  setLocalPrefs({ learnedWords: ["secret"] });
  expect(seen).toHaveBeenCalledOnce();
  stop();
  setLocalPrefs({ zoom: 100 });
  expect(seen).toHaveBeenCalledOnce();
});

it("uses the stock combined picker for narrow inputs and bot DMs after leaving customization", () => {
  const prefs = { ...useLocalPrefs.getInitialState(), expressionPickerFormat: "hidden" as const,
    condensePickerWhenNarrow: false, emojiButtonEnabled: false, gifButtonEnabled: false, appsButtonEnabled: false };
  expect(chatBarButtons(prefs, true, true, true)).toEqual({ combined: false, emoji: false, sticker: false, gif: false, apps: false });
  const compact = { combined: true, emoji: true, sticker: false, gif: false, apps: true };
  expect(chatBarButtons(prefs, false, false, true)).toEqual(compact);
  expect(chatBarButtons(prefs, false, true, false)).toEqual(compact);
  expect(chatBarButtons(prefs, false, false, false)).toEqual({ combined: false, emoji: true, sticker: true, gif: true, apps: true });
});

it("preserves hidden individual button choices through a condensed layout and device reload", async ({ onTestFinished }) => {
  onTestFinished(() => { useLocalPrefs.setState(useLocalPrefs.getInitialState(), true); storage.clear(); });
  setLocalPrefs({ expressionPickerFormat: "condensed", emojiButtonEnabled: false, stickerButtonEnabled: false,
    gifButtonEnabled: true, condensePickerWhenNarrow: false });
  expect(chatBarButtons(useLocalPrefs.getState(), true, false, false)).toMatchObject({ combined: true, emoji: true, gif: false });
  setLocalPrefs({ expressionPickerFormat: "flexible" });
  const saved = new Map(storage);
  useLocalPrefs.setState(useLocalPrefs.getInitialState());
  for (const [key, value] of saved) storage.set(key, value);
  await useLocalPrefs.persist.rehydrate();
  expect(chatBarButtons(useLocalPrefs.getState(), true, true, false)).toMatchObject({ combined: false, emoji: false, sticker: false, gif: true });
});

describe("device theme overrides", () => {
  beforeEach(() => {
    media.matches = false;
    useLocalPrefs.setState(useLocalPrefs.getInitialState());
    useUserSettingsStore.setState({ settings: { appearance: { theme: "MIDNIGHT", darkSidebar: true } } });
    vi.mocked(updateUserSettings).mockClear().mockImplementation(async (edit) => {
      const patch = typeof edit === "function" ? edit() : edit;
      if (patch) mergeSettingsLocal(patch);
    });
  });

  const shared = { theme: "light", gradientAngle: 270, baseMix: 100, colors: ["#000000", "#abcdef"] } as const;
  function start(premium_type = 2) {
    emit("READY", { user: { id: "owner", username: "owner", premium_type }, guilds: [], users: [],
      user_settings: { appearance: { theme: "MIDNIGHT", darkSidebar: true, clientThemeSettings: { backgroundGradientPresetId: 7 } } } });
    previewTheme({ ...shared, colors: [...shared.colors] });
  }

  it("only changes an untouched official style after saving a light gradient, never on a preview", async ({ onTestFinished }) => {
    onTestFinished(() => emit("LOGOUT", null));
    start();
    onTestFinished(watchOfficialMessageStyle());
    expect(useLocalPrefs.getState().officialMessageStyle).toBeNull();
    await applyTheme();
    expect(useLocalPrefs.getState().officialMessageStyle).toBe("no_text_color");
    selectTheme("midnight");
    expect(useLocalPrefs.getState().officialMessageStyle).toBe("no_text_color");
    setLocalPrefs({ officialMessageStyle: "default" });
    await selectPreset(THEME_PRESETS[0]);
    expect(useLocalPrefs.getState().officialMessageStyle).toBe("default");
  });

  it("restores preset zero through protobuf and removes it when returning to the same light base", async ({ onTestFinished }) => {
    onTestFinished(() => emit("LOGOUT", null));
    start();
    await applyTheme();
    await selectPreset(THEME_PRESETS[0]);
    const wire = decodeSettingsProto(settingsProto(useUserSettingsStore.getState().settings));
    expect(wire).toMatchObject({ appearance: { theme: 2, clientThemeSettings: { backgroundGradientPresetId: 0 } } });
    useUserSettingsStore.setState({ settings: wire });
    expect(getEffectiveTheme()).toBe("light");
    expect(getCustomColors()).toBeUndefined();
    expect(getPreset()?.gradient).toBe("linear-gradient(180deg, #56b69f 6.15%, #63bc61 48.7%, #9eca67 93.07%)");
    selectTheme("light");
    expect(getPreset()).toBeUndefined();
    expect(getThemeChoice()).toBe("light");
    expect(getDarkSidebar()).toBe(true);
  });

  it("switches between a preset, custom colors and stock without publishing a disconnected palette", async ({ onTestFinished }) => {
    onTestFinished(() => emit("LOGOUT", null));
    start();
    setThemeSync(false);
    expect(getPreset()?.id).toBe(7);
    await applyTheme();
    expect(getPreset()).toBeUndefined();
    await selectPreset(THEME_PRESETS[9]);
    expect(getCustomColors()).toBeUndefined();
    expect(getEffectiveTheme()).toBe("darker");
    expect(getPreset()?.id).toBe(9);
    expect(presetVariables(THEME_PRESETS[9])).toMatchObject({ "--custom-theme-primary-color": "#0eb5bf", "--custom-theme-secondary-color": "#218be0" });
    await useLocalPrefs.persist.rehydrate();
    expect(getPreset()?.gradient).toContain("#a308a7 39.82%");
    selectTheme("darker");
    expect(getPreset()).toBeUndefined();
    setThemeSync(true);
    expect(getPreset()?.id).toBe(7);
    expect(updateUserSettings).not.toHaveBeenCalled();
  });

  it("keeps a free preview out of device settings and returns from custom colors to the gallery", async ({ onTestFinished }) => {
    onTestFinished(() => { cancelTheme(false); emit("LOGOUT", null); });
    start(1);
    cancelTheme();
    setThemeSync(false);
    const original = storage.get("wailscord:settings-local");
    await selectPreset(THEME_PRESETS[0]);
    expect(getPreset()).toBeUndefined();
    expect(useThemeEditor.getState().preview?.id).toBe(0);
    previewTheme();
    expect(useThemeEditor.getState().preview).toBeUndefined();
    cancelTheme();
    expect(useThemeEditor.getState().gallery).toBe(true);
    await selectPreset(MEMORY_LANE);
    cancelTheme(false);
    expect(useThemeEditor.getState().preview).toBeUndefined();
    expect(useThemeEditor.getState().gallery).toBe(false);
    expect(storage.get("wailscord:settings-local")).toBe(original);
    expect(updateUserSettings).not.toHaveBeenCalled();
  });

  it("drops unknown, mistyped and campaign presets without confusing a wrapped zero with an absent choice", ({ onTestFinished }) => {
    onTestFinished(() => emit("LOGOUT", null));
    start();
    function saved(backgroundGradientPresetId: unknown) {
      mergeSettingsLocal({ appearance: { clientThemeSettings: { backgroundGradientPresetId } } });
      return getPreset();
    }
    for (const id of [null, "0", 1.5, 23, 100, -1]) expect(saved(id)).toBeUndefined();
    expect(saved({ value: 0 })?.id).toBe(0);
    expect(saved(16)?.key).toBe("mFinbb");
    expect(saved(20)?.key).toBe("d5Ar+j");
  });

  it("restores the first valid saved palette only for its owner and prefers the active one", async ({ onTestFinished }) => {
    onTestFinished(() => emit("LOGOUT", null));
    start();
    cancelTheme();
    const valid = { colors: ["#112233"], base_theme: 2, base_mix: 0, gradient_angle: 0 };
    vi.mocked(api).mockResolvedValueOnce({ custom_themes: [null, { ...valid, colors: ["url(x)"] },
      { ...valid, base_theme: 22 }, { ...valid, base_mix: undefined }, valid, { ...valid, base_mix: 70 }] });
    await loadSavedTheme();
    previewTheme();
    expect(useThemeEditor.getState().draft?.value).toEqual({ theme: "light", gradientAngle: 0, baseMix: 0, colors: ["#112233"] });
    mergeSettingsLocal({ appearance: { clientThemeSettings: { customUserThemeSettings: { colors: ["#abcdef"] } } } });
    previewTheme();
    expect(useThemeEditor.getState().draft?.original.colors).toEqual(["#abcdef"]);
    let complete!: (result: unknown) => void;
    vi.mocked(api).mockReturnValueOnce(new Promise((resolve) => { complete = resolve; }));
    const loading = loadSavedTheme();
    emit("READY", { user: { id: "second", username: "two" }, guilds: [], users: [] });
    complete({ custom_themes: [valid] });
    await loading;
    expect(useSavedTheme.getState().value).toBeUndefined();
    previewTheme();
    expect(useThemeEditor.getState().draft?.value.colors).toEqual(["#5865F2"]);
  });

  it("keeps edits private until Apply and cannot apply a previous login's draft", async ({ onTestFinished }) => {
    onTestFinished(() => emit("LOGOUT", null));
    start();
    editTheme({ ...shared, colors: ["#ffffff"] });
    expect(getEffectiveTheme()).toBe("midnight");
    expect(getCustomColors()).toBeUndefined();
    cancelTheme();
    expect(useSettingsModal.getState().open).toBe(false);
    previewTheme();
    expect(useThemeEditor.getState().draft?.value.colors).toEqual(["#5865F2"]);
    emit("LOGOUT", null);
    expect(useThemeEditor.getState().draft).toBeNull();
    await applyTheme();
    expect(updateUserSettings).not.toHaveBeenCalled();
  });

  it("previews for free, disallows Apply without Nitro and retains the draft after failure", async ({ onTestFinished }) => {
    onTestFinished(() => emit("LOGOUT", null));
    start(1);
    await applyTheme();
    expect(updateUserSettings).not.toHaveBeenCalled();
    expect(useThemeEditor.getState().draft?.value).toEqual(shared);
    start();
    vi.mocked(updateUserSettings).mockRejectedValueOnce(new Error("offline"));
    await expect(applyTheme()).rejects.toThrow("offline");
    expect(getCustomColors()).toBeUndefined();
    expect(useThemeEditor.getState().draft).toMatchObject({ saving: false, value: shared });
    await applyTheme();
    expect(useThemeEditor.getState().draft).toBeNull();
    expect(useUserSettingsStore.getState().settings.appearance).toEqual({ theme: "LIGHT", darkSidebar: true,
      clientThemeSettings: { customUserThemeSettings: { colors: shared.colors, gradientAngle: 270, baseMix: 100, gradientColorStops: [] } } });
    selectTheme("light");
    expect(getCustomColors()).toBeUndefined();
    expect(getDarkSidebar()).toBe(true);
  });

  it("snapshots zero-valued proto fields and never publishes disconnected edits", async ({ onTestFinished }) => {
    onTestFinished(() => emit("LOGOUT", null));
    start();
    mergeSettingsLocal({ appearance: { clientThemeSettings: { customUserThemeSettings: { colors: ["#a1b2c3"] } } } });
    setThemeSync(false);
    expect(getCustomColors()).toEqual({ colors: ["#a1b2c3"], gradientAngle: 0, baseMix: 0 });
    await applyTheme();
    expect(getCustomColors()?.colors).toEqual(shared.colors);
    expect(getEffectiveTheme()).toBe("light");
    selectTheme("system");
    expect(getCustomColors()).toBeUndefined();
    setThemeSync(true);
    expect(getCustomColors()?.colors).toEqual(["#a1b2c3"]);
    expect(updateUserSettings).not.toHaveBeenCalled();
  });

  it("resolves all desktop base modes after decoding raw settings and rejects unknown enum values", () => {
    for (const [theme, expected] of [["LIGHT", "light"], ["DARKER", "darker"], ["MIDNIGHT", "midnight"], ["DARK", "dark"]]) {
      useUserSettingsStore.setState({ settings: decodeSettingsProto(settingsProto({ appearance: { theme } })) });
      expect(getTheme()).toBe(expected);
    }
    for (const theme of [0, 5, "__proto__"]) {
      useUserSettingsStore.setState({ settings: { appearance: { theme } } });
      expect(getTheme()).toBe("dark");
    }
  });

  it("switches independent palettes on system changes without publishing them or overwriting the original", async ({ onTestFinished }) => {
    onTestFinished(() => emit("LOGOUT", null));
    start();
    cancelTheme();
    mergeSettingsLocal({ appearance: { theme: "LIGHT", clientThemeSettings: { backgroundGradientPresetId: 0 } } });
    setLocalPrefs({ useSystemTheme: false });
    onTestFinished(watchSystemThemeSync());
    let rendered: string | number = getEffectiveTheme();
    onTestFinished(subscribeAppearance(() => { rendered = getPreset()?.id ?? getEffectiveTheme(); }));
    setSameAsDevice(true);
    expect(rendered).toBe(0);
    expect(getDarkSidebar()).toBe(false);
    expect(getThemeChoice()).toBe("system");
    chooseDeviceMode("dark", "midnight");
    expect(rendered).toBe(0);
    changeScheme(true);
    expect(rendered).toBe("midnight");
    chooseDeviceMode("dark", 9);
    chooseDeviceMode("dark", 2);
    chooseDeviceMode("dark", "light");
    chooseDeviceMode("dark", 23);
    expect(rendered).toBe(9);
    expect(getEffectiveTheme()).toBe("darker");
    chooseDeviceMode("light", 3);
    chooseDeviceMode("light", 8);
    setThemeSync(true);
    expect(useLocalPrefs.getState().deviceTheme).not.toBeNull();
    await useLocalPrefs.persist.rehydrate();
    changeScheme(false);
    expect(rendered).toBe(3);
    expect(getEffectiveTheme()).toBe("light");
    setSameAsDevice(false);
    expect(rendered).toBe(0);
    expect(getDarkSidebar()).toBe(true);
    expect(useLocalPrefs.getState().deviceTheme).not.toBeNull();
    changeScheme(true);
    expect(rendered).toBe(0);
    setSameAsDevice(true);
    expect(rendered).toBe(9);
    expect(modeChoice("light")).toBe(3);
    expect(updateUserSettings).not.toHaveBeenCalled();
  });

  it("reverts to unthemed stock modes on loss of Nitro and clears both palette selections on logout", ({ onTestFinished }) => {
    onTestFinished(() => emit("LOGOUT", null));
    start();
    cancelTheme();
    setSameAsDevice(true);
    chooseDeviceMode("light", 0);
    chooseDeviceMode("dark", 14);
    start(1);
    cancelTheme();
    expect(getPreset()).toBeUndefined();
    chooseDeviceMode("light", 1);
    chooseDeviceMode("dark", 9);
    expect(modeChoice("light")).toBe("light");
    expect(modeChoice("dark")).toBe("darker");
    changeScheme(true);
    chooseDeviceMode("dark", "midnight");
    expect(getEffectiveTheme()).toBe("midnight");
    start();
    cancelTheme();
    expect(modeChoice("light")).toBe(0);
    expect(modeChoice("dark")).toBe("midnight");
    emit("READY", { user: { id: "second", username: "two", premium_type: 2 }, guilds: [], users: [] });
    expect(useLocalPrefs.getState().deviceModes).toBeNull();
    expect(getThemeChoice()).toBe("dark");
    expect(getPreset()).toBeUndefined();
    expect(updateUserSettings).not.toHaveBeenCalled();
  });

  it("keeps a custom palette beneath the mode selector, and exits device matching on explicit Apply", async ({ onTestFinished }) => {
    onTestFinished(() => emit("LOGOUT", null));
    start();
    mergeSettingsLocal({ appearance: { theme: "DARKER", clientThemeSettings: { customUserThemeSettings: { colors: ["#a1b2c3"] } } } });
    setSameAsDevice(true);
    expect(getCustomColors()).toBeUndefined();
    setSameAsDevice(false);
    expect(getCustomColors()?.colors).toEqual(["#a1b2c3"]);
    setSameAsDevice(true);
    chooseDeviceMode("light", 5);
    expect(getDeviceSettings()).toMatchObject({ theme: "system", useSystemTheme: true, darkSidebar: false });
    expect(JSON.stringify(getDeviceSettings())).not.toContain("a1b2c3");
    await applyTheme();
    expect(getPreset()).toBeUndefined();
    expect(getCustomColors()?.colors).toEqual(shared.colors);
    expect(getThemeChoice()).toBe("light");
    expect(updateUserSettings).not.toHaveBeenCalled();
    setThemeSync(true);
    expect(getCustomColors()?.colors).toEqual(["#a1b2c3"]);
  });

  it("keeps local edits through reload and account updates, then resumes the latest account choices", async () => {
    setThemeSync(false);
    expect(getEffectiveTheme()).toBe("midnight");
    expect(getDarkSidebar()).toBe(true);
    selectTheme("light");
    setDarkSidebar(false);
    mergeSettingsLocal({ appearance: { theme: "DARKER" } }, 1);
    const saved = new Map(storage);
    useLocalPrefs.setState(useLocalPrefs.getInitialState());
    for (const [key, value] of saved) storage.set(key, value);
    await useLocalPrefs.persist.rehydrate();
    expect(getEffectiveTheme()).toBe("light");
    expect(getDarkSidebar()).toBe(false);
    setThemeSync(true);
    expect(getEffectiveTheme()).toBe("darker");
    expect(getDarkSidebar()).toBe(true);
    expect(updateUserSettings).not.toHaveBeenCalled();
    selectTheme("light");
    setDarkSidebar(false);
    expect(getTheme()).toBe("light");
    expect(getDarkSidebar()).toBe(false);
    expect(updateUserSettings).toHaveBeenCalledTimes(2);
  });

  it("tracks forced colors independently from high contrast without saving the transient palette or sidebar", ({ onTestFinished }) => {
    onTestFinished(() => { contrast.matches = false; });
    let rendered = getEffectiveTheme();
    onTestFinished(subscribeAppearance(() => { rendered = getEffectiveTheme(); }));
    onTestFinished(watchSystemThemeSync());
    setLocalPrefs({ highContrastMode: true });
    expect(rendered).toBe("midnight");
    expect(getForcedColors()).toBe("none");
    contrast.matches = true;
    contrast.dispatchEvent(new Event("change"));
    expect(rendered).toBe("light");
    expect(getDarkSidebar()).toBe(false);
    changeScheme(true);
    expect(rendered).toBe("darker");
    setThemeSync(false);
    expect(useLocalPrefs.getState().deviceTheme).toMatchObject({ theme: "midnight", darkSidebar: true });
    setLocalPrefs({ syncForcedColors: false });
    expect(getForcedColors()).toBe("disabled");
    expect(rendered).toBe("midnight");
    expect(getDarkSidebar()).toBe(true);
    setLocalPrefs({ syncForcedColors: true });
    expect(rendered).toBe("darker");
    contrast.matches = false;
    contrast.dispatchEvent(new Event("change"));
    expect(rendered).toBe("midnight");
    expect(updateUserSettings).not.toHaveBeenCalled();
  });

  it("does not sync forced system color changes to an account following the computer", ({ onTestFinished }) => {
    onTestFinished(() => { contrast.matches = false; });
    setLocalPrefs({ useSystemTheme: true });
    onTestFinished(watchSystemThemeSync());
    contrast.matches = true;
    changeScheme(true);
    expect(updateUserSettings).not.toHaveBeenCalled();
    contrast.matches = false;
    changeScheme(false);
    expect(updateUserSettings).toHaveBeenCalledTimes(1);
  });
  it("renders the computer choice immediately but only publishes subsequent synced changes", ({ onTestFinished }) => {
    setLocalPrefs({ useSystemTheme: true });
    let rendered = getEffectiveTheme();
    onTestFinished(subscribeAppearance(() => { rendered = getEffectiveTheme(); }));
    onTestFinished(watchSystemThemeSync());
    expect(rendered).toBe("light");
    expect(updateUserSettings).not.toHaveBeenCalled();
    changeScheme(true);
    expect(rendered).toBe("darker");
    expect(getTheme()).toBe("darker");
    setThemeSync(false);
    changeScheme(false);
    expect(rendered).toBe("light");
    expect(getThemeChoice()).toBe("system");
    expect(getTheme()).toBe("darker");
    selectTheme("midnight");
    changeScheme(true);
    expect(rendered).toBe("midnight");
    expect(updateUserSettings).toHaveBeenCalledTimes(1);
  });

  it("does not carry device-only computer tracking into the account when sync resumes", ({ onTestFinished }) => {
    onTestFinished(watchSystemThemeSync());
    setThemeSync(false);
    selectTheme("system");
    changeScheme(true);
    expect(getEffectiveTheme()).toBe("darker");
    setThemeSync(true);
    changeScheme(false);
    expect(getEffectiveTheme()).toBe("midnight");
    expect(updateUserSettings).not.toHaveBeenCalled();
    selectTheme("system");
    expect(getTheme()).toBe("light");
    selectTheme("dark");
    changeScheme(true);
    expect(getTheme()).toBe("dark");
  });
});

describe("before the account loads", () => {
  const signIn = (premium_type: number) => emit("READY", { user: { id: "1", username: "sam", premium_type }, users: [], guilds: [] });

  async function restart() {
    vi.resetModules();
    return import("./prefs");
  }

  beforeEach(() => {
    storage.clear();
    media.matches = true;
    return () => { emit("LOGOUT", null); storage.clear(); };
  });

  it("starts in the last account's theme and forgets it on logout, not on a switch", async () => {
    signIn(0);
    mergeSettingsLocal({ appearance: { theme: "MIDNIGHT" } });
    rememberAccountTheme();
    expect((await restart()).getEffectiveTheme()).toBe("midnight");
    emit("LOGOUT", { isSwitchingAccount: true });
    expect((await restart()).getEffectiveTheme()).toBe("midnight");
    emit("LOGOUT", null);
    expect(getEffectiveTheme()).toBe("dark");
    expect((await restart()).getEffectiveTheme()).toBe("dark");
  });

  it("restores Nitro colors and follows the computer's current mode", async () => {
    const custom = { colors: ["#ff0000", "#0000ff"], gradientAngle: 90, baseMix: 40 };
    signIn(2);
    mergeSettingsLocal({ appearance: { theme: "LIGHT", clientThemeSettings: { customUserThemeSettings: custom } } });
    rememberAccountTheme();
    const next = await restart();
    expect(next.getEffectiveTheme()).toBe("light");
    expect(next.getCustomColors()).toEqual(custom);
    next.setLocalPrefs({ deviceModes: { enabled: true, light: "light", dark: "midnight" } });
    expect(next.getEffectiveTheme()).toBe("midnight");
    media.matches = false;
    expect(next.getEffectiveTheme()).toBe("light");
  });
});
