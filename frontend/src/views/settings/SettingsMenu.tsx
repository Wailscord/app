import { useSyncExternalStore } from "react";
import { ContextMenu, useSettledChange, type MenuEntry } from "@/components/common";
import { MenuVolume, Volume } from "@/views/audio/Devices";
import { setPushToTalk, useAudio } from "@/views/audio/media";
import { setMediaSettings, useMediaSettings, useStickyMediaAvailable } from "@/views/chat/mediaPip/settings";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t, type MessageKey } from "@/i18n";
import { DoorExitIcon, UserIcon } from "@/icons";
import { refreshed } from "@/stores/copyRefresh";
import { useExperimentBucket } from "@/stores/experiments";
import { isCompact, setting, useUserSetting } from "@/stores/userSettings";
import { openModal } from "@/views/menus/shared";
import { hdrExperiment } from "./Appearance";
import { getForcedColors, getThemeChoice, saveSetting, selectTheme, setLocalPrefs, setReducedMotion, subscribeAppearance, useLocalPrefs } from "./prefs";
import { LogoutModal, useSettingsGroups } from "./SettingsModalHost";
import { openSettings } from "./store";
import { setStreamerMode, useStreamerMode } from "./streamerMode";

type Choice<V> = readonly [V, MessageKey];

function radios<V extends string>(choices: readonly Choice<V>[], current: V, pick: (value: V) => void, disabled = false): MenuEntry[] {
  return choices.map(([value, label]) => ({ type: "radio", id: value, label: t(label), checked: value === current, disabled, action: () => pick(value) }));
}

const themes = [["light", "K2sFfo"], ["dark", "SMPT1k"], ["darker", "b8Cei3"], ["midnight", "Do4ZJx"], ["system", "7rOU6j"]] as const;
const densities = [["COMPACT", "7iegX4"], ["DEFAULT", "bBvAEH"], ["COZY", "4cuYHx"]] as const;
const displays = [["cozy", "Jqj4cZ"], ["compact", "1JNcPS"]] as const;
const roleStyles = [["username", "YEOEi6"], ["dot", "mQaro3"], ["hidden", "Ji2EVJ"]] as const;
const ranges = [["no-limit", "D5Fma9"], ["standard", "ldcGIH"]] as const;

function useAppearanceItems(): MenuEntry[] {
  const theme = useSyncExternalStore(subscribeAppearance, getThemeChoice);
  const forced = useSyncExternalStore(subscribeAppearance, getForcedColors) === "enabled";
  const legacy = useUserSetting(() => setting("textAndImages", "useLegacyChatInput") === true);
  const markdown = useUserSetting(() => setting("textAndImages", "useRichChatInput") !== false);
  const available = useStickyMediaAvailable();
  const sticky = useMediaSettings((s) => s.enabled);
  const streaming = useStreamerMode((s) => s.enabled);
  const items: MenuEntry[] = [{ type: "group", items: radios(themes, theme, selectTheme, forced) }];
  if (!legacy) items.push({ type: "group", label: t("Ob7VMB"), items: [{ type: "checkbox", id: "preview-markdown-toggle", label: t("sHJ9wZ"),
    checked: markdown, action: () => saveSetting(["textAndImages", "useRichChatInput"], !markdown) }] });
  const media: MenuEntry[] = [{ type: "checkbox", id: "streamer-mode-toggle", label: t("p9ZAJZ"), checked: streaming,
    action: () => setStreamerMode({ enabled: !streaming }) }];
  if (available) media.unshift({ type: "checkbox", id: "media-pip-toggle", label: t("U+euTf"), checked: sticky, action: () => setMediaSettings({ enabled: !sticky }) });
  items.push({ type: "group", items: media });
  return items;
}

function Saturation({ focused }: { focused: boolean }) {
  const saturation = useLocalPrefs((s) => s.saturation);
  const slider = useSettledChange(Math.round(saturation * 100), (value) => setLocalPrefs({ saturation: value / 100 }), 150);
  return <MenuVolume focused={focused} label={t("5PWWCY")} max={100} {...slider} />;
}

