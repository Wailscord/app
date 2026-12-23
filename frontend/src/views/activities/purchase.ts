import { getCurrentUserId } from "@/stores/user";
import { isApplicationInTestMode } from "@/stores/testMode";
import { snowflake } from "@/utils/snowflake";
import type { ActivityPayment } from "../billing/activityPayment";
import { pendingSubscription } from "../billing/subscriptionSettlement";
import { appPurchase, storefrontApp } from "../discoverApps/listings";
import { directoryProducts } from "../discoverApps/storeData";
import { appSelection, prepareAppCheckout } from "../discoverApps/subscription";
import { pendingPurchase } from "../gameProfile/commerce/data";

export interface PurchaseTarget {
  accountId: string;
  application: { id: string; name: string };
  skuId: string;
  testMode: boolean;
}

export type PurchaseOutcome = { outcome: "purchased"; ids: string[] } | { outcome: "subscription" | "canceled" | "failed" };

export async function prepareActivityOrder(target: PurchaseTarget, review: ActivityPayment) {
  const { application: { id, name }, accountId, skuId, testMode } = target;
  const unavailable = () => new Error("Activity product unavailable");
  function check() {
    review.signal.throwIfAborted();
    review.check();
    if (getCurrentUserId() !== accountId || isApplicationInTestMode(id) !== testMode) throw unavailable();
  }
  if (!snowflake(id) || !snowflake(skuId)) throw unavailable();
  check();
  await review.verify();
  check();
  const [app, { items, plans }] = await Promise.all([storefrontApp(id), directoryProducts(id, accountId)]);
  check();
  if (app.name !== name) throw unavailable();
  const item = items.find((row) => row.sku.id === skuId);
  if (item) {
    if (item.state !== "available" || pendingPurchase(id, skuId)) throw unavailable();
    return appPurchase(item.listingId, item.sku);
  }
  const tier = plans.find((row) => row.sku.id === skuId);
  if (!tier || testMode || tier.scope !== "user" || tier.state !== "available" ||
    plans.some((row) => row.group === tier.group && (row.state === "current" || row.state === "upcoming"))) throw unavailable();
  const order = appSelection(tier, accountId);
  if (pendingSubscription({ ...order, guildId: null })) throw unavailable();
  const checkout = await prepareAppCheckout(order, null);
  check();
  if (checkout.active || checkout.applicationName !== name) throw unavailable();
  return checkout;
}
