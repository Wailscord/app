import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { emit } from "../dispatcher";
import { t } from "@/i18n";
import { privatePanelSession } from "./privatePanelSession";
import { request } from "@/platform/mock";
import { fetchSubscriptions } from "./billing";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

beforeEach(() => {
  service.request.mockReset().mockImplementation(request);
  emit("READY", buildSnapshot(createState()));
});
afterEach(() => { emit("LOGOUT", {}); });
const panel = () => privatePanelSession(() => true);

test("the subscriptions page shows the mock plan", async () => {
  expect(await fetchSubscriptions(panel())).toMatchObject({ nitro: [{ type: 1, status: 1 }], rows: [] });
  expect(service.request.mock.calls.every(([method]) => method === "GET")).toBe(true);
});

const created = "2025-03-11T00:00:00Z";
const later = "2099-01-03T00:00:00Z";

test("ended subscriptions retain billing periods without exposing payment sources or invoice metadata", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: [{
    id: "10", status: 4, type: 2, current_period_start: created, current_period_end: later,
    payment_source_id: "private", latest_invoice: { url: "private" }, metadata: { guild_id: "private" },
  }] });
  expect((await fetchSubscriptions(panel())).rows).toEqual([{
    id: "10", name: "Server Subscription", status: t("nvhauu"), start: Date.parse(created), end: Date.parse(later),
  }]);
});

test("only the payer's unexpired single-item server plans reach management; cancellation supersedes a scheduled change", async () => {
  const session = panel();
  const valid = { id: "103", user_id: session.account, status: 1, type: 4, currency: "usd", payment_gateway: 1,
    payment_source_id: "private", latest_invoice: { url: "private" }, items: [{ id: "101", plan_id: "102", quantity: 1 }],
    current_period_start: created, current_period_end: later, renewal_mutations: { items: [{ plan_id: "104", quantity: 1 }] } };
  service.request.mockResolvedValueOnce({ status: 200, body: [valid,
    { ...valid, id: "110", canceled_at: created }, { ...valid, id: "111", user_id: "900" }, { ...valid, id: "112", gift_subscription: true },
    { ...valid, id: "113", items: [...valid.items, ...valid.items] }, { ...valid, id: "114", current_period_end: created },
    { ...valid, id: "115", renewal_mutations: { items: [{ plan_id: "104", quantity: 2 }] } },
    { ...valid, id: "116", status: 4 }, { ...valid, id: "117", current_period_start: later },
  ] });
  const inventory = await fetchSubscriptions(session);
  expect(inventory.rows).toEqual([]);
  expect(inventory.hosting.map(({ id, status, renewalId }) => [id, status, renewalId])).toEqual([["103", 1, "104"], ["110", 3, undefined]]);
  expect(JSON.stringify(inventory)).not.toContain("private");
});
