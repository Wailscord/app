import { useEffect, useState } from "react";
import { Button, Heading, Text, Tooltip, useEscapeLayer, useRestoreFocus } from "@/components/common";
import { t } from "@/i18n";
import { AppService, isMock } from "@/platform/native";
import { isAndroid } from "@/platform/phone";
import { CircleCheckIcon, NitroWheelIcon, XSmallIcon } from "@/icons";
import { useCurrentUser } from "@/stores/user";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { drawAppIcon } from "./drawAppIcon";
import { APP_ICONS, appIconImage, closeIconPreview, DEFAULT_ICON, openIconPreview, selectAppIcon, shownIcon, useAppIcon, type AppIcon } from "./inAppIcons";
import { navigateSwatches } from "./ThemeGallery";
import { Category } from "./ui";
import "./appIcon.css";

const usePremium = () => useCurrentUser()?.premium_type === 2;
const iconHint = () => isAndroid ? t("IgENJo") : "Change the Wailscord icon, only with Nitro.";
const pirate = ["EgWTY+", "umBn5f", "dG1wD1", "SesI4S", "RnMLvl"] as const;

function IconChoice({ icon, selected, disabled, size }: { icon: AppIcon; selected: boolean; disabled: boolean; size: number }) {
  const [name, setName] = useState(icon.name);
  const label = name === "Wailscord" || name === "Blurple" ? name : t(name);
  return <Tooltip text={label}>
    <div className="appIconChoice" style={{ width: size, height: size }}
      onMouseEnter={icon.id === "PirateIcon" ? () => setName(pirate[Math.floor(Math.random() * pirate.length)]) : undefined}>
      <button type="button" role="radio" aria-label={label} aria-checked={selected} aria-disabled={disabled || undefined}
        tabIndex={selected ? 0 : -1} onClick={() => { if (!selected && !disabled) selectAppIcon(icon.id); }}>
        <img src={appIconImage(icon)} width={size} alt="" draggable={false} />
      </button>
      {selected && <div className="selectionCircle selectionCircleBorder"><CircleCheckIcon size="md" className="checkmarkCircle" color="var(--brand-500)" /></div>}
    </div>
  </Tooltip>;
}

function IconPicker({ size, locked }: { size: number; locked: boolean }) {
  const premium = usePremium();
  const selected = useAppIcon((state) => shownIcon(state, premium).id);
  return <div className="appIconPicker" role="radiogroup" aria-label={t("gnwxvT")} onKeyDown={navigateSwatches}>
    {APP_ICONS.map((icon) => <IconChoice key={icon.id} icon={icon} size={size} selected={icon.id === selected}
      disabled={locked && icon.id !== DEFAULT_ICON} />)}
  </div>;
}

export function AppIconCategory() {
  const premium = usePremium();
  return <Category id="in-app-icon" title={t("RPh2ou")} subtitle={iconHint()} badge={<div className="appIconActions">
    <Button size="small" variant="secondary" onClick={openIconPreview}>{t("6acvnZ")}</Button>
    {!premium && <Button size="small" icon={NitroWheelIcon} onClick={openNitroPurchase}>{t("mr4K7D")}</Button>}
  </div>}>
    <IconPicker size={48} locked={!premium} />
  </Category>;
}

function IconPreview() {
  const premium = usePremium();
  useEscapeLayer(() => closeIconPreview(true));
  useRestoreFocus();
  return <aside className="customThemePanel appIconPanel" data-app-right-panel aria-label={t("hb/wE0")}>
    <div className="customThemeHeading">
      <Heading variant="heading-lg/semibold" color="text-strong">{t("hb/wE0")}</Heading><NitroWheelIcon size="sm" />
      <Button size="small" variant="icon-only" icon={XSmallIcon} aria-label={t("cpT0Cq")} onClick={() => closeIconPreview()} />
    </div>
    <div className="customThemeBody scroller-thin">
      <Text variant="body-sm/normal" color="text-subtle">{iconHint()}</Text>
      <IconPicker size={60} locked={false} />
    </div>
    <footer className="themeUpsell">
      {!premium && <Button icon={NitroWheelIcon} fullWidth onClick={openNitroPurchase}>{t("mr4K7D")}</Button>}
      <Button variant="secondary" fullWidth onClick={() => closeIconPreview(true)}>{t(premium ? "Olc2K3" : "dqH+qr")}</Button>
    </footer>
  </aside>;
}

export function AppIconPreview() {
  return useAppIcon((state) => state.open) && <IconPreview />;
}

export function useNativeAppIcon(): void {
  const user = useCurrentUser();
  const saved = useAppIcon((state) => state.saved);
  const signedIn = user != null, premium = user?.premium_type === 2;
  useEffect(() => {
    if (!signedIn || isAndroid || isMock) return;
    const icon = APP_ICONS.find(({ id }) => premium && id === saved);
    const controller = new AbortController();
    async function apply() {
      const image = icon?.file ? await drawAppIcon(appIconImage(icon), controller.signal) : null;
      if (!controller.signal.aborted) await AppService.setAppIcon(image);
    }
    apply().catch((error: unknown) => {
      if (!controller.signal.aborted) console.error("[app] setAppIcon failed", error);
    });
    return () => controller.abort();
  }, [signedIn, premium, saved]);
}

export function useHomeIcon(): AppIcon | null {
  const premium = usePremium();
  const icon = useAppIcon((state) => shownIcon(state, premium));
  return icon.id === DEFAULT_ICON ? null : icon;
}
