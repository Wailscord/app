import { api } from "@/stores/actions/messages";
import { directoryResource } from "@/stores/appDirectory";
import { defineStore, touch } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { useApplicationTestMode } from "@/stores/testMode";
import { snowflake } from "@/utils/snowflake";
import { appListings, storeTestGeneration } from "./listings";
import { planPrice, publishedProducts, type directoryProducts, type DirectoryProduct } from "./storeData";

export const storePreview = directoryResource(async (_locale, applicationId: string, allowAdult: boolean) =>
  publishedProducts(await appListings(applicationId), allowAdult), 50);

export const previewPlan = directoryResource(async (_locale, skuId: string) => {
  if (!snowflake(skuId)) return;
  const plans = await api<Parameters<typeof planPrice>[0][]>("GET", `/store/published-listings/skus/${skuId}/subscription-plans`);
  for (const option of plans) {
    if (option.sku_id !== skuId) continue;
    const plan = planPrice(option);
    if (plan) return plan;
  }
}, 100);

type Badge = Pick<DirectoryProduct, "listingId" | "state" | "plan" | "ownership">;
const initial = () => ({ v: 0, badges: new Map<string, Map<string, Badge>>() });
const useBadges = defineStore(initial);
on(["READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => useBadges.setState(initial(), true));
on<{ application_id?: string }>(["ENTITLEMENT_CREATE", "ENTITLEMENT_UPDATE", "ENTITLEMENT_DELETE"], (grant) => {
  if (grant.application_id && useBadges.getState().badges.delete(grant.application_id)) touch(useBadges);
});
on<{ type?: number }>(["USER_SUBSCRIPTION_CREATE", "USER_SUBSCRIPTION_UPDATE", "USER_SUBSCRIPTION_DELETE"], (sub) => {
  if (sub.type === 3) useBadges.setState(initial(), true);
});

useApplicationTestMode.subscribe((next, prev) => {
  if (next.authorizationGeneration === prev.authorizationGeneration) return;
  const { badges } = useBadges.getState();
  const cleared = prev.applicationId && badges.delete(prev.applicationId);
  if (next.applicationId && badges.delete(next.applicationId) || cleared) touch(useBadges);
});

export function rememberStoreBadges(appId: string, catalog: Awaited<ReturnType<typeof directoryProducts>>) {
  if (catalog.testGeneration !== storeTestGeneration(appId)) return;
  const rows = new Map<string, Badge>();
  for (const group of [catalog.items, catalog.plans]) {
    for (const { sku, listingId, state, plan, ownership } of group) {
      if (ownership || state === "current" || state === "upcoming" || state === "acquired") rows.set(sku.id, { listingId, state, plan, ownership });
    }
  }
  const { badges } = useBadges.getState();
  if (rows.size) badges.set(appId, rows);
  else if (!badges.delete(appId)) return;
  touch(useBadges);
}

export function useStoreBadge(appId: string, skuId?: string) {
  return useBadges((state) => skuId ? state.badges.get(appId)?.get(skuId) : undefined);
}
