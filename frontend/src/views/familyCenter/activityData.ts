import { boostPlanIds, boostPlanSKU } from "@/views/guildSpace/boosts/policy";
import type { ActivityType, FamilyAction, FamilyActivity, FamilyGift, FamilyInvoice, FamilyPrice } from "./types";

export function familyInvoiceItem({ invoice_items: items }: FamilyInvoice) {
  if (items.length < 2) return items[0];
  const totals = new Map<string | undefined, number>();
  for (const item of items) {
    const id = item.subscription_plan_id ?? item.sku_id;
    totals.set(id, (totals.get(id) ?? 0) + (item.amount ?? 0));
  }
  let best = items[0], largest = 0;
  for (const item of items) {
    const plan = item.subscription_plan_id;
    const net = totals.get(plan ?? item.sku_id) ?? 0;
    if (net <= 0) continue;
    if (plan && boostPlanSKU(plan) && !boostPlanIds[plan]) return item;
    if (net > largest) { best = item; largest = net; }
  }
  return best;
}

export function familyGiftValue(gifts?: FamilyGift[]): FamilyPrice | undefined {
  let total: FamilyPrice | undefined;
  for (const { price } of gifts ?? []) {
    if (!price) continue;
    if (total && total.currency !== price.currency) return;
    if (total) total.amount += price.amount;
    else total = { ...price };
  }
  return total;
}

function mergeById<T>(before: T[] | undefined, page: T[] | undefined, key: (entry: T) => string) {
  if (!page?.length && (before?.length ?? 0) < 2) return before;
  const values = new Map<string, T>();
  for (const entry of before ?? []) values.set(key(entry), entry);
  for (const entry of page ?? []) values.set(key(entry), entry);
  return [...values.values()];
}

export function groupFamilyActions(actions: FamilyAction[]) {
  const groups = new Map<ActivityType, FamilyAction[]>();
  for (const action of actions) {
    const match = groups.get(action.display_type);
    if (match) match.push(action);
    else groups.set(action.display_type, [action]);
  }
  return groups;
}

export function mergeFamilyActivity(log: FamilyActivity, page?: FamilyActivity): FamilyActivity {
  const events = new Map<ActivityType, Set<string>>();
  const actions: FamilyAction[] = [];
  function add(row: FamilyAction) {
    let ids = events.get(row.display_type);
    if (!ids) { ids = new Set(); events.set(row.display_type, ids); }
    if (ids.has(row.event_id)) return;
    ids.add(row.event_id);
    actions.push(row);
  }
  for (const action of log.actions ?? []) add(action);
  for (const action of page?.actions ?? []) add(action);
  return {
    ...log, actions,
    guilds: page ? mergeById(log.guilds, page.guilds, (guild) => guild.id) ?? [] : log.guilds ?? [],
    users: page ? mergeById(log.users, page.users, (user) => user.id) ?? [] : log.users ?? [],
    invoices: mergeById(log.invoices, page?.invoices, (invoice) => invoice.id),
    gifts: mergeById(log.gifts, page?.gifts, (gift) => gift.entitlement_id),
  };
}
