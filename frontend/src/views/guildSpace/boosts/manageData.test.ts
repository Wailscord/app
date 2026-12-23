import { beforeEach, expect, test, vi } from "vitest";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { emit } from "@/stores/dispatcher";
import { billingSessionId } from "@/views/billing/data";
import type { BoostPlan } from "./checkoutData";
import { applyBoosts, changeBoost, loadBoostManagement, previewBoostCancellation } from "./manageData";
import { boostLevelAfter, type BoostSlot } from "./model";
import { adjustedBoostItems, type BoostSubscription } from "./policy";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: service, isMock: false, proxied: (url: string) => url }));

const boost = "590665532894740483", nitro = "511651880837840896";
const prices = (price: number) => ({ country_prices: { prices: [{ amount: price, currency: "usd" }] }, payment_source_prices: {} });
const plans: BoostPlan[] = [
  { id: boost, sku_id: "590663762298667008", currency: "usd", price: 499, interval: 1, interval_count: 1, prices: { "0": prices(499), "3": prices(349) } },
  { id: nitro, sku_id: "521847234246082599", currency: "usd", price: 999, interval: 1, interval_count: 1, prices: { "0": prices(999) } },
];
let subscription: BoostSubscription;
let slot: BoostSlot;
let calls: [method: string, path: string, body?: Record<string, unknown>][];
let fail: ((method: string, path: string) => number) | undefined;

beforeEach(() => {
  emit("READY", buildSnapshot(createState()));
  subscription = { id: "77", user_id: ME.id, type: 1, status: 1, currency: "usd", payment_source_id: "card", current_period_start: "2026-12-01T00:00:00Z",
    current_period_end: "2027-01-01T00:00:00Z", items: [{ id: "1", plan_id: nitro, quantity: 1 }, { id: "2", plan_id: boost, quantity: 2 }] };
  slot = { id: "9", subscription_id: "77", canceled: false, premium_guild_subscription: { id: "applied", guild_id: "elsewhere" } };
  calls = []; fail = undefined;
  service.request.mockReset().mockImplementation(async (method: string, path: string, _query: unknown, body?: Record<string, unknown>) => {
    if (method !== "GET") calls.push([method, path, body]);
    const status = fail?.(method, path);
    if (status) return { status, body: { message: "No", code: 0 } };
    if (path.endsWith("/billing/subscriptions")) return { status: 200, body: [subscription] };
    if (path.endsWith("/subscription-plans")) return { status: 200, body: plans.filter((plan) => path.includes(plan.sku_id)) };
    if (path.endsWith("/preview")) return { status: 200, body: { total: body?.items ? 1348 : 1697, currency: "usd", subscription_period_start: "2027-01-01T00:00:00Z" } };
    if (path.endsWith("/cancel")) return { status: 200, body: { ...slot, canceled: true } };
    return { status: 200, body: [] };
  });
});

test("canceling a boost lowers only the next renewal, at the Nitro member price", async () => {
  const manage = await loadBoostManagement(ME.id);
  expect((await previewBoostCancellation(manage)).change).toBe(-349);
  calls = [];
  await changeBoost(manage, "9", "cancel", {});
  expect(calls.map(([method, path]) => `${method} ${path}`)).toEqual(["POST /users/@me/guilds/premium/subscription-slots/9/cancel", "PATCH /users/@me/billing/subscriptions/77"]);
  expect(calls[1][2]).toMatchObject({ items: [{ id: "1", plan_id: nitro, quantity: 1 }, { id: "2", plan_id: boost, quantity: 1 }],
    expected_invoice_price: { amount: 0, currency: "usd" }, expected_renewal_price: { amount: 999 + 349, currency: "usd" } });
  expect(calls[1][2]).not.toHaveProperty("payment_source_id");
});

test("a retry after the renewal update failed does not cancel a second time", async () => {
  const manage = await loadBoostManagement(ME.id);
  const progress = {};
  fail = (method) => method === "PATCH" ? 500 : 0;
  await expect(changeBoost(manage, "9", "cancel", progress)).rejects.toThrow();
  fail = undefined; calls = [];
  await changeBoost(manage, "9", "cancel", progress);
  expect(calls.map(([method]) => method)).toEqual(["PATCH"]);
});

test("another login cannot use boosts that were opened before it", async () => {
  const manage = await loadBoostManagement(ME.id);
  emit("READY", buildSnapshot(createState()));
  await expect(changeBoost(manage, "9", "cancel", {})).rejects.toThrow();
  await expect(applyBoosts(ME.id, manage.session, G.lounge.id, [slot], new Set())).rejects.toThrow();
  expect(calls).toEqual([]);
});

test("a boost leaves its old server once, even when the new server first refuses it", async () => {
  const removed = new Set<string>();
  fail = (method) => method === "PUT" ? 400 : 0;
  await expect(applyBoosts(ME.id, billingSessionId(), G.lounge.id, [slot], removed)).rejects.toThrow();
  fail = undefined;
  await applyBoosts(ME.id, billingSessionId(), G.lounge.id, [slot], removed);
  expect(calls.map(([method, path]) => `${method} ${path}`)).toEqual(["DELETE /guilds/elsewhere/premium/subscriptions/applied",
    `PUT /guilds/${G.lounge.id}/premium/subscriptions`, `PUT /guilds/${G.lounge.id}/premium/subscriptions`]);
  expect(calls[2][2]).toEqual({ user_premium_guild_subscription_slot_ids: ["9"], disable_powerup_auto_apply: false });
});

test("a pending cancellation is the base of the next change and the last boost drops its item", () => {
  const pending = { ...subscription, renewal_mutations: { items: [{ plan_id: nitro, quantity: 1 }, { plan_id: boost, quantity: 1 }] } };
  expect(adjustedBoostItems(pending, { id: boost }, -1)).toEqual([{ id: "1", plan_id: nitro, quantity: 1 }]);
  expect(adjustedBoostItems(pending, { id: boost }, 1)).toContainEqual({ id: "2", plan_id: boost, quantity: 2 });
});

test("the new level counts unspent boosts and ignores boosts spent on perks", () => {
  const guild = { ...G.lounge.properties, premium_tier: 1, premium_subscription_count: 8, premium_features: { features: ["GUILD_TAGS"] }, features: [] } as never;
  expect(boostLevelAfter(guild, [], 0)).toBe(1);
  expect(boostLevelAfter(guild, [], 2)).toBe(2);
  expect(boostLevelAfter(guild, [], -4)).toBe(0);
});
