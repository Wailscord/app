import { t } from "@/i18n";
import { api } from "@/stores/actions/messages";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { snowflake } from "@/utils/snowflake";
import { purchaseFields, type PaymentSource } from "../billing/data";
import { prepareSavedPayment } from "../billing/provider";
import type { ListingGroup, RoleListing, RoleSubscription } from "../roleSubscriptions/data";

export interface RoleMembership { subscription: RoleSubscription & { created_at?: string }; group: ListingGroup & { guild_id: string }; listing: RoleListing }

const path = (id: string) => `/users/@me/billing/subscriptions/${id}`;

export function roleMemberships<S extends { type: number; status: number }>(subscriptions: readonly S[]) {
  return subscriptions.filter((subscription) => subscription.type === 2 && subscription.status !== 4);
}

export async function loadRoleMembership(session: PrivatePanelSession, subscription: RoleMembership["subscription"]): Promise<RoleMembership | undefined> {
  const planId = subscription.items[0]?.plan_id;
  if (subscription.items.length !== 1 || !snowflake(planId)) return;
  const group = await session.request<RoleMembership["group"]>("GET", `/subscription-plans/${planId}/guild-role-subscription-group-listing`);
  const listing = group.subscription_listings.find((tier) => tier.subscription_plans.some((plan) => plan.id === planId));
  return listing && { subscription, group, listing };
}

export async function cancelRoleMembership(session: PrivatePanelSession, { subscription }: RoleMembership) {
  session.assertCurrent();
  await api("DELETE", path(subscription.id));
}

async function update(session: PrivatePanelSession, { subscription, listing }: RoleMembership, change: Record<string, unknown>) {
  const amount = listing.subscription_plans.find((plan) => plan.id === subscription.items[0].plan_id)?.price;
  if (amount === undefined) throw new Error(t("teWe5G"));
  const { currency } = subscription;
  const updated = await api<RoleSubscription>("PATCH", path(subscription.id), { payment_source_token: null, ...change, ...purchaseFields(),
    expected_invoice_price: { amount: 0, currency }, expected_renewal_price: { amount, currency } }, undefined, undefined, undefined, session.assertCurrent);
  session.assertCurrent();
  return updated;
}

export const restartRoleMembership = (session: PrivatePanelSession, membership: RoleMembership) => update(session, membership, { status: 1 });

export async function changeRolePayment(session: PrivatePanelSession, membership: RoleMembership, source: PaymentSource) {
  const payment = await prepareSavedPayment(null, session.account, source, true, session.assertCurrent);
  return update(session, membership, { payment_source_id: source.id, ...payment });
}
