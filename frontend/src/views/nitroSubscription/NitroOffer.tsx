import { useEffect, type ReactNode } from "react";
import { Button, Text, Tooltip, type ButtonProps } from "@/components/common";
import { ClockIcon, NitroWheelIcon } from "@/icons";
import { getLocale, t } from "@/i18n";
import { readJSON, writeJSON } from "@/stores/core";
import { useCurrentUser } from "@/stores/user";
import { onReverseTrial } from "@/views/settings/nitroCreditAccess";
import { creditLeft, useNitroCredit } from "./credit";
import { nitroSKU, offerAction, offerBadge, offerEnds, offerTooltip, useAcknowledgeOffer, useNitroOffer } from "./offers";
import "./nitroSubscription.css";

const creditSeen = "NitroCreditPill";
export function NitroOfferBadge({ selected }: { selected: boolean }) {
  const offer = useNitroOffer(), credit = useNitroCredit(), user = useCurrentUser();
  const seen = credit && readJSON(creditSeen, "") === credit.currentId;
  const label = onReverseTrial(user) ? t("raP9dM") : offerBadge(offer) ?? (credit && !seen && creditLeft(credit).toLocaleUpperCase(getLocale()));
  useAcknowledgeOffer(selected, offer);
  useEffect(() => { if (selected && credit) writeJSON(creditSeen, credit.currentId ?? ""); }, [selected, credit]);
  if (!label) return null;
  const tooltip = offerTooltip(offer), badge = <span className="nitroOfferBadge">{tooltip && <ClockIcon size="custom" width={12} height={12} aria-hidden />}
    <Text tag="span" variant="body-xs/semibold" color="none">{label}</Text></span>;
  return tooltip ? <Tooltip text={tooltip} position="right">{badge}</Tooltip> : badge;
}

export function NitroOfferBanner({ children }: { children: ReactNode }) {
  const offer = useNitroOffer();
  if (!offer.trial && !offer.discount) return null;
  return <div className="nitroOfferBanner" data-tier={offer.trial && offer.trial.subscription_trial.sku_id !== nitroSKU ? "basic" : "nitro"}>
    <div><NitroWheelIcon size="md" aria-hidden /><Text tag="span" variant="body-xs/semibold" color="none" className="nitroOfferPill">
      {offer.discount ? t("iiLbvu", { percent: Number(offer.discount.discount.amount) }) : t("IBYG5U")}</Text></div>
    <Text variant="body-md/medium" color="none">{children}</Text>
    <Text variant="body-sm/medium" color="none">{offerEnds(offer)}</Text>
  </div>;
}

export function NitroButton({ children, sku = nitroSKU, short = false, ...props }: ButtonProps & { sku?: string; short?: boolean }) {
  const offer = useNitroOffer();
  return <Button variant="expressive" icon={NitroWheelIcon} {...props}>{offerAction(offer, sku, short) ?? children}</Button>;
}
