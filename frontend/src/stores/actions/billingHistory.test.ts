import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createState } from "@/platform/mock/state";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { request } from "@/platform/mock";
import type { PaymentSource } from "@/views/billing/data";
import { formatExpiration, parseExpiration, sortSources, updatePaymentSource } from "@/views/billing/savedSources";
import { emit } from "../dispatcher";
import { fetchReceipts, invoiceAccess, receiptTag, receiptTitle, refundText, type Receipt } from "./billingHistory";
import { privatePanelSession } from "./privatePanelSession";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", async (load) => ({ ...await load<object>(), DiscordService: service }));

beforeEach(() => {
  service.request.mockReset().mockImplementation(request);
  emit("READY", buildSnapshot(createState()));
});
afterEach(() => { emit("LOGOUT", {}); });

const card: PaymentSource = { id: "9", type: 1, payment_gateway: 1 };
const receipt = (patch: Partial<Receipt> = {}): Receipt => ({ id: "1", created_at: "2025-03-11T00:00:00Z", description: "Server text", status: 2, currency: "usd",
  tax: 0, total: 999, net: 999, amount_refunded: 0, payments: [{ id: "1", amount: 999, status: 1, payment_gateway: 1, payment_source: card }], ...patch });
const paidWith = (gateway: number, status = 1, source: PaymentSource | null = null) => receipt({ payments: [{ id: "1", amount: 1, status, payment_gateway: gateway, payment_source: source }] });

test("later receipt pages continue from the cursor with a smaller page", async () => {
  const session = privatePanelSession(() => true);
  const first = await fetchReceipts(session);
  const second = await fetchReceipts(session, first.cursor);
  expect([first.receipts.length, second.receipts.length, second.cursor]).toEqual([30, 6, undefined]);
  expect(new Set([...first.receipts, ...second.receipts].map((row) => row.id)).size).toBe(36);
  expect(service.request.mock.calls.map((call) => call[2])).toEqual([{ limit: ["30"] }, { before: [first.cursor], limit: ["10"] }]);
});

test("a receipt is named after its plan, and one-time methods use the prepaid name", () => {
  const subscription = { type: 1, plans: [{ plan_id: "511651880837840896", quantity: 1 }, { plan_id: "590665532894740483", quantity: 3 }] };
  expect(receiptTitle(receipt({ subscription }))).toBe("Nitro Monthly, 3x Server Boost Monthly");
  expect(receiptTitle(receipt({ subscription: { ...subscription, plans: subscription.plans.slice(0, 1) },
    payments: [{ id: "1", amount: 1, status: 1, payment_source: { ...card, type: 7 } }] }))).toBe("1 Month Nitro");
  expect(receiptTitle(receipt({ subscription: { type: 2, plans: [], plan_name: "Supporter", interval: 2 } }))).toBe("Yearly Subscription (Supporter)");
  expect(receiptTitle(receipt({ guild_product: { listing_id: "3", delisted: true } }))).toBe("Delisted Product");
  expect(receiptTitle(receipt())).toBe("Server text");
});

test("an undelivered game item asks to connect until the account is linked", () => {
  const item = receipt({ game_item: { status: 5 } });
  expect(receiptTag(item, false)?.label).toBe("HHC5Z4");
  expect(receiptTag(item, true)?.label).toBe("y7F0Re");
  expect(receiptTag({ ...item, status: 6 }, false)?.label).toBe("ZBb6NK");
  expect(receiptTag(receipt(), false)).toBeUndefined();
});

test("refund advice follows the policy and never offers a refund outside the window", () => {
  const window = { days: 14, days_since_purchase: 20 };
  expect([1, 2, 4].map((policy) => refundText({ policy, eligible: true, window }))).toEqual(["EPYteX", "16eP/L", "8uEuEe"]);
  expect([1, 2, 4].map((policy) => refundText({ policy, eligible: false, window }))).toEqual(["dk7vyL", "owlOWc", "dt2jVC"]);
  expect([5, 1].map((policy) => refundText({ policy, eligible: false }))).toEqual(["5lvoVS", "s9TZM1"]);
});

test("store purchases explain where the receipt is instead of offering a download", () => {
  expect(invoiceAccess(paidWith(4))).toEqual({ note: "tgWZR/" });
  expect(invoiceAccess(paidWith(3))).toEqual({ note: "zzBl6T" });
  expect(invoiceAccess(paidWith(3, 2))).toBeUndefined();
  expect(invoiceAccess(receipt({ has_invoice_url: true }))).toBe("invoice");
  expect(invoiceAccess(receipt())).toBe("receipt");
  expect(invoiceAccess(paidWith(1, 2, card))).toBeUndefined();
});

test("saving a payment method keeps the server's reason and stops after an account change", async () => {
  const edit = { address: { name: "Wumpus", line_1: "1 Street", line_2: "", city: "Paris", state: "", postal_code: "75001", country: "FR" }, expiresMonth: 8, expiresYear: 2031, isDefault: true };
  const session = privatePanelSession(() => true);
  service.request.mockResolvedValueOnce({ status: 400, body: { code: 1, message: "Card declined" } });
  await expect(updatePaymentSource(session, "9", edit)).rejects.toThrow("Card declined");
  expect(service.request.mock.calls[0]).toEqual(["PATCH", "/users/@me/billing/payment-sources/9", null,
    { billing_address: edit.address, expires_month: 8, expires_year: 2031, default: true }]);
  emit("LOGOUT", {});
  await expect(updatePaymentSource(session, "9", edit)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(1);
});

test("typing an expiration date adds the slash and rejects past months", () => {
  const type = (text: string) => [...text].reduce((value, key) => formatExpiration(value, value + key), "");
  expect([type("0830"), type("830"), type("1230"), type("08/305")]).toEqual(["08/30", "8/30", "12/30", "08/30"]);
  expect(formatExpiration("08/", "08")).toBe("08");
  const now = new Date(2025, 5, 15);
  expect(parseExpiration("06/25", now)).toEqual({ month: 6, year: 2025 });
  for (const value of ["05/25", "13/30", "0/30", "08/", ""]) expect(parseExpiration(value, now)).toBeUndefined();
});

test("the default method leads, then the oldest", () => {
  expect(sortSources([{ ...card, id: "10" }, { ...card, id: "9" }, { ...card, id: "30", default: true }]).map((row) => row.id)).toEqual(["30", "9", "10"]);
});
