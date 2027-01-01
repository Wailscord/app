import { useEffect, useState, type ReactNode } from "react";
import { Button, Text } from "@/components/common";
import { t } from "@/i18n";
import { subscriptionInventory } from "@/stores/actions/billing";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { useNitroActions } from "./actions";
import { useSquadContinuation } from "./CancelFlow";
import { churnOffer, loadNitroMembership, type NitroMembership, type UserDiscountOffer } from "./data";
import { isCanceled, SubscriptionStatus, type NitroSubscription } from "./model";

const squadOffer = "1565485890367913984";

function Actions({ session, membership, offer, invite, refresh, onOfferApplied }: {
  session: PrivatePanelSession; membership: NitroMembership; offer: UserDiscountOffer | null; invite: ReactNode; refresh(): void; onOfferApplied(applied: boolean): void;
}) {
  const actions = useNitroActions(session, membership, refresh);
  const continuing = useSquadContinuation(), canceled = isCanceled(membership.subscription);
  const percent = offer?.discount.amount, eligible = continuing && offer?.discount_id === squadOffer;
  const claimed = continuing && offer?.applied_at != null &&
    (canceled || membership.subscription.status === SubscriptionStatus.ACTIVE && membership.subscription.renewal_mutations != null);
  useEffect(() => { onOfferApplied(claimed); }, [claimed, onOfferApplied]);
  return <>
    {canceled && !continuing || claimed ? <Button variant="expressive" submitting={actions.busy} disabled={claimed} onClick={actions.resubscribe}>{t("EFTJMQ")}</Button> :
      <div className="squadActions">{invite}
        {canceled && eligible ? <Button fullWidth variant="secondary" onClick={actions.claimDiscount}>{t("eZa6K/", { percent })}</Button> :
          <Button fullWidth variant="secondary" disabled={canceled} onClick={actions.cancel}>{eligible ? t("JsnZTi", { percent }) : t("oO0EYw")}</Button>}</div>}
    {actions.error && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{actions.error}</Text>}
    {actions.dialog}
  </>;
}

export function SquadPlanActions({ session, planId, invite, refresh, onOfferApplied }: { session: PrivatePanelSession; planId: string; invite: ReactNode; refresh(): void; onOfferApplied(applied: boolean): void }) {
  const [membership, setMembership] = useState<NitroMembership>();
  const [offer, setOffer] = useState<UserDiscountOffer | null>(null);
  const continuing = useSquadContinuation();
  useEffect(() => {
    let active = true;
    const load = async () => {
      const subscription = (await subscriptionInventory(session)).find((row) => row.id === planId);
      if (!subscription) return;
      const [plan, discount] = await Promise.all([loadNitroMembership(session, subscription as NitroSubscription), continuing ? churnOffer(session) : null]);
      if (active) { setOffer(discount); setMembership(plan); }
    };
    load().catch(() => {});
    return () => { active = false; };
  }, [session, planId, continuing]);
  return membership ? <Actions session={session} membership={membership} offer={offer} invite={invite} refresh={refresh} onOfferApplied={onOfferApplied} /> : invite;
}