function useAccessibilityItems(): MenuEntry[] {
  const prefs = useLocalPrefs();
  const reduced = useReducedMotion();
  const compact = useUserSetting(isCompact);
  const density = useUserSetting(() => String(setting("appearance", "uiDensity") ?? "DEFAULT"));
  const hdr = useExperimentBucket(hdrExperiment) === 1;
  const toggle = (id: string, label: MessageKey, checked: boolean, action: () => void): MenuEntry =>
    ({ type: "group", items: [{ type: "checkbox", id, label: t(label), checked, action }] });
  const submenu = (id: string, label: MessageKey, children: MenuEntry[]): MenuEntry =>
    ({ type: "group", items: [{ type: "item", id, label: t(label), children }] });
  const items = [
    toggle("reduced-motion", "b3XBzg", reduced, () => setReducedMotion(!reduced)),
    toggle("high-contrast", "aZlePv", prefs.highContrastMode, () => setLocalPrefs({ highContrastMode: !prefs.highContrastMode })),
    { type: "group", items: [{ type: "control", id: "saturation", control: ({ focused }) => <Saturation focused={focused} /> }] },
    { type: "group", label: t("C/5V0A"), items: radios(densities, density as "DEFAULT", (value) => saveSetting(["appearance", "uiDensity"], value)) },
    { type: "group", label: t("nKRoPv"), items: radios(displays, compact ? "compact" : "cozy", (value) => {
      saveSetting(["textAndImages", "messageDisplayCompact"], value === "compact");
      setLocalPrefs({ messageGroupSpacing: null });
    }) },
  ] satisfies MenuEntry[];
  if (hdr) items.push(submenu("hdr-dynamic-range", "nemtgW", radios(ranges, prefs.hdrDynamicRange, (hdrDynamicRange) => setLocalPrefs({ hdrDynamicRange }))));
  items.push(submenu("role-colors", "uSOPWm", radios(roleStyles, prefs.roleStyle, (roleStyle) => setLocalPrefs({ roleStyle }))),
    toggle("display-name-styles", "2gFUEw", prefs.displayNameStylesEnabled, () => setLocalPrefs({ displayNameStylesEnabled: !prefs.displayNameStylesEnabled })),
    toggle("switch-icons", "S3z+pV", prefs.switchIconsEnabled, () => setLocalPrefs({ switchIconsEnabled: !prefs.switchIconsEnabled })));
  return items;
}

function useVoiceItems(): MenuEntry[] {
  const ptt = useAudio((s) => s.pushToTalk);
  const studio = useAudio((s) => s.inputProfile === "studio");
  return [
    { type: "group", items: radios([["voice", refreshed("cHCEOJ", "L2xy1V")], ["ptt", "Q8gkVL"]] as const, ptt ? "ptt" : "voice", (mode) => setPushToTalk(mode === "ptt"), studio) },
    { type: "group", items: [
      { type: "control", id: "input", control: ({ focused }) => <Volume kind="audioinput" focused={focused} /> },
      { type: "control", id: "output", control: ({ focused }) => <Volume kind="audiooutput" focused={focused} /> },
    ] },
  ];
}

export function SettingsMenu({ close }: { close(): void }) {
  const groups = useSettingsGroups(true);
  const submenus: Record<string, MenuEntry[]> = { appearance: useAppearanceItems(), accessibility: useAccessibilityItems(), "voice-video": useVoiceItems() };
  const items: MenuEntry[] = [{ type: "group", items: [{ type: "item", id: "profiles", label: t("vi7f+q"), icon: UserIcon, action: () => openSettings("profiles") }] }];
  for (const { label, pages } of groups) items.push({ type: "group", label, items: pages.map((page) => ({
    type: "item", id: page.id, label: page.label, icon: page.icon, children: submenus[page.id], action: () => openSettings(page.id),
  })) });
  items.push({ type: "group", items: [{ type: "item", id: "logout", label: t("2jxGer"), icon: DoorExitIcon, color: "danger",
    action: () => openModal((dismiss) => <LogoutModal onClose={dismiss} onLogout={dismiss} />) }] });
  return <ContextMenu aria-label={t("opYYHn")} onClose={close} items={items} />;
}
