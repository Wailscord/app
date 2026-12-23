import { shallow } from "zustand/shallow";
import { useLocalPrefs, type LocalPrefs } from "@/views/settings/prefs";
import type { DeviceSettings, Unsubscribe } from "./api";

const shared = ["zoom", "fontSize", "messageGroupSpacing", "saturation", "desaturateUserColors", "highContrastMode", "syncForcedColors",
  "switchIconsEnabled", "roleStyle", "displayNameStylesEnabled", "reducedMotion", "syncReducedMotion", "alwaysShowLinkDecorations",
  "minToastSeconds", "syncProfileThemeWithUserTheme", "submitButtonEnabled", "appsButtonEnabled", "expressionPickerFormat",
  "condensePickerWhenNarrow", "emojiButtonEnabled", "gifButtonEnabled", "stickerButtonEnabled", "spellcheck"] as const satisfies (keyof LocalPrefs)[];

function snapshot(prefs: LocalPrefs): DeviceSettings {
  const byMode = prefs.deviceModes?.enabled === true;
  return {
    ...Object.fromEntries(shared.map((key) => [key, prefs[key]])),
    officialMessageStyle: prefs.officialMessageStyle ?? "default",
    theme: byMode ? "system" : prefs.deviceTheme?.theme ?? null,
    darkSidebar: byMode ? false : prefs.deviceTheme?.darkSidebar ?? null,
    useSystemTheme: byMode || prefs.useSystemTheme,
  };
}

export const getDeviceSettings = () => snapshot(useLocalPrefs.getState());

export function onDeviceSettings(fn: (settings: DeviceSettings) => void): Unsubscribe {
  let latest = getDeviceSettings();
  return useLocalPrefs.subscribe((prefs) => {
    const next = snapshot(prefs);
    if (shallow(latest, next)) return;
    latest = next;
    fn(next);
  });
}
