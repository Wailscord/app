import { expect, test } from "vitest";
import { t } from "@/i18n";
import { creditGroups, creditNote, nextCredits, partialNitro, timeLeft, type CreditedSubscription, type NitroEntitlement } from "./nitroCreditData";

const monthly = "511651880837840896", basic = "978380692553465866";
const now = Date.parse("2026-12-01T00:00:00Z"), HOUR = 3_600_000;
const month = (id: string, plan = monthly, extra: Partial<NitroEntitlement> = {}): NitroEntitlement =>
  ({ id, sku_id: plan === basic ? "b" : "n", type: 1, parent_id: "9", subscription_plan: { id: plan }, ...extra });
const subscription = (extra: Partial<CreditedSubscription> = {}): CreditedSubscription => ({ status: 1, items: [{ plan_id: monthly, quantity: 1 }], currency: "usd",
  current_period_end: "2026-12-10T00:00:00Z", payment_gateway: 1, ...extra } as CreditedSubscription);
const note = (extra: Partial<Parameters<typeof creditNote>[0]> = {}) => creditNote({ group: creditGroups([month("1")])[0], subscription: subscription(), next: new Set(["1"]),
  storedHours: 0, squad: false, freePremium: false, planName: "Nitro Monthly", ...extra });

test("credits group by plan, months from a gift subscription stay with their sender, and yearly or unparented items are not credits", () => {
  const groups = creditGroups([month("10", monthly, { gifter_user_id: "7", source_type: 14 }), month("3"), month("2"), month("4", basic), month("5", "511651885459963904"),
    month("6", monthly, { parent_id: null }), month("7", monthly, { gifter_user_id: "7", source_type: 2 })]);
  expect(groups.map(({ planId, gifterId, ids }) => [planId, gifterId, ids])).toEqual([[monthly, undefined, ["3", "2", "7"]], [basic, undefined, ["4"]], [monthly, "7", ["10"]]]);
});

test("only the oldest usable credits cover the next billing period", () => {
  const credits = [month("10"), month("9"), month("8", monthly, { ends_at: "2026-11-01T00:00:00Z" }), month("7", monthly, { starts_at: "2027-01-01T00:00:00Z" })];
  expect([...nextCredits(credits, 1, now)]).toEqual(["9"]);
  expect([...nextCredits(credits, 3, now)]).toEqual(["9", "10"]);
});

test("a credit note names the renewal date after stored hours, and asks for the matching plan otherwise", () => {
  expect(note({ storedHours: 24 })).toBe(t("5CNRRA", { date: new Date("2026-12-11T00:00:00Z") }));
  expect(note({ subscription: subscription({ status: 8, pause_ends_at: "2026-12-20T00:00:00Z" }) })).toBe(t("5CNRRA", { date: new Date("2026-12-20T00:00:00Z") }));
  expect(note({ next: new Set() })).toBeUndefined();
  expect(note({ subscription: undefined })).toBe(t("eNXZ5O", { planName: "Nitro Monthly" }));
  expect(note({ subscription: subscription({ items: [{ plan_id: basic, quantity: 1 }] }) })).toBe(t("eNXZ5O", { planName: "Nitro Monthly" }));
  expect(note({ squad: true })).toBe(t("5asczk"));
  expect(note({ freePremium: true })).toBeUndefined();
});

test("partial Nitro adds stored hours to the running credit and leaves out a reverse trial", () => {
  const active: NitroEntitlement = { id: "1", sku_id: "x", type: 11, starts_at: "2026-11-30T00:00:00Z", ends_at: "2026-12-02T00:00:00Z" };
  const stored: NitroEntitlement = { id: "2", sku_id: "1298745361602449479", type: 9 };
  expect(partialNitro([active, stored], subscription({ status: 8 }), false, now)).toMatchObject({ active: true, paused: true, storedHours: 24, end: now + 48 * HOUR });
  expect(partialNitro([{ ...active, source_type: 4 }], undefined, true, now).active).toBe(false);
  expect(partialNitro([{ ...active, ends_at: "2026-11-30T12:00:00Z" }], undefined, false, now).active).toBe(false);
});

test("the remaining time rounds up like Discord's countdown", () => {
  expect(timeLeft(49 * HOUR)).toBe(t("fYmirx", { days: 3 }));
  expect(timeLeft(48 * HOUR)).toBe(t("fYmirx", { days: 2 }));
  expect(timeLeft(12 * HOUR)).toBe(t("fYmirx", { days: 1 }));
  expect(timeLeft(2 * HOUR + 50 * 60_000)).toBe(t("C3RO+g", { hours: 3 }));
  expect(timeLeft(30 * 60_000)).toBe(t("r77oHc", { minutes: 30 }));
});
