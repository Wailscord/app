import { useEffect, useRef, useState, type RefObject } from "react";
import { Button, FormTitle, Heading, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t, tx } from "@/i18n";
import { DiceIcon, NitroWheelIcon } from "@/icons";
import { proxied } from "@/platform/native";
import type { ProfileChanges } from "@/stores/actions/account";
import { fetchShopProduct } from "@/stores/actions/shop";
import { useCurrentUser } from "@/stores/user";
import { avatarDecorationURL } from "@/utils/cdn";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { openProfileUpsell } from "@/views/nitroSubscription/upsells";
import { NitroButton } from "@/views/nitroSubscription/NitroOffer";
import { nitroSKU, useNitroOffer } from "@/views/nitroSubscription/offers";
import { shuffledPreset, type NitroPreset } from "./nitroPresets";
import { ProfileColorSettings } from "./ProfileColorSettings";
import { ProfileImagePicker } from "./ProfileImagePicker";
import { ProfilePreview, type PreviewProfile } from "./ProfilePreview";
import { readProfileImage } from "./profileAsset";
import "./profileUpsells.css";

type TrialLook = Pick<ProfileChanges, "avatar" | "banner" | "themeColors" | "displayNameStyles">;

function Offer({ again }: { again?: { hidden: boolean; show(): void } }) {
  const premium = !!useCurrentUser()?.premium_type;
  if (again?.hidden) return null;
  return <div className="profileNitroOffer" data-floating={!!again}>
    <Text variant="body-md/medium" color="text-strong">{tx("TmfgI2", { $link: (children, key) =>
      <button key={key} type="button" className="nameStyleLink wc-focus-ring" onClick={openProfileUpsell}>{children}</button> })}</Text>
    {again ? <Button icon={NitroWheelIcon} variant="secondary" onClick={again.show}>{t("uw9zI7")}</Button> :
      <NitroButton onClick={openNitroPurchase}>{t(premium ? "AfRWI8" : "pj0XBN")}</NitroButton>}
  </div>;
}

function useDecoration(sku: string | undefined, animate: boolean) {
  const [assets, setAssets] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!sku || assets[sku]) return;
    let active = true;
    void fetchShopProduct(sku).then(({ items }) => {
      const asset = items?.find((item) => item.type === 0)?.asset;
      if (active && asset) setAssets((all) => ({ ...all, [sku]: asset }));
    }, () => {});
    return () => { active = false; };
  }, [sku, assets]);
  return sku && assets[sku] ? avatarDecorationURL(assets[sku], 96, animate) : undefined;
}

async function presetBanner(url: string) {
  const src = proxied(url);
  if (!src) return;
  const response = await fetch(src, { credentials: "omit" });
  if (!response.ok) return;
  return readProfileImage(new File([await response.blob()], "banner.gif", { type: "image/gif" }));
}

function useCarryOver(look: TrialLook, preset: NitroPreset, keep: (changes: ProfileChanges) => void) {
  const latest = useRef({ look, preset, keep });
  latest.current = { look, preset, keep };
  const nitro = useCurrentUser()?.premium_type === 2;
  const started = useRef(nitro);
  useEffect(() => {
    if (!nitro || started.current) return;
    started.current = true;
    const { look, preset, keep } = latest.current;
    keep({ themeColors: look.themeColors ?? preset.theme, displayNameStyles: preset.style, ...(look.avatar && { avatar: look.avatar }), ...(look.banner && { banner: look.banner }) });
    if (!look.banner) void presetBanner(preset.banner).then((banner) => { if (banner) latest.current.keep({ banner }); }, () => {});
  }, [nitro]);
}

function useOnScreen(target: RefObject<HTMLElement | null>, threshold: number) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!target.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold });
    observer.observe(target.current);
    return () => observer.disconnect();
  }, [target, threshold]);
  return visible;
}

export function TryNitro({ profile, quiet, canAnimate, openStyles, keep, onOpenChange }: {
  profile: PreviewProfile; quiet: boolean; canAnimate: boolean; openStyles(): void; keep(changes: ProfileChanges): void; onOpenChange(open: boolean): void;
}) {
  const [preset, setPreset] = useState(() => shuffledPreset());
  const [look, setLook] = useState<TrialLook>({});
  const reduced = useReducedMotion();
  const section = useRef<HTMLElement>(null);
  const visible = useOnScreen(section, 0.25);
  const decoration = useDecoration(preset.decoration, !reduced);
  useCarryOver(look, preset, keep);
  const { trial } = useNitroOffer();
  const nitro = useCurrentUser()?.premium_type === 2;
  if (nitro) return null;
  const theme = look.themeColors ?? preset.theme;
  const shown: PreviewProfile = { ...profile, avatar: look.avatar ?? profile.avatar, banner: look.banner ?? proxied(reduced ? preset.still : preset.banner), themeColors: theme,
    bannerAlt: look.banner ? undefined : t(preset.alt), accent: theme[0], styles: preset.style, decoration: decoration ?? profile.decoration };
  const change = (changes: TrialLook) => setLook((current) => ({ ...current, ...changes }));
  const shuffle = () => { setPreset(shuffledPreset(preset)); setLook({}); };
  return <>
    <section ref={section} className="tryNitro">
      <div className="tryNitroLayout">
        <div className="tryNitroForm">
          <div><Heading variant="heading-xl/semibold">{t("2zGdAW")}</Heading><Text variant="body-sm/normal">{t("xeEC20")}</Text></div>
          <ProfileColorSettings server={false} nitro disabled={false} accent={null} theme={look.themeColors ?? null} inherited={preset.theme} palette={preset.theme}
            onOpenChange={onOpenChange} edit={({ themeColors }) => change({ themeColors })} />
          <div className="settingsNameStyle"><FormTitle>{t("Vgdusv")}</FormTitle>
            <ProfileImagePicker field="banner" disabled={false} canAnimate hasImage={!!look.banner} onChange={(banner) => change({ banner })} /></div>
          {!canAnimate && <div className="settingsNameStyle"><FormTitle>{t("vtFfPX")}</FormTitle>
            <ProfileImagePicker field="avatar" label={t("7z0D1c")} disabled={false} canAnimate hasImage={false} onChange={(avatar) => change({ avatar })} /></div>}
          <div className="settingsNameStyle"><FormTitle>{t("86GtGH")}</FormTitle>
            <div className="settingsNameStyleActions"><Button size="small" onClick={openStyles}>{t("vJqrIg")}</Button></div></div>
          {trial?.subscription_trial.sku_id !== nitroSKU && <Text variant="body-sm/normal">{t("smo74/")}</Text>}
        </div>
        <div className="tryNitroPreview">
          <Text variant="body-md/medium" className="tryNitroTitle"><NitroWheelIcon size="md" />{t("gMlDNd")}</Text>
          <button type="button" className="tryNitroPreset wc-focus-ring" aria-label={`${t(preset.name)}: ${t("44yJxh")}`} onClick={shuffle}
            style={{ backgroundImage: `url("${proxied(preset.header)}")` }}><DiceIcon size="md" /><Text tag="span" variant="body-sm/semibold" color="none">{t(preset.name)}</Text></button>
          <ProfilePreview profile={shown} compact />
        </div>
      </div>
      <Offer />
    </section>
    <Offer again={{ hidden: visible || quiet, show: () => section.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" }) }} />
  </>;
}
