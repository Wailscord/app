import { Anchor, Button, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { NitroWheelIcon, ShopIcon, XSmallIcon } from "@/icons";
import { navigate } from "@/router";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent, useDiscoveryContentDismissed } from "@/stores/discovery";
import { useExperimentBucket } from "@/stores/experiments";
import { useCurrentUser } from "@/stores/user";
import { setting, useUserSetting } from "@/stores/userSettings";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { settingError } from "@/views/settings/prefs";
import { openSettings } from "@/views/settings/store";
import "./profileUpsell.css";

const visibilityText = { PROFILE_VISIBILITY_FRIENDS_ONLY: "0UBDvq", PROFILE_VISIBILITY_FRIENDS_AND_SMALL_GUILDS: "9AvQO/" } as const;

export function ProfileUpsell({ onClose }: { onClose?(): void }) {
  const user = useCurrentUser();
  const visibility = useUserSetting(() => setting("privacy", "profileVisibility"));
  const offer = DiscoveryContent.USER_PROFILE_PREMIUM_AND_SHOP_ENTRY_POINTS, notice = DiscoveryContent.PRIVATE_PROFILE_INLINE_NOTICE;
  const showNotice = useDiscoveryContent(notice, user?.nsfw_allowed === false);
  const dismissed = useDiscoveryContentDismissed(offer);
  const dismissOnNavigation = useExperimentBucket("2026-12-amp-up-your-profile-negative-test") === 1;
  const premium = user?.premium_type === 2;
  const dismiss = () => void dismissDiscoveryContent(showNotice ? notice : offer).catch(settingError);
  const hide = <button type="button" className="up-upsellClose wc-focus-ring" aria-label={t("WAI6xu")} onClick={dismiss}>
    <XSmallIcon size={showNotice ? "sm" : "xs"} color="currentColor" /></button>;
  if (showNotice) {
    const key = typeof visibility === "string" && Object.hasOwn(visibilityText, visibility) ? visibilityText[visibility as keyof typeof visibilityText] : "dqQ7AN";
    return <div className="up-privacyNotice"><Text variant="body-sm/normal">{tx(key, {
      privacySettingsLink: (children, index) => <Anchor key={index} onClick={() => { onClose?.(); openSettings("data-privacy"); }}>{children}</Anchor>,
    })}</Text>{hide}</div>;
  }
  if (!user || dismissed) return null;
  function leave() {
    if (dismissOnNavigation) dismiss();
    onClose?.();
  }
  return <aside className="up-upsell" data-nitro={!premium || undefined} aria-label={t("EIYbj6")}>
    <div><Text variant="body-sm/normal">{t("EIYbj6")}</Text>{hide}</div>
    <div>
      <Button size="small" variant="secondary" icon={NitroWheelIcon} onClick={() => {
        leave();
        if (premium) navigate("/store");
        else openNitroPurchase();
      }}>{t(premium ? "0Q61kF" : "x6rkDp")}</Button>
      <Button size="small" variant="secondary" icon={ShopIcon} onClick={() => { leave(); navigate("/shop"); }}>{t("b2d0N0")}</Button>
    </div>
  </aside>;
}
