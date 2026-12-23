import { useState } from "react";
import { Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { NitroWheelIcon, XSmallIcon } from "@/icons";
import { readJSON, writeJSON } from "@/stores/core";
import { usePremiumReminders } from "@/stores/premiumReminders";
import { openSettings } from "@/views/settings/store";
import { gracePeriodEnd, planTier, SubscriptionStatus, tierNames, type NitroSubscription } from "./model";
import "./expiryNotice.css";

const DAY = 86_400_000, key = "premiumRetentionEmojiPickerNotice";
const unpaid = new Set<number>([SubscriptionStatus.PAST_DUE, SubscriptionStatus.ACCOUNT_HOLD, SubscriptionStatus.BILLING_RETRY]);

export function NitroExpiryNotice({ onClose }: { onClose(): void }) {
  const subscription: NitroSubscription | undefined = usePremiumReminders((state) => state.loaded.subscription);
  const [dismissed, setDismissed] = useState(() => readJSON<string | null>(key, null));
  const tier = subscription && planTier(subscription);
  if (!subscription || !tier || !unpaid.has(subscription.status)) return null;
  const endsAt = subscription.status === SubscriptionStatus.PAST_DUE ? gracePeriodEnd(subscription) :
    new Date(Date.parse(subscription.current_period_start) + 30 * DAY);
  const period = `${subscription.id}:${endsAt.toISOString()}`;
  if (dismissed === period) return null;
  return <div className="nitroExpiry" role="note">
    <NitroWheelIcon size="md" aria-hidden />
    <div><Text variant="body-xs/normal">{tx("bTMjiO", { planName: t(tierNames[tier]), endsAt, $b: (children, id) => <b key={id}>{children}</b> })}</Text>
      <button type="button" className="nameStyleLink wc-focus-ring" onClick={() => { onClose(); openSettings("nitro"); }}>{t("W3aavh")}</button></div>
    <button type="button" className="nitroExpiryClose wc-focus-ring" aria-label={t("WAI6xu")} onClick={() => { writeJSON(key, period); setDismissed(period); }}><XSmallIcon size="md" /></button>
  </div>;
}
