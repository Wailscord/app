import { useEffect, useState, type RefObject } from "react";
import { Button } from "@/components/common";
import { DiscoveryCoachmark } from "@/components/common/DiscoveryCoachmark";
import { t } from "@/i18n";
import { GiftIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { fetchGiftingBadge, type GiftingBadge } from "@/stores/actions/giftExtras";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent, useDiscoveryContentDismissed } from "@/stores/discovery";
import { HAD_PREMIUM } from "@/stores/premiumReminders";
import { useCurrentUser } from "@/stores/user";
import { openUserProfileModal } from "@/views/profile/UserProfileModal";
import { settingError } from "@/views/settings/prefs";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";

const tip = DiscoveryContent.NEW_GIFTING_BADGES_COACHMARK;
const art = "https://cdn.discordapp.com/assets/content/6c3ba62d914abaf06acb2e664bd0515aaf49ab966e671dcd013678208b3d7d58.png";

function useGiftingBadge(enabled: boolean): GiftingBadge | undefined {
  const [badge, setBadge] = useState<GiftingBadge>();
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    fetchGiftingBadge(privatePanelSession(() => active)).then((value) => { if (active) setBadge(value); }, () => {});
    return () => { active = false; };
  }, [enabled]);
  return enabled ? badge : undefined;
}

export function GiftingBadgeTip({ target, openGift }: { target: RefObject<HTMLElement | null>; openGift(): void }) {
  const user = useCurrentUser(), hidden = useStreamerMode(hidePersonalInformation);
  const dismissed = useDiscoveryContentDismissed(tip);
  const badge = useGiftingBadge(!dismissed && !hidden && ((user?.purchased_flags ?? 0) & HAD_PREMIUM) !== 0);
  const shown = useDiscoveryContent(tip, !!badge);
  if (!badge || !user) return null;
  const { current, count } = badge;
  const close = () => void dismissDiscoveryContent(tip).catch(settingError);
  const image = current ? current.icon : art;
  return <DiscoveryCoachmark shown={shown} target={target} position="top" onClose={close} graphic={image && <img src={proxied(image)} alt="" />}
    title={current ? t("a+jfuy", { tierName: current.name }) : t("Q2RQka")} body={current ? t("QxRA6w", { giftCount: count }) : t("3EQnkg")}
    actions={current ? <Button size="small" onClick={() => { close(); openUserProfileModal(user.id); }}>{t("RzWDqY")}</Button> :
      <Button size="small" icon={GiftIcon} onClick={() => { close(); openGift(); }}>{t("DZnomS")}</Button>} />;
}
