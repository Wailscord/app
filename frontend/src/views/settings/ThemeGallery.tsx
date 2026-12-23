import { useId, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { Button, Heading, Text, Tooltip, useEscapeLayer, useRestoreFocus } from "@/components/common";
import { t, tx, useLocale } from "@/i18n";
import { proxied } from "@/platform/native";
import { CircleCheckIcon, NitroWheelIcon, PaintPaletteIcon, RefreshIcon, XSmallIcon } from "@/icons";
import { refreshed } from "@/stores/copyRefresh";
import { useCurrentUser } from "@/stores/user";
import { themeGradient } from "@/utils/clientTheme";
import { MEMORY_LANE, THEME_PRESETS, themePreset, type ThemePreset } from "@/utils/themePresets";
import { navigate } from "@/router";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { NitroOfferBanner } from "@/views/nitroSubscription/NitroOffer";
import { nitroSKU, useNitroOffer } from "@/views/nitroSubscription/offers";
import { closeSettings } from "./store";
import { chooseDeviceMode, getCustomColors, getPreset, getThemeChoice, modeChoice, selectTheme, settingError, subscribeAppearance } from "./prefs";
import { cancelTheme, openThemeGallery, previewTheme, selectPreset, useSavedTheme, useThemeEditor } from "./themeEditor";

const DEFAULTS = [
  { value: "light", key: "K2sFfo", className: "lightIcon" },
  { value: "dark", key: "SMPT1k", className: "ashIcon" },
  { value: "darker", key: "b8Cei3", className: "darkIcon" },
  { value: "midnight", key: "Do4ZJx", className: "onyxIcon" },
  { value: "system", key: "7rOU6j", className: "systemIcon" },
] as const;

type Selection = ReturnType<typeof getThemeChoice> | "custom" | number;

export function useThemeSelection(): Selection {
  const preview = useThemeEditor((s) => s.preview);
  const persisted = useSyncExternalStore(subscribeAppearance, () => getCustomColors() ? "custom" : getPreset()?.id ?? getThemeChoice());
  return preview?.id ?? persisted;
}

export function navigateSwatches(event: KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (!["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const choices = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button[role=radio]"));
  const index = choices.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  event.preventDefault();
  const backward = event.key === "ArrowUp" || event.key === "ArrowLeft";
  const next = event.key === "Home" ? 0 : event.key === "End" ? choices.length - 1 : (index + (backward ? -1 : 1) + choices.length) % choices.length;
  choices[next].focus();
  choices[next].click();
}

interface SwatchProps {
  label: string;
  className: string;
  checked: boolean;
  tabStop: boolean;
  pick(): void;
  background?: string;
  description?: string;
  children?: ReactNode;
}

function Swatch({ label, className, checked, tabStop, pick, background, description, children }: SwatchProps) {
  return <Tooltip text={label}>
    <div className="themeSelectionContainer">
      <button type="button" className={`themeSelection ${className}`} role="radio" aria-checked={checked} aria-label={label}
        aria-describedby={description} tabIndex={tabStop ? 0 : -1} onClick={pick} style={{ background }}>{children}</button>
      {checked && <div className="selectionCircle selectionCircleBorder"><CircleCheckIcon size="md" className="checkmarkCircle" color="var(--brand-500)" /></div>}
    </div>
  </Tooltip>;
}

export function DefaultThemes({ selection }: { selection: Selection }) {
  const active = typeof selection === "number" || selection === "custom" ? "light" : selection;
  return <div className="baseSettingWrapper">
    <Heading variant="heading-sm/semibold" level={3} color="text-default">{t("0EzVst")}</Heading>
    <div className="settingsThemeSwatches" role="radiogroup" aria-label={t("0EzVst")} onKeyDown={navigateSwatches}>
      {DEFAULTS.map(({ value, key, className }) => <Swatch key={value} className={`defaultThemeSelection ${className}`} label={t(key)}
        checked={selection === value} tabStop={active === value} pick={() => { if (selection !== value) selectTheme(value); }}>
        {value === "system" && <RefreshIcon size="md" color="currentColor" />}
      </Swatch>)}
    </div>
  </div>;
}

const lightPresets = THEME_PRESETS.filter((p) => p.theme === "light");
const darkPresets = THEME_PRESETS.filter((p) => p.theme === "darker" && p.id !== 22);

function DevicePalette({ mode }: { mode: "light" | "dark" }) {
  const premium = useCurrentUser()?.premium_type === 2;
  const selected = useSyncExternalStore(subscribeAppearance, () => modeChoice(mode));
  const light = mode === "light";
  const label = t(light ? "NoFvjZ" : "EgvHH/");
  const presets = light ? lightPresets : darkPresets;
  const selectedPreset = typeof selected === "number" ? themePreset(selected) : undefined;
  function option(preset: ThemePreset) {
    return <Swatch key={preset.id} label={t(preset.key)} className={`presetSwatch ${preset.theme}Swatch`}
      background={preset.gradient} checked={selected === preset.id} tabStop={selected === preset.id} pick={() => chooseDeviceMode(mode, preset.id)} />;
  }
  return <div className="baseSettingWrapper deviceThemeChoices">
    <Heading variant="heading-sm/semibold" level={3} color="text-default">{label}</Heading>
    <div className="settingsThemeSwatches" role="radiogroup" aria-label={label} onKeyDown={navigateSwatches}>
      {DEFAULTS.map(({ value, key, className }) => value !== "system" && (value === "light") === light &&
        <Swatch key={value} className={`defaultThemeSelection ${className}`} label={t(key)} checked={selected === value}
          tabStop={selected === value} pick={() => chooseDeviceMode(mode, value)} />)}
      {premium && presets.map(option)}
      {premium && selectedPreset && !presets.includes(selectedPreset) && option(selectedPreset)}
    </div>
  </div>;
}

export function DeviceThemes() {
  return <><DevicePalette mode="light" /><DevicePalette mode="dark" /></>;
}

export function PreviewThemesButton() {
  const premium = useCurrentUser()?.premium_type === 2;
  return premium ? <Button className="previewThemesButton" variant="secondary" size="small" onClick={() => openThemeGallery()}>{t("E+COuA")}</Button> : null;
}

function CustomSwatch({ selection, description }: { selection: Selection; description?: string }) {
  const user = useCurrentUser();
  const saved = useSavedTheme((s) => s.account === user?.id ? s.value : undefined);
  const background = useSyncExternalStore(subscribeAppearance, () => {
    const current = getCustomColors() ?? saved;
    return current ? themeGradient(current) : undefined;
  });
  return <Swatch label={t(refreshed("KSBBpC", "sfGJHO"))} className="customThemeEntry" description={description}
    checked={selection === "custom"} tabStop={typeof selection !== "number"} background={background} pick={() => previewTheme()}>
    <PaintPaletteIcon size="md" />
  </Swatch>;
}

function CustomThemeInvite() {
  return <div className="customThemeInvite">
    <Text variant="body-md/semibold" color="text-strong">{t("XP4jzJ")}</Text>
    <Text variant="body-sm/medium" color="text-muted">{t("MJYvmG")}</Text>
    <Button size="small" variant="secondary" fullWidth onClick={() => previewTheme()}>{t("eGxkmm")}</Button>
  </div>;
}

const themeArt = "https://cdn.discordapp.com/assets/content/568728735ebc2ee3eb3a7ab29d37c1f698f413d29cee50f9a19ed2d2eefea27f.svg";
export function CustomThemeBanner() {
  const locale = useLocale();
  return <div className="customThemeBanner">
    <img alt="" src={proxied(themeArt)} />
    <div><Heading variant="heading-lg/semibold" level={3} color="text-strong">{locale.startsWith("en") ? tx("f/cLEi") : t("CARxAC")}</Heading>
      <Text variant="body-sm/normal">{t("nla4RG")}</Text></div>
    <Button onClick={() => previewTheme()}>{t("uw9zI7")}</Button>
  </div>;
}

export function ColorThemes({ selection, gallery = false }: { selection: Selection; gallery?: boolean }) {
  const premium = useCurrentUser()?.premium_type === 2;
  const description = useId();
  const [progress, setProgress] = useState(-1);
  const showMemoryLane = selection === MEMORY_LANE.id || (gallery && progress === THEME_PRESETS.length - 1);
  function option(preset: ThemePreset, index: number) {
    const checked = selection === preset.id;
    return <Swatch key={preset.id} label={t(preset.key)} className={`presetSwatch ${preset.theme}Swatch`} background={preset.gradient}
      description={!gallery && !premium ? description : undefined} checked={checked} tabStop={checked} pick={() => {
        if (checked) return;
        if (gallery) setProgress((last) => index > last && index !== 0 ? last + 1 : 0);
        void selectPreset(preset).catch(settingError);
      }} />;
  }
  const { trial } = useNitroOffer(), trying = gallery && !premium && trial?.subscription_trial.sku_id === nitroSKU;
  return <div className={`baseSettingWrapper colorThemeGroup${premium ? "" : " previewOnly"}`}>
    <div className="colorThemeHeading">
      <div>
        <Heading variant="heading-sm/semibold" level={3} color="text-default">{t("hjV0fZ")} <NitroWheelIcon size="xs" /></Heading>
        <Text variant="body-sm/normal" color="text-subtle">{premium ? t(gallery ? "dqDFwe" : "np0X/u") : tx(gallery ? "G8yQXi" : "DWIjJ/", {
          $link: (label, key) => <button key={key} type="button" className="anchor anchorUnderlineOnHover" onClick={openNitroPurchase}>{label}</button>,
        })}</Text>
      </div>
      {!gallery && !premium && <div className="colorThemeActions">
        <Button size="small" variant="secondary" onClick={() => openThemeGallery()}>{t("E+COuA")}</Button>
        <Button size="small" icon={NitroWheelIcon} onClick={openNitroPurchase}>{t("mr4K7D")}</Button>
      </div>}
    </div>
    {trying && <NitroOfferBanner>{tx("5KMAnK", { $link: (label, key) => <button key={key} type="button" onClick={() => { cancelTheme(); closeSettings(); navigate("/store"); }}>{label}</button> })}</NitroOfferBanner>}
    {!gallery && <span hidden id={description}>{t("JIZSqz")}</span>}
    <div className="settingsThemeSwatches" role="radiogroup" aria-label={t("hjV0fZ")} onKeyDown={navigateSwatches}>
      <CustomSwatch selection={selection} description={!gallery ? description : undefined} />
      {THEME_PRESETS.map(option)}
      {showMemoryLane && option(MEMORY_LANE, 0)}
    </div>
  </div>;
}

export function ThemeGallery() {
  const premium = useCurrentUser()?.premium_type === 2;
  const selection = useThemeSelection();
  useEscapeLayer(() => cancelTheme());
  useRestoreFocus();
  return <aside className="customThemePanel themeGallery" data-app-right-panel aria-label={t("xSR+a/")}>
    <div className="customThemeHeading">
      <Heading variant="heading-lg/semibold" color="text-strong">{t("xSR+a/")}</Heading>
      <Button size="small" variant="icon-only" icon={XSmallIcon} aria-label={t("ti7FrI")} onClick={() => cancelTheme(false)} />
    </div>
    <CustomThemeInvite />
    <div className="customThemeBody scroller-thin">
      {premium && <DefaultThemes selection={selection} />}
      <ColorThemes selection={selection} gallery />
    </div>
    <footer className="themeUpsell">
      {!premium && <Button icon={NitroWheelIcon} fullWidth onClick={openNitroPurchase}>{t("mr4K7D")}</Button>}
      <Button variant="secondary" fullWidth onClick={() => cancelTheme()}>{t(premium ? "Olc2K3" : "dqH+qr")}</Button>
    </footer>
  </aside>;
}
