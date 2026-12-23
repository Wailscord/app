import type { SubscriptionPlan } from "./data";

export function billingPeriodEnd(plan: Pick<SubscriptionPlan, "interval" | "interval_count">, start = Date.now()): Date {
  const end = new Date(start);
  if (plan.interval === 3) end.setDate(end.getDate() + plan.interval_count);
  else {
    const day = end.getDate();
    end.setMonth(end.getMonth() + (plan.interval === 1 ? plan.interval_count : 12 * plan.interval_count) + 1, 0);
    end.setDate(Math.min(day, end.getDate()));
  }
  return end;
}
