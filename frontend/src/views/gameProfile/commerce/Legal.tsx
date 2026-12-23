import { useEffect, useRef } from "react";
import { Anchor, Checkbox } from "@/components/common";
import { getLocale, t, tx } from "@/i18n";
import { getUserExperimentBucket, useExperimentStore } from "@/stores/experiments";
import { useGameApplicationCommands } from "@/stores/gameApplications";
import { useCountryCode } from "@/stores/user";
import { murmurhash3 } from "@/utils/murmurhash";
import { requiresImmediateDelivery } from "@/views/billing/data";
import type { GameCheckout } from "./data";
import { useCommerceStore } from "./store";

export function useCommerceImmediateDelivery() {
  const country = useCountryCode();
  useExperimentStore((state) => state.v);
  const statutoryRefund = getUserExperimentBucket(murmurhash3("2026-12-eea-uk-immediate-delivery-checkbox")) === 1;
  return { required: requiresImmediateDelivery(country, statutoryRefund), statutoryRefund };
}
const platformNames: Record<string, string> = { desktop: "PC", xbox: "Xbox", playstation: "PlayStation", switch: "Switch", "apple arcade": "Apple Arcade", netflix: "Netflix", "amazon kids+": "Amazon Kids+" };
export function useCommercePlatforms(applicationId: string): string {
  useCommerceStore((state) => state.v);
  const storefront = useCommerceStore.getState().config?.value?.storefronts.find((entry) => entry.application_id === applicationId);
  const excluded = storefront ? storefront.excluded_platforms ?? [] : ["playstation"];
  return excluded.length ? t("5h8p5P", { platforms: new Intl.ListFormat(getLocale()).format(excluded.map((platform) => platformNames[platform] ?? platform)), count: excluded.length }) : "";
}
interface CommercePurchaseLegalProps {
  applicationId: string; applicationName: string; gift: boolean; orbs?: boolean; purchaseButtonText?: string; catalog?: GameCheckout["catalog"]; paymentSourceType?: number;
  busy?: boolean; immediate?: boolean; onImmediate?: (value: boolean) => void;
}
export function GameCommercePurchaseLegal(props: CommercePurchaseLegalProps) {
  return props.catalog ? <PurchaseLegal {...props} linked={false} /> : <GamePurchaseLegal {...props} />;
}
function GamePurchaseLegal(props: CommercePurchaseLegalProps) {
  const commands = useGameApplicationCommands(props.applicationId);
  return <PurchaseLegal {...props} linked={commands.fetched && commands.hasAlreadyLinked} />;
}
function PurchaseLegal({ applicationId, applicationName, gift, orbs = false, purchaseButtonText, catalog, paymentSourceType, busy, immediate = false, onImmediate, linked }: CommercePurchaseLegalProps & { linked: boolean }) {
  const platforms = useCommercePlatforms(applicationId);
  const { required: covered, statutoryRefund } = useCommerceImmediateDelivery();
  const required = covered && !orbs && !!onImmediate;
  const variant = typeof catalog === "object" ? "guildId" in catalog ? "EOOWpo" : "G0nk6B" : catalog ? orbs ? "IP93kX" : gift ? "BkYev7" : "ITY3j6" :
    orbs ? linked ? "5fbNBX" : "cwuBkH" : gift || linked ? "0Zl+Xt" : "OVhTE7";
  const platformInfo = tx("Q0dHYO", { platforms_info: platforms });
  const notice = `${variant}:${platforms}:${required}:${statutoryRefund}`;
  const previousNotice = useRef(notice);
  useEffect(() => {
    if (previousNotice.current === notice) return;
    previousNotice.current = notice; onImmediate?.(false);
  }, [notice, onImmediate]);
  return <div className="gameCommerceLegal">
    {required && <>
      <p>{statutoryRefund ? tx("WW8FQx", { refundPolicyUrl: "https://support.discord.com/hc/en-us/articles/360012668071", $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> }) : t("5dmUS+")}</p>
      <Checkbox checked={immediate} disabled={busy} onChange={onImmediate}>{t("XBtSMa")}</Checkbox>
    </>}
    <p>{tx(variant, {
      applicationName, platformInfo, purchaseButtonText: purchaseButtonText ?? t(orbs ? "wmcDyu" : gift ? "ouo4FK" : "ExD0Ng"),
      paidServicesTermsUrl: "https://discord.com/terms/paid-services-terms", virtualGoodsTermsUrl: "https://discord.com/terms/paid-services-terms#6",
      $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor>,
    })}</p>
    {paymentSourceType === 7 && <p>{t("kj9VLI")}</p>}
    {paymentSourceType === 4 && <p>{t("UYy1/h")}</p>}
  </div>;
}
