import type { NitroSubscription } from "@/views/nitroSubscription/model";
import type { PremiumOffer } from "../../native";
import type { MockState } from "../state";
import { DAY, iso, NOW } from "../util";
import { ME } from "./users";

export const CHURN_OFFER = { id: "1400000000000020001", discount_id: "1204865493622587392", user_id: ME.id, expires_at: null, applied_at: null, is_generic: false,
  discount: { id: "1204865493622587392", amount: 30, plan_ids: ["511651880837840896"], user_usage_limit_interval: 3, user_usage_limit_interval_count: 1 } };

export function applyNitroScenario(s: Pick<MockState, "guildBoosts">, name: string | null): void {
  if (mockPremiumOffer() || mockPremiumState() || new URLSearchParams(globalThis.location?.search).get("credits") === "only") s.guildBoosts.subscriptions.splice(0);
  const subscription = s.guildBoosts.subscriptions[0] as NitroSubscription | undefined;
  if (!subscription || !name) return;
  const scenarios: Record<string, Partial<NitroSubscription>> = {
    canceled: { status: 3, canceled_at: iso(NOW) }, ending: { status: 3, canceled_at: iso(NOW - 5 * DAY), current_period_end: iso(NOW + 3 * DAY) }, pastdue: { status: 2, current_period_start: iso(NOW - 4 * DAY) }, hold: { status: 6 }, retry: { status: 7 },
    paused: { status: 8, pause_reason: 2, current_period_start: iso(NOW - 2 * DAY), pause_ends_at: iso(NOW + 28 * DAY) },
    pausepending: { status: 9, pause_reason: 2, pause_ends_at: iso(Date.parse(subscription.current_period_end) + 30 * DAY) },
    change: { renewal_mutations: { items: [{ plan_id: "978380692553465866", quantity: 1 }] } },
    boosts: { items: [...subscription.items, { plan_id: "590665532894740483", quantity: 2 }] },
    discount: { metadata: { active_discount_id: CHURN_OFFER.discount_id, active_discount_expires_at: iso(NOW + 20 * DAY) } }, external: { payment_gateway: 3, payment_source_id: null },
    giftending: { payment_source_id: null, payment_gateway: null, current_period_start: iso(NOW - 28 * DAY), current_period_end: iso(NOW + 2 * DAY) },
  };
  s.guildBoosts.subscriptions[0] = { ...subscription, ...scenarios[name] };
}

const scenario = new URLSearchParams(globalThis.location?.search).get("nitro");
export const mockNitroCurrencies = scenario === "currency" ? ["usd", "eur"] : undefined;
export function mockPremiumState() {
  if (scenario === "freeweek") return { premium_source: 3, premium_subscription_type: 4 };
  return scenario === "credit" ? { premium_source: 2 } : undefined;
}

const readMode = () => new URLSearchParams(globalThis.location?.search).get("offer");
const initialMode = readMode();
export function mockPremiumOffer(): PremiumOffer | null {
  const mode = readMode() ?? initialMode, expires_at = iso(Date.now() + 2 * DAY);
  if (mode === "trial") return { user_trial_offer: { id: "1400000000000020003", user_id: ME.id, trial_id: "1400000000000020004", expires_at,
    subscription_trial: { id: "1400000000000020004", interval: 3, interval_count: 14, sku_id: "521847234246082599" } } };
  if (mode === "nudge") return { available_nudge: 1 };
  return mode === "discount" ? { user_discount_offer: { ...CHURN_OFFER, expires_at, discount: { ...CHURN_OFFER.discount, user_usage_limit_interval: 3 } } } : null;
}
