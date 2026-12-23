import { expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { isRecord } from "@/platform/mock/rest/core";
import { billingRoutes } from "@/platform/mock/rest/billing";
import { createState } from "@/platform/mock/state";
import type { PrivatePanelSession } from "./privatePanelSession";
import { availableCopies, fetchPurchasedGifts, visibleLinks, type GiftGroup } from "./purchasedGifts";

vi.mock("@/platform/native", () => ({ DiscordService: {}, proxied: (url: string) => url }));

const before = "2025-03-11T00:00:00Z";
const later = "2099-01-03T00:00:00Z";
const sku = { id: "521847234246082599", name: { default: "Nitro" } };
const month = { id: "511651880837840896", interval: 1, interval_count: 1 };
const year = { id: "511651885459963904", interval: 2, interval_count: 1 };
const gift = { id: "1", sku_id: sku.id, sku, subscription_plan: month, deleted: false, consumed: false };
const link = {
  code: "TestGiftCode0001", user: { id: "42", email: "private" }, sku_id: sku.id, subscription_plan_id: month.id,
  uses: 0, max_uses: 1, expires_at: later, gift_subscription_agreement: null,
};
const path = "/users/@me/entitlements/gift-codes";
const pending = {
  id: "11", type: 5, status: 1, items: [{ plan_id: "1557530423154966550" }],
  gift_subscription: { status: 1, initial_gift_code: link.code, initial_entitlement_id: gift.id, acceptance_expires_at: later },
};

function sourceFor(group: GiftGroup) {
  if (!group.source) throw new Error("Missing gift SKU");
  return group.source;
}

function account(gifts: unknown, plans: unknown = [], codes: unknown = []) {
  const send = vi.fn(async (...[method, route]: Parameters<PrivatePanelSession["request"]>): Promise<unknown> => {
    if (method === "GET") {
      if (route === "/users/@me/entitlements/gifts") return gifts;
      if (route === "/users/@me/billing/subscriptions") return plans;
      if (route === path) return codes;
    }
    throw new Error("Unexpected request");
  });
  let current = true;
  const session: PrivatePanelSession = {
    account: "42",
    assertCurrent() { if (!current) throw new DOMException("Closed", "AbortError"); },
    request<T>(...args: Parameters<PrivatePanelSession["request"]>) { return send(...args) as Promise<T>; },
  };
  return { session, send, close: () => { current = false; } };
}

test("the offline inventory keeps each valid link until revoked and permits replacing only free copies", async () => {
  const state = createState();
  const session: PrivatePanelSession = {
    account: ME.id,
    assertCurrent: vi.fn(),
    async request<T>(method: string, path: string, body?: unknown, query: Record<string, string[]> = {}) {
      for (const route of billingRoutes) {
        const match = route.method === method && route.pattern.exec(path);
        if (!match) continue;
        const req = { method, path, body: isRecord(body) ? body : {}, query, params: match.slice(1) };
        if (route.matches && !route.matches(req, state)) continue;
        const response = route.handler(req, state);
        if (response.status >= 400) throw new Error("Offline request rejected");
        return response.body as T;
      }
      throw new Error("Unknown offline route");
    },
  };
  const { groups } = await fetchPurchasedGifts(session);
  expect(groups).toMatchObject([{ title: "Nitro Basic", planId: null }]);
  const [group] = groups;
  const source = sourceFor(group);
  await source.load();
  const [first] = source.state.getState().links;
  expect(first).toMatchObject({ revocable: true, url: expect.stringMatching(/^https:\/\/discord\.gift\/[a-z0-9]+$/i) });
  await source.change(group);
  expect(source.state.getState().links).toEqual([first]);
  await source.change(group, first);
  expect(source.state.getState()).toEqual({ status: "ready", links: [] });
  await source.change(group);
  const [replacement] = source.state.getState().links;
  expect(replacement.url).not.toEqual(first.url);
  const refreshed = sourceFor((await fetchPurchasedGifts(session)).groups[0]);
  await refreshed.load();
  expect(refreshed.state.getState().links.map(({ url }) => url)).toEqual([replacement.url]);
});

test("the inventory keeps scheduled dates but discards used, expired, deleted, foreign and duplicate copies and all sender data", async () => {
  const row = { ...gift, gift_code: "private", gifter_user_id: "private", user: { email: "private" } };
  const { session, send } = account([
    { ...row, ends_at: before }, { ...row, id: "2", consumed: true }, { ...row, id: "3", deleted: true },
    { ...row, id: "4", starts_at: later }, { ...row, id: "5" }, { ...row, id: "5" }, { ...row, id: "6", user_id: "80" },
    { id: "7", sku_id: "42", subscription_plan: { name: "Nitro monthly" } },
  ]);
  const result = await fetchPurchasedGifts(session);
  expect(result.groups.map(({ title, copies }) => ({ title, copies }))).toEqual([
    { title: "Nitro (1 month)", copies: [{ start: Date.parse(later), end: null }, { start: null, end: null }] },
    { title: "Nitro monthly", copies: [{ start: null, end: null }] },
  ]);
  expect(availableCopies(result.groups[0], Date.now())).toBe(1);
  expect(result.groups[1].source).toBeUndefined();
  expect(JSON.stringify(result)).not.toContain("private");
  expect(send.mock.calls).toEqual([
    ["GET", "/users/@me/entitlements/gifts"],
    ["GET", "/users/@me/billing/subscriptions", undefined, { sync_level: ["2"], with_gift_subscription: ["true"] }],
  ]);
});

test("only giftable groups with matching embedded SKUs open, and promotional batches have separate rows", async () => {
  const sticker = { ...gift, gift_code_batch_id: "845031178288889946" };
  const deal = { ...gift, gift_code_batch_id: "775514091874680832" };
  const { session } = account([
    { ...gift, sku: undefined }, { ...gift, id: "2", subscription_plan: year }, { ...gift, id: "3", gift_style: 4 },
    { ...gift, id: "4", sku_id: "123" }, { ...gift, id: "5", gift_code_batch_id: "555" },
    { ...sticker, id: "6" }, { ...sticker, id: "7", subscription_plan: year }, { ...sticker, id: "8" },
    { ...deal, id: "9" }, { ...deal, id: "10" },
  ]);
  const { groups, batches } = await fetchPurchasedGifts(session);
  expect(groups.map(({ title, style, source }) => [title, style, !!source])).toEqual([
    ["Nitro (1 month)", null, true], ["Nitro (1 year)", null, true], ["Nitro (1 month)", 4, true], ["Gift (1 month)", null, false],
  ]);
  expect(batches.map(({ title, copies }) => [title, copies.length])).toEqual([
    ["Black Friday Deal", 1], ["Stickers Gift — Nitro (1 year)", 1], ["Stickers Gift — Nitro (1 month)", 2],
  ]);
});

test("pending subscriptions precede newer gifts, reserve their original copy and link, and cannot be revoked or regenerated", async () => {
  const sub = { ...pending, id: "20", current_period_end: later, payment_source_id: "private",
    items: [{ plan_id: "1557530423154966551" }], gift_subscription: { status: 2, recipient_user_id: "700" } };
  const { session, send } = account([gift, { ...gift, id: "2" }], [
    sub, { ...sub, id: "22", status: 7 }, { ...sub, id: "23", status: 2, canceled_at: before },
    { ...sub, id: "24", canceled_at: before }, { ...sub, id: "25", gift_subscription: { status: 3 } },
    { ...sub, id: "26", type: 1 }, { ...sub, id: "27", status: 4 }, pending,
  ], [link, { ...link, code: "TestGiftCode0002", gift_subscription_agreement: { renews: true } }]);
  const result = await fetchPurchasedGifts(session);
  expect(result.subscriptions.map(({ id, kind }) => [id, kind])).toEqual([
    ["11", "pending"], ["25", "canceled"], ["24", "canceled"], ["23", "payment_failed"], ["22", "payment_failed"], ["20", "active"],
  ]);
  expect(result.subscriptions.at(-1)).toMatchObject({ title: "Nitro (1 year)", recipientId: "700", renewsAt: Date.parse(later) });
  const first = result.subscriptions[0];
  if (first.kind !== "pending" || !first.group?.source) throw new Error("Missing initial gift");
  const group = result.groups[0];
  expect(group.copies).toHaveLength(1);
  const source = first.group.source;
  expect(first.title).toBe("Nitro (1 month)");
  await source.load();
  const { links } = source.state.getState();
  const [initial] = visibleLinks(first.group, links, Date.now());
  expect(initial.url).toBe(`https://discord.gift/${link.code}`);
  const standalone = visibleLinks(group, links, Date.now());
  expect(standalone).toMatchObject([{ revocable: false, url: "https://discord.gift/TestGiftCode0002" }]);
  await source.change(first.group, initial);
  await source.change(first.group);
  await sourceFor(group).change(group, initial);
  await sourceFor(group).change(group, standalone[0]);
  expect(send.mock.calls.every(([method]) => method === "GET")).toBe(true);
  expect(JSON.stringify(result)).not.toMatch(/private|TestGiftCode/);
});

test("the code list excludes wrong users, plans, styles and spent links before creating the exact requested style once", async () => {
  const { session, send } = account([gift, { ...gift, id: "2", gift_style: 4 }], [], [
    link, { ...link, user: { id: "99" }, gift_style: 4 }, { ...link, sku_id: "777", gift_style: 4 },
    { ...link, subscription_plan: { id: year.id }, gift_style: 4 }, { ...link, gift_style: 4, uses: 1 },
    { ...link, gift_style: 4, expires_at: before }, { ...link, gift_style: 4, revoked: true },
  ]);
  const inventory = await fetchPurchasedGifts(session);
  const [plain, wrapped] = inventory.groups;
  const source = sourceFor(wrapped);
  await source.change(wrapped);
  await Promise.all([source.load(), sourceFor(plain).load()]);
  expect(send.mock.calls.slice(2)).toEqual([["GET", path, undefined, { sku_id: [sku.id], subscription_plan_id: [month.id] }]]);
  const { links } = source.state.getState();
  expect(visibleLinks(wrapped, links, Date.now())).toEqual([]);
  expect(visibleLinks(plain, links, Date.parse(later))).toEqual([]);
  const fresh = { ...link, code: "TestGiftCode0002", gift_style: 4 };
  send.mockResolvedValueOnce(fresh);
  await Promise.all([source.change(wrapped), source.change(wrapped)]);
  expect(send.mock.calls.slice(3)).toEqual([["POST", path, { sku_id: sku.id, subscription_plan_id: month.id, gift_style: 4 }]]);
  const [created] = visibleLinks(wrapped, source.state.getState().links, Date.now());
  expect(created.url).toEqual(`https://discord.gift/${fresh.code}`);
  await source.change(plain, created);
  inventory.claimed(fresh.code, 1);
  await source.change(wrapped, created);
  expect(source.state.getState().links).toEqual(links);
  expect(send.mock.calls.some(([method]) => method === "DELETE")).toBe(false);
});

test("unconfirmed writes require an explicit reload and never repeat the mutation", async () => {
  const { session, send } = account([{ ...gift, subscription_plan: null }]);
  const [group] = (await fetchPurchasedGifts(session)).groups;
  const source = sourceFor(group);
  await source.load();
  expect(send.mock.calls.at(-1)).toEqual(["GET", path, undefined, { sku_id: [sku.id] }]);
  send.mockRejectedValueOnce(new Error("Unconfirmed"));
  await source.change(group);
  expect(send.mock.calls.at(-1)).toEqual(["POST", path, { sku_id: sku.id, subscription_plan_id: null, gift_style: null }]);
  await source.change(group);
  expect(source.state.getState()).toEqual({ status: "failed", links: [] });
  send.mockResolvedValueOnce([{ ...link, subscription_plan_id: null }]);
  await source.load();
  const [recovered] = source.state.getState().links;
  send.mockResolvedValueOnce(null);
  await source.change(group, recovered);
  expect(send.mock.calls.slice(4)).toEqual([["GET", path, undefined, { sku_id: [sku.id] }], ["DELETE", `${path}/${link.code}`]]);
  expect(source.state.getState().links).toEqual([]);
});

test("malformed links, stale completions and expired sessions cannot publish or mutate private codes", async () => {
  const { session, send, close } = account([gift], [], [{ ...link, code: "../private?injection" }]);
  const [group] = (await fetchPurchasedGifts(session)).groups;
  const source = sourceFor(group);
  await source.load();
  expect(source.state.getState()).toEqual({ status: "failed", links: [] });
  send.mockResolvedValueOnce([link]);
  const loading = source.load();
  close();
  await loading;
  await source.change(group);
  expect(source.state.getState().links).toEqual([]);
  expect(send.mock.calls.every(([method]) => method === "GET")).toBe(true);
  await expect(fetchPurchasedGifts(session)).rejects.toMatchObject({ name: "AbortError" });
  await expect(fetchPurchasedGifts(account([gift], {}).session)).rejects.toThrow("Invalid gift inventory response");
});
