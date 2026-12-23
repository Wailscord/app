import type { HostingTarget } from "@/stores/actions/billing";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { hostingEnabled } from "@/stores/gameServerAccess";
import { billingGameServers } from "@/stores/ownedGameServers";
import type { HostingMember } from "../billing/hostingManagement";
import type { BoostPlan } from "../guildSpace/boosts/checkoutData";
import { hostingCatalog } from "./catalog";

export async function hostingMembers(session: PrivatePanelSession, targets: HostingTarget[]) {
  const subscriptions = new Map(targets.map((target) => [target.id, target]));
  const members: HostingMember[] = [];
  for (const server of await billingGameServers(session)) {
    const target = server.subscription_id && subscriptions.get(server.subscription_id);
    if (target && target.account === session.account) members.push({ server, target });
  }
  return members;
}

export async function hostingRates(session: PrivatePanelSession, members: HostingMember[], discount: boolean, locale: string, signal: AbortSignal) {
  session.assertCurrent();
  const games = hostingEnabled() ? await hostingCatalog(locale, signal).catch(() => []) : [];
  signal.throwIfAborted();
  session.assertCurrent();
  const groups = members.map(({ server }) => games.find((game) => game.gameId === server.game_id && game.plans.some((plan) => plan.id === server.sku_id)));
  const skus = new Set<string>();
  members.forEach(({ server, target }, index) => {
    skus.add(server.sku_id);
    if (target.renewalId) for (const plan of groups[index]?.plans ?? []) skus.add(plan.id);
  });
  const published = new Map<string, BoostPlan[]>();
  await Promise.all([...skus].map(async (sku) => {
    const plans = await session.request<BoostPlan[]>("GET", `/store/published-listings/skus/${sku}/subscription-plans`, undefined,
      { include_unpublished: ["false"] }).catch(() => undefined);
    if (Array.isArray(plans)) published.set(sku, plans.filter((row) => row?.sku_id === sku && row.interval === 1 && row.interval_count === 1));
  }));
  signal.throwIfAborted();
  session.assertCurrent();
  const prices = new Map<string, number>();
  members.forEach(({ server, target }, index) => {
    const current = published.get(server.sku_id)?.filter((row) => row.id === target.planId);
    if (current?.length !== 1) return;
    const group = groups[index];
    const next = target.renewalId ? group?.plans.flatMap(({ id }) => published.get(id)?.filter((row) => row.id === target.renewalId) ?? []) : current;
    if (next?.length !== 1) return;
    const [plan] = next;
    const option = group?.plans.find((row) => row.id === plan.sku_id && row.currency === target.currency);
    const local = (lane: number) => plan.prices?.[lane]?.country_prices?.prices?.find((row) => row.currency === target.currency)?.amount;
    const base = option?.amount ?? local(0) ?? (plan.currency === target.currency ? plan.price : undefined);
    const nitro = discount ? option?.nitro ?? local(4) : undefined;
    if (base != null && Number.isSafeInteger(base) && base > 0) {
      prices.set(target.id, nitro != null && Number.isSafeInteger(nitro) && nitro > 0 && nitro < base ? nitro : base);
    }
  });
  return prices;
}
