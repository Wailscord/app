import { useState, type ReactNode } from "react";
import { Button, ConfirmModal, Heading, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { NitroWheelIcon } from "@/icons";
import { navigate } from "@/router";
import { useCurrentUser } from "@/stores/user";
import { shopImage } from "@/stores/actions/shop";
import { useStartupFacts } from "@/stores/startupFacts";
import { assetURL } from "@/utils/cdn";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { openBadgeDirectory } from "@/views/profile/badges/AccountBadges";
import { helpLink } from "./DataUsage";
import { getEffectiveTheme } from "./prefs";
import { ProfileSection } from "./ProfileSection";
import { closeSettings } from "./store";
import "./profileUpsells.css";

function leave(path: string) {
  closeSettings();
  navigate(path);
}

export function useShopExit(unsaved: boolean) {
  const [leaving, setLeaving] = useState<string>();
  function shop(id?: string) {
    const path = id ? `/shop#itemSkuId=${id}` : "/shop";
    if (unsaved) setLeaving(path);
    else leave(path);
  }
  const confirm = leaving && <ConfirmModal title={t("pvRCSu")} variant="danger" confirmText={t("6GQDFu")} onConfirm={() => leave(leaving)}
    onClose={() => setLeaving(undefined)}>{t("DRi46S")}</ConfirmModal>;
  return { shop, confirm };
}

const PROFILE_SETTINGS = "2";
export function ShopBanner({ unsaved }: { unsaved: boolean }) {
  const { shop, confirm } = useShopExit(unsaved);
  const marketing = useStartupFacts((state) => state.shopMarketing)?.marketings?.[PROFILE_SETTINGS];
  const background = shopImage(marketing?.asset) ?? assetURL("30e2c68819facd98.png"), art = marketing ? shopImage(marketing.popout_asset) : assetURL("c6d55507d7473057.png");
  const color = marketing?.revert_text_color ? "text-overlay-dark" : "text-strong";
  return <div className="profileShopBanner theme-dark" style={{ backgroundImage: `url("${background}")` }}>
    {art && <span aria-hidden><img src={art} alt="" /></span>}
    <div><Heading variant="heading-lg/semibold" color={color}>{marketing ? marketing.title : t("QZVVBh")}</Heading>
      <Text variant="body-sm/normal" color={color}>{marketing ? marketing.body : t("sajmAq")}</Text></div>
    <Button variant="overlay-primary" onClick={() => shop()}>{t("fYfGgK")}</Button>
    {confirm}
  </div>;
}

export function ServerProfileHelp() {
  return <Text variant="body-sm/normal">{tx("/PTB2E", { $link: helpLink, helpCenterLink: "4409388345495" })}</Text>;
}

export function NoServers() {
  return <div className="profileNoServers">
    <img src={assetURL("b3b15f93f9f43174.svg")} alt="" />
    <Heading variant="heading-lg/semibold">{t("Z1OZCV")}</Heading>
    <Text>{t("ZSt4Tt")}</Text>
    <Button onClick={() => leave("/discovery/servers")}>{t("jQ3pqt")}</Button>
  </div>;
}

export function BadgesSetting() {
  return <ProfileSection title={t("l6w3Vj")} description={t("joHqdj")}>
    <Button size="small" onClick={() => openBadgeDirectory()}>{t("wRraFx")}</Button>
  </ProfileSection>;
}

export function ServerProfileGate({ locked, children }: { locked: boolean; children: ReactNode }) {
  const premium = !!useCurrentUser()?.premium_type;
  if (!locked) return children;
  return <div className="serverProfileGate">
    <div className="serverProfileLocked" inert>{children}</div>
    <div className="serverProfileOffer">
      <img src={assetURL(getEffectiveTheme() === "light" ? "a98f1410707fafea.png" : "b25da78aa7949feb.png")} alt={t("LHFZQy")} />
      <div>
        <Text variant="body-lg/semibold" color="text-overlay-light">{t("dMaDFX")}</Text>
        <Text variant="body-sm/normal" color="text-overlay-light">{t("F7sgFH")}</Text>
        <Button variant="success" icon={NitroWheelIcon} onClick={openNitroPurchase}>{t(premium ? "AfRWI8" : "nkdUym")}</Button>
      </div>
    </div>
  </div>;
}
