import { expect, it, vi } from "vitest";
import type { CurrentUser } from "@/discord/types";
import { premiumReminders, type PremiumSubscription, type ReminderInput } from "./premiumReminders";

vi.mock("@/platform/native", () => ({ NativeEvents: {}, AppService: {}, DiscordService: {}, proxied: (url: string) => url }));

const DAY = 86_400_000;
const now = Date.parse("2026-12-10T12:00:00Z");
const at = (days: number) => new Date(now + days * DAY).toISOString();
const input = (sub: Partial<PremiumSubscription>, extra: Partial<ReminderInput> = {}): ReminderInput => ({
  user: { id: "1", premium_type: 2, flags: 0 } as unknown as CurrentUser,
  subscription: { status: 1, items: [], current_period_start: at(-27), current_period_end: at(3), payment_source_id: "card", ...sub } as unknown as PremiumSubscription,
  ...extra,
});
const kinds = (value: ReminderInput) => premiumReminders(value, now).map((row) => row.kind);

it("reminds of a cancelled plan in its last week, but not on the day it was cancelled", () => {
  expect(kinds(input({ status: 3, canceled_at: at(-5) }))).toContain("uncancel");
  expect(kinds(input({ status: 3, canceled_at: at(-0.5) }))).not.toContain("uncancel");
  expect(kinds(input({ status: 3, canceled_at: at(-5), current_period_end: at(20) }))).not.toContain("uncancel");
});

it("asks for a payment method only when nothing else covers the next month", () => {
  expect(kinds(input({ payment_source_id: null }, { covered: false }))).toEqual(["missingPayment"]);
  expect(kinds(input({ payment_source_id: null }, { covered: true }))).toEqual([]);
  expect(kinds(input({}))).toEqual([]);
});

it("warns that gifted Nitro is ending in its last three days, unless another gift follows it", () => {
  const gift = (sub: Partial<PremiumSubscription> = {}, extra: Partial<ReminderInput> = {}) => input(
    { payment_source_id: null, items: [{ plan_id: "511651880837840896", quantity: 1 }], current_period_end: at(2), ...sub }, { giftInvoice: "500", covered: true, ...extra });
  const next = { id: "501", sku_id: "521847234246082599", type: 6, parent_id: "9", starts_at: at(1), ends_at: at(32) };
  expect(kinds(gift())).toEqual(["giftEnding"]);
  expect(kinds(gift({}, { giftInvoice: undefined }))).toEqual([]);
  expect(kinds(gift({ current_period_end: at(4) }))).toEqual([]);
  expect(kinds(gift({ payment_gateway: 1 }))).toEqual([]);
  expect(kinds(gift({}, { entitlements: [next] }))).toEqual([]);
  expect(kinds(gift({}, { entitlements: [{ ...next, id: "499" }] }))).toEqual(["giftEnding"]);
});

it("offers to come back between four and eleven days after the plan ended", () => {
  const user = { id: "1", premium_type: 0 } as unknown as CurrentUser;
  const ended = (days: number) => premiumReminders({ user, endedAt: now - days * DAY }, now).map((row) => row.kind);
  expect([ended(2), ended(5), ended(12)]).toEqual([[], ["reactivate"], []]);
});
