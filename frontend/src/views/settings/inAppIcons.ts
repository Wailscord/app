import { create } from "zustand";
import type { MessageKey } from "@/i18n";
import { readJSON, writeJSON } from "@/stores/core";
import { getCurrentUser, useUserStore } from "@/stores/user";
import { assetURL } from "@/utils";
import { closeSettings, openSettings } from "./store";
import wailscord from "./wailscord.png";

export interface AppIcon { id: string; file?: string; name: MessageKey | "Wailscord" | "Blurple" }

const icon = (id: string, file: string, name: AppIcon["name"]): AppIcon => ({ id, file: `${file}.webp`, name });

export const DEFAULT_ICON = "AppIcon";
export const APP_ICONS: readonly AppIcon[] = [
  { id: DEFAULT_ICON, name: "Wailscord" },
  icon("BlurpleIcon", "5926a37cee0904ce", "Blurple"),
  icon("BrandDarkIcon", "e8396e79419904ca", "gZEUBl"),
  icon("MangaIcon", "2d62663c4b493f8e", "hGBbF8"),
  icon("MatteDarkIcon", "28f89b5f78dd6f80", "NkshQt"),
  icon("MatteLightIcon", "96f9a2942150ba17", "G2W302"),
  icon("PastelIcon", "22bb7108ad1c466f", "mTSkLT"),
  icon("PirateIcon", "9af4b996c897420f", "EgWTY+"),
  icon("CamoIcon", "9ad8ec824f71bd05", "RSKXOK"),
  icon("SunsetIcon", "5bf3279039efa66c", "ixdjPB"),
  icon("GalaxyIcon", "3a2d57c0bde9b218", "cb78Ls"),
  icon("Y2KIcon", "181e40b5ea872cdb", "s+KoXO"),
  icon("CherryBlossomIcon", "1e208c512641758d", "ta/5RB"),
  icon("BeanieIcon", "e14578cc054054c0", "IoLViw"),
  icon("GamingIcon", "5e5cc9b058e63987", "2Tf+c4"),
  icon("CircuitIcon", "82c7a89d15622af4", "dUpxKb"),
  icon("HoloWavesIcon", "441d164362b711b1", "9mg7g1"),
  icon("BlushIcon", "e5f2a55421a6dc7e", "nmd90m"),
  icon("AngryIcon", "9b50f7ba00ee941f", "9PUXpM"),
  icon("ControllerIcon", "a629a2a3fe1ccbcc", "4QM2U1"),
  icon("BlurpleTwilightIcon", "685b2900a9423534", "Mfoe3p"),
  icon("InRainbowsIcon", "10cd104567438715", "yxJB9E"),
  icon("MidnightPrismIcon", "7ebbc1790864207a", "nshUZZ"),
  icon("ColorWaveIcon", "7ce5a942a5cc7cba", "MWRYqh"),
];

export const appIconImage = ({ file }: AppIcon) => file ? assetURL(file) : wailscord;

const key = "AppIconPersistedStoreState";
const canUse = () => getCurrentUser()?.premium_type === 2;

export const useAppIcon = create<{ saved: string; preview?: string; open: boolean }>(() => ({ saved: readJSON(key, DEFAULT_ICON), open: false }));

function save(saved: string) {
  writeJSON(key, saved);
  useAppIcon.setState({ saved });
}

export function selectAppIcon(id: string): void {
  if (canUse()) save(id);
  else if (useAppIcon.getState().open) useAppIcon.setState({ preview: id });
}

export function openIconPreview(): void {
  if (!getCurrentUser()) return;
  closeSettings();
  useAppIcon.setState({ open: true, preview: undefined });
}

export function closeIconPreview(returnToSettings = false): void {
  useAppIcon.setState({ open: false, preview: undefined });
  if (returnToSettings) openSettings("in-app-icon");
}

export function shownIcon({ saved, preview, open }: ReturnType<typeof useAppIcon.getState>, premium: boolean): AppIcon {
  const id = premium ? saved : open ? preview : undefined;
  return APP_ICONS.find((entry) => entry.id === id) ?? APP_ICONS[0];
}

useUserStore.subscribe(() => {
  const user = getCurrentUser();
  if (user && user.premium_type !== 2 && useAppIcon.getState().saved !== DEFAULT_ICON) save(DEFAULT_ICON);
  if (!user && useAppIcon.getState().open) closeIconPreview();
});
