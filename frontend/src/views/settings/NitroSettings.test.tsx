import { expect, test } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { CurrentUser } from "@/discord/types";
import type { NitroSubscription } from "@/views/nitroSubscription/model";
import type { SubscriptionPlan } from "@/views/billing/data";
import { nitroCoverage, subscriptionStatus } from "./NitroSettings";

const DAY = 86_400_000;
const plan: SubscriptionPlan = { id: "511651880837840896", sku_id: "521847234246082599", price: 999, currency: "usd", interval: 1, interval_count: 1 };
const subscription = { id: "1", type: 1, status: 1, items: [{ id: "2", plan_id: plan.id, quantity: 1 }], currency: "usd",
  current_period_start: "2025-01-01T00:00:00Z", current_period_end: "2099-01-01T12:00:00Z" } as unknown as NitroSubscription;
const discount = { active_discount_id: "1204867673024888832", active_discount_expires_at: "2099-01-01T12:00:00Z" };
const text = (value: ReturnType<typeof subscriptionStatus>) => renderToStaticMarkup(<>{value.text}</>).replaceAll(/<[^>]+>/g, "");
const member = (premium_state: unknown) => nitroCoverage({ premium_type: 2, premium_state } as unknown as CurrentUser);

test("a trial names its end before the price, a discount its length", () => {
  expect(text(subscriptionStatus(subscription, plan, false))).toBe("$9.99 / Month");
  const trial = subscriptionStatus({ ...subscription, trial_id: "5", trial_ends_at: new Date(Date.now() + 3 * DAY + 60_000).toISOString() }, plan, false);
  expect(text(trial)).toBe("Your free trial ends in 3 days. After that, you’ll be charged $9.99 / Month.");
  const reduced = { ...subscription, metadata: discount };
  expect(text(subscriptionStatus(reduced, plan, false))).toContain("30% discount will end 3 months after purchase");
  expect(text(subscriptionStatus(reduced, { ...plan, interval: 2 }, false))).toContain("next renewal date");
  expect(subscriptionStatus({ ...reduced, metadata: { ...discount, active_discount_expires_at: "2020-01-01T00:00:00Z" } }, plan, false).pill).toBeUndefined();
});

test("Nitro credits, a free week and a Squad seat are not shown as a plan", () => {
  expect(member(null)).toBe("plan");
  expect(member({ premium_source: 2 })).toBe("credits");
  expect(member({ premium_source: 2, premium_subscription_type: 4 })).toBe("freeWeek");
  expect(member({ premium_source: 4, premium_subscription_group_role: 2 })).toBe("squadMember");
});
