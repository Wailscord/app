import { useEffect, useState, type ReactNode } from "react";
import { Notice } from "@/components/common/Notice";
import { useDeadline } from "@/components/common/useDeadline";
import { usePart } from "@/extensions/Part";
import { t } from "@/i18n";
import { NitroWheelIcon } from "@/icons";
import type { DiscountOffer, TrialOffer } from "@/platform/native";
import { pendingPromotion, promotionTier } from "@/stores/actions/giftPromotions";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import {
  DiscoveryContent, OFFER_ENDING_NOTICE, OUTBOUND_PROMO_NOTICE, dismissDiscoveryContent, dismissDiscoveryObject, dismissRecurring, lastDismissedObject,
  useDiscoveryContent, useDismissedWithin,
} from "@/stores/discovery";
import { useLurkingStore } from "@/stores/lurking";
import { useStartupFacts } from "@/stores/startupFacts";
import { useCurrentUser, useUserStore } from "@/stores/user";
import { useUserSettingsStore } from "@/stores/userSettings";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { nitroSKU, offerTooltip, useNitroOffer } from "@/views/nitroSubscription/offers";
import { openSettings } from "@/views/settings/store";

const DAY = 86_400_000;
const PROMOTION_PAUSE = 3 * DAY, OFFER_PAUSE = 7 * DAY;
const shortTrial = "1268347360493174784", quietTrial = "1161363847311785984";
const quiet = (work: Promise<unknown>) => void work.catch(() => undefined);

export function offerNoticeStart({ trial, discount }: { trial?: TrialOffer; discount?: DiscountOffer }): number | undefined {
  const ends = Date.parse((discount ?? trial)?.expires_at ?? "");
  if (Number.isNaN(ends) || !discount && trial?.trial_id === quietTrial) return;
  return ends - (!discount && trial?.trial_id === shortTrial ? 4 : 7) * DAY;
}

export function OfferNotice({ children }: { children: ReactNode }) {
  const allowed = usePart("notices.offers");
  const offer = useNitroOffer(), { trial, discount } = offer;
  const basic = !!trial && trial.subscription_trial.sku_id !== nitroSKU;
  const start = offerNoticeStart(offer), due = start != null && start <= Date.now();
  useDeadline(start != null && !due ? start : Infinity);
  const paused = useDismissedWithin(OFFER_ENDING_NOTICE, OFFER_PAUSE);
  const showBasic = useDiscoveryContent(DiscoveryContent.NAGBAR_NOTICE_PREMIUM_TIER_0_TRIAL_ENDING, basic && due);
  const message = offerTooltip(offer);
  if (!allowed || !due || !message || (basic ? !showBasic : paused)) return children;
  const dismiss = () => quiet(basic ? dismissDiscoveryContent(DiscoveryContent.NAGBAR_NOTICE_PREMIUM_TIER_0_TRIAL_ENDING) : dismissRecurring(OFFER_ENDING_NOTICE));
  return <Notice kind="nitro" color={basic ? "PremiumTier0" : undefined} icon={NitroWheelIcon} message={message} onDismiss={dismiss}
    action={{ text: t(discount ? "zLXssK" : basic ? "mCG023" : "J61px0"), onClick: () => { dismiss(); openNitroPurchase(); } }} />;
}

export function CheckoutRecoveryNotice({ children }: { children: ReactNode }) {
  const allowed = usePart("notices.offers");
  const recovery = useStartupFacts((state) => state.checkoutRecovery), member = !!useCurrentUser()?.premium_type;
  const shown = useDiscoveryContent(DiscoveryContent.CHECKOUT_RECOVERY_NAGBAR, recovery && !member);
  if (!shown || !allowed) return children;
  const dismiss = () => quiet(dismissDiscoveryContent(DiscoveryContent.CHECKOUT_RECOVERY_NAGBAR));
  return <Notice kind="nitro" message={t("O9GI+k")} onDismiss={dismiss} action={{ text: t("Zi69D4"), onClick: () => { dismiss(); openNitroPurchase(); } }} />;
}

function usePendingPromotion(enabled: boolean) {
  const promotions = useStartupFacts((state) => state.promotions), country = useUserStore((state) => state.countryCode);
  const connected = useLurkingStore((state) => state.connected), account = useCurrentUser()?.id;
  const seen = useUserSettingsStore(() => lastDismissedObject(OUTBOUND_PROMO_NOTICE));
  const [found, setFound] = useState<string>();
  useEffect(() => {
    setFound(undefined);
    if (!enabled || !connected || !promotions) return;
    let mounted = true;
    quiet(pendingPromotion(privatePanelSession(() => mounted), promotions, country, seen).then((id) => { if (mounted) setFound(id); }));
    return () => { mounted = false; };
  }, [enabled, connected, promotions, country, seen, account]);
  return found;
}

export function PromotionNotice({ children }: { children: ReactNode }) {
  const allowed = usePart("notices.offers");
  const paused = useDismissedWithin(OUTBOUND_PROMO_NOTICE, PROMOTION_PAUSE), user = useCurrentUser();
  const id = usePendingPromotion(!paused);
  if (paused || !allowed || !id || !user) return children;
  const dismiss = () => quiet(dismissDiscoveryObject(OUTBOUND_PROMO_NOTICE, id));
  return <Notice kind="nitro" icon={NitroWheelIcon} message={t(promotionTier(user) === "free" ? "5JMiOo" : "Pzh+G2")} onDismiss={dismiss}
    action={{ text: t("jVcuVY"), onClick: () => { dismiss(); openSettings("gift-inventory"); } }} />;
}
