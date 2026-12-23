import { beforeEach, expect, test } from "vitest";
import type { InvoicePreview } from "@/views/billing/data";
import { request } from "./index";
import { BOOST_FIXTURE, LEVEL_SKUS, boostEntitlement, syncMockPowerups } from "./fixtures/guildBoosts";
import { normalizeGuildSpacePowerups } from "@/stores/actions/guildSpace";
import { boostSubscriptionItems } from "@/views/guildSpace/boosts/policy";
import { GUILDS } from "./fixtures/guilds";
import { ME, U } from "./fixtures/users";
import { Permissions } from "@/utils/permissions";
import { completeMockBillingPayment, readMockStripePaymentIntent } from "./rest/billing";
import { mockPaymentSecret } from "./paymentIntents";
import { createState, mockState } from "./state";

beforeEach(() => Object.assign(mockState(), createState()));
function ownedGuild() {
  const guild = GUILDS.find((guild) => guild.properties.owner_id === ME.id && (guild.properties.premium_subscription_count ?? 0) === 0);
  if (!guild) throw new Error("Missing owned unboosted guild fixture");
  return guild;
}
function checkout(quantity = 1) {
  const s = mockState();
  const current = s.guildBoosts.subscriptions[0];
  const path = `/users/@me/billing/subscriptions/${current.id}`;
  const items = boostSubscriptionItems(current, { id: BOOST_FIXTURE.monthly }, quantity);
  const body = { items, payment_source_id: current.payment_source_id, payment_source_token: null, apply_entitlements: true };
  const invoice = request("PATCH", `${path}/preview`, null, { ...body, renewal: false }).body as InvoicePreview;
  const renewal = request("PATCH", `${path}/preview`, null, { ...body, renewal: true, apply_entitlements: false }).body as InvoicePreview;
  return { path, invoice, renewal, body: { ...body, currency: "usd", expected_invoice_price: { amount: invoice.total, currency: invoice.currency }, expected_renewal_price: { amount: renewal.subtotal, currency: renewal.currency } } };
}
function assign(guildId: string, ids: string[]) {
  return request("PUT", `/guilds/${guildId}/premium/subscriptions`, null, { user_premium_guild_subscription_slot_ids: ids, disable_powerup_auto_apply: true });
}

test("the public contribution list includes requested ended boosts but never private billing slots", () => {
  const slot = mockState().guildBoosts.slots[0];
  const applied = slot.premium_guild_subscription;
  if (!applied) throw new Error("Missing applied boost");
  const path = `/guilds/${applied.guild_id}/premium/subscriptions`;
  const row = { id: applied.id, guild_id: applied.guild_id, user: { id: ME.id, username: ME.username }, ended: false };
  expect(request("GET", path, null, null).body).toEqual([row]);
  applied.ended = true;
  expect(request("GET", path, null, null).body).toEqual([]);
  expect(request("GET", path, { include_ended: ["true"] }, null).body).toEqual([{ ...row, ended: true }]);
  expect(request("GET", `/guilds/${ownedGuild().id}/premium/subscriptions`, { include_ended: ["true"] }, null).body).toEqual([]);
});

test("invoices are price guarded and a paid boost cannot activate a feature before slot assignment", () => {
  const s = mockState();
  const guild = ownedGuild();
  const skuPath = `/guilds/${guild.id}/skus/${LEVEL_SKUS[0]}`;
  const free = s.guildBoosts.slots.find((slot) => slot.premium_guild_subscription === null);
  if (!free) throw new Error("Missing free Nitro slot");
  expect(request("POST", skuPath, null, null).status).toBe(400);
  expect(assign(guild.id, [free.id]).status).toBe(200);
  expect(assign(guild.id, [free.id]).status).toBe(400);
  expect(request("POST", skuPath, null, null).status).toBe(400);
  const quote = checkout();
  expect(quote.invoice.total).toBe(230);
  expect(quote.renewal.subtotal).toBe(1348);
  expect(request("PATCH", quote.path, null, { ...quote.body, expected_invoice_price: { amount: 1, currency: "usd" } }).status).toBe(400);
  expect(s.guildBoosts.slots.filter((slot) => slot.premium_guild_subscription === null)).toEqual([]);
  expect(request("PATCH", quote.path, null, quote.body).body).toMatchObject({ status: 1, user_id: ME.id, items: expect.arrayContaining([{ plan_id: BOOST_FIXTURE.monthly, quantity: 1 }]) });
  expect(request("POST", skuPath, null, null).status).toBe(400);
  const purchased = s.guildBoosts.slots.find((slot) => slot.premium_guild_subscription === null);
  if (!purchased) throw new Error("Purchase did not create an assignable slot");
  expect(assign(guild.id, [purchased.id]).status).toBe(200);
  expect(request("POST", skuPath, null, null).status).toBe(200);
  expect(guild.properties).toMatchObject({ premium_tier: 1, premium_subscription_count: 2 });
  expect(request("GET", `/guilds/${guild.id}`, null, null).body).toMatchObject({ premium_tier: 1, premium_subscription_count: 2 });
  expect(request("GET", `/guilds/${guild.id}/powerups`, null, null).body).toEqual(expect.arrayContaining([expect.objectContaining({ sku_id: LEVEL_SKUS[0] })]));
});

test("the native SKU endpoint returns usable level prices and tag dependencies", () => {
  const s = mockState();
  const guild = ownedGuild();
  const result = request("GET", "/store/published-listings/skus", { application_id: ["1340102344645283891"], guild_id: [guild.id] }, null);
  const catalog = normalizeGuildSpacePowerups(result.body as typeof s.guildBoosts.listings);
  expect(catalog.get(LEVEL_SKUS[0])).toMatchObject({ title: "Level 1", cost: 2, features: { total_emoji_slots: 100 } });
  expect(catalog.get("1395150519886024775")).toMatchObject({ dependencies: ["1351706802684952639"] });
  expect(request("POST", `/guilds/${guild.id}/skus/1395150519886024775`, null, null).status).toBe(400);
});

test.each([
  { name: "foreign ownership", patch: { user_id: "another-account" } },
  { name: "Google billing", patch: { payment_gateway: 4 } },
  { name: "paused billing", patch: { status: 8, pause_reason: 1 } },
  { name: "pending renewal", patch: { renewal_mutations: { items: [] } } },
  { name: "unpaid billing", patch: { status: 0 } },
])("an old valid quote cannot mutate a subscription after $name changes", ({ patch }) => {
  const s = mockState();
  const quote = checkout();
  Object.assign(s.guildBoosts.subscriptions[0], patch);
  const before = structuredClone(s.guildBoosts.subscriptions);
  const slots = structuredClone(s.guildBoosts.slots);
  expect(request("PATCH", quote.path, null, quote.body).status).not.toBe(200);
  expect(s.guildBoosts.subscriptions).toEqual(before);
  expect(s.guildBoosts.slots).toEqual(slots);
});

test("a replacement payment source cannot bypass the existing Nitro source lock", () => {
  const s = mockState();
  const quote = checkout();
  const replacement = { ...s.paymentSources[0], id: "1400000000000090000" };
  s.paymentSources.push(replacement);
  expect(request("PATCH", quote.path, null, { ...quote.body, payment_source_id: replacement.id }).status).toBe(400);
  expect(s.guildBoosts.subscriptions[0].payment_source_id).not.toBe(replacement.id);
});

test("an existing Nitro subscription without a payment source can use a valid saved card", () => {
  const s = mockState();
  const current = s.guildBoosts.subscriptions[0];
  current.payment_source_id = null;
  const source = s.paymentSources[0];
  const path = `/users/@me/billing/subscriptions/${current.id}`;
  const items = boostSubscriptionItems(current, { id: BOOST_FIXTURE.monthly }, 1);
  const body = { items, payment_source_id: source.id, payment_source_token: null, apply_entitlements: true };
  const invoiceResponse = request("PATCH", `${path}/preview`, null, { ...body, renewal: false });
  const renewalResponse = request("PATCH", `${path}/preview`, null, { ...body, renewal: true, apply_entitlements: false });
  expect(invoiceResponse.status).toBe(200);
  expect(renewalResponse.status).toBe(200);
  const invoice = invoiceResponse.body as InvoicePreview;
  const renewal = renewalResponse.body as InvoicePreview;
  expect(request("PATCH", path, null, { ...body, currency: invoice.currency,
    expected_invoice_price: { amount: invoice.total, currency: invoice.currency },
    expected_renewal_price: { amount: renewal.subtotal, currency: renewal.currency },
  }).status).toBe(200);
  expect(s.guildBoosts.subscriptions[0].payment_source_id).toBe(source.id);
  expect(s.guildBoosts.subscriptions[0].items).toContainEqual({ plan_id: BOOST_FIXTURE.monthly, quantity: 1 });
});

test("pending authentication is bound to the exact quantity and the unchanged subscription baseline", () => {
  const s = mockState();
  s.paymentSources[0].last_4 = "3155";
  const first = checkout(1);
  const firstId = (request("PATCH", first.path, null, first.body).body as { payment_id: string }).payment_id;
  const second = checkout(2);
  const secondId = (request("PATCH", second.path, null, second.body).body as { payment_id: string }).payment_id;
  expect(secondId).not.toBe(firstId);
  expect(() => readMockStripePaymentIntent(s, mockPaymentSecret(firstId))).toThrow("Unknown offline payment intent");
  expect(completeMockBillingPayment(s, mockPaymentSecret(firstId))).toBe(false);
  expect(readMockStripePaymentIntent(s, mockPaymentSecret(secondId)).status).toBe("requires_payment_method");
  expect(completeMockBillingPayment(s, mockPaymentSecret(secondId))).toBe(true);
  expect(readMockStripePaymentIntent(s, mockPaymentSecret(secondId)).status).toBe("succeeded");
  expect(s.guildBoosts.subscriptions[0].items).toContainEqual({ plan_id: BOOST_FIXTURE.monthly, quantity: 2 });
  const third = checkout(1);
  const thirdId = (request("PATCH", third.path, null, third.body).body as { payment_id: string }).payment_id;
  const slots = structuredClone(s.guildBoosts.slots);
  s.guildBoosts.subscriptions[0].currency = "eur";
  expect(completeMockBillingPayment(s, mockPaymentSecret(thirdId))).toBe(false);
  expect(s.guildBoosts.slots).toEqual(slots);
});

test("canceled subscriptions buy the full disclosed new quantity instead of subtracting canceled boosts", () => {
  const s = mockState();
  s.guildBoosts.subscriptions[0].status = 3;
  s.guildBoosts.subscriptions[0].items.push({ plan_id: BOOST_FIXTURE.monthly, quantity: 4 });
  const quote = checkout(2);
  expect(quote.invoice.total).toBeGreaterThan(0);
  expect(request("PATCH", quote.path, null, quote.body).status).toBe(200);
  expect(s.guildBoosts.slots.filter((slot) => slot.premium_guild_subscription === null)).toHaveLength(3);
  expect(s.guildBoosts.subscriptions[0].items).toContainEqual({ plan_id: BOOST_FIXTURE.monthly, quantity: 2 });
});

test("an unrelated gift subscription does not prevent a new owned boost purchase", () => {
  const s = mockState();
  s.guildBoosts.subscriptions[0].user_id = "gift-recipient";
  const gift = structuredClone(s.guildBoosts.subscriptions[0]);
  s.guildBoosts.slots = [];
  const path = "/users/@me/billing/subscriptions";
  const body = { items: [{ plan_id: BOOST_FIXTURE.monthly, quantity: 1 }], currency: "usd",
    payment_source_id: s.paymentSources[0].id, payment_source_token: null };
  const invoice = request("POST", `${path}/preview`, null, { ...body, renewal: false }).body as InvoicePreview;
  const renewal = request("POST", `${path}/preview`, null, { ...body, renewal: true }).body as InvoicePreview;
  const result = request("POST", path, null, { ...body, expected_invoice_price: { amount: invoice.total, currency: invoice.currency },
    expected_renewal_price: { amount: renewal.subtotal, currency: renewal.currency } });
  expect(result.body).toMatchObject({ user_id: ME.id, status: 1 });
  expect(s.guildBoosts.subscriptions[0]).toEqual(gift);
  expect(s.guildBoosts.slots[0]).toMatchObject({ premium_guild_subscription: null });
});

test("thirty additional boosts remain purchasable when the resulting total exceeds thirty", () => {
  const s = mockState();
  s.guildBoosts.subscriptions[0].items.push({ plan_id: BOOST_FIXTURE.monthly, quantity: 29 });
  const quote = checkout(30);
  expect(request("PATCH", quote.path, null, quote.body).status).toBe(200);
  expect(s.guildBoosts.subscriptions[0].items).toContainEqual({ plan_id: BOOST_FIXTURE.monthly, quantity: 59 });
  expect(s.guildBoosts.slots.filter((slot) => slot.premium_guild_subscription === null)).toHaveLength(31);
});

test("server tag badges require their unlocked pack and persist after valid configuration", () => {
  const s = mockState();
  const guild = ownedGuild();
  s.guildBoosts.entitlements.set(guild.id, [boostEntitlement(s.guildBoosts, "1351706802684952639")]);
  syncMockPowerups(guild.properties, s.guildBoosts);
  const path = `/guilds/${guild.id}/profile`;
  const value = { tag: "ROOT", badge: 21, badge_color_primary: "#ff0000", badge_color_secondary: null };
  expect(request("PATCH", path, null, value).status).toBe(400);
  s.guildBoosts.entitlements.get(guild.id)?.push(boostEntitlement(s.guildBoosts, "1395150519886024775"));
  syncMockPowerups(guild.properties, s.guildBoosts);
  expect(request("PATCH", path, null, { ...value, tag: "LONGER" }).status).toBe(400);
  expect(request("PATCH", path, null, value).status).toBe(200);
  expect(request("GET", path, null, null).body).toMatchObject({ id: guild.id, ...value });
});

test("manager profile edits survive tag changes; only renaming removes the adopted tag", () => {
  const guild = ownedGuild();
  const path = `/guilds/${guild.id}/profile`;
  const everyone = guild.roles.find((r) => r.id === guild.id);
  const self = guild.members.find((m) => m.user_id === ME.id);
  if (!everyone || !self) throw new Error("Missing member or default role");
  const original = { ...guild.properties };
  const { permissions } = everyone, { roles } = self, primary = ME.primary_guild;
  try {
    guild.properties.owner_id = U.nova.id;
    guild.properties.features = ["GUILD_TAGS"];
    self.roles = [];
    everyone.permissions = String(Permissions.VIEW_CHANNEL | Permissions.VIEW_AUDIT_LOG);
    expect(request("PATCH", path, null, { tag: "ROOT" }).status).toBe(403);
    everyone.permissions = String(Permissions.VIEW_CHANNEL | Permissions.MANAGE_GUILD);
    expect(request("PATCH", path, null, { visibility: 1 }).status).toBe(200);
    expect(request("PATCH", path, null, { tag: "ROOT", badge: 2 }).body).toMatchObject({ tag: "ROOT", visibility: 1 });
    expect(request("PUT", "/users/@me/clan", null, { identity_enabled: true, identity_guild_id: guild.id }).status).toBe(200);
    const badge = ME.primary_guild?.badge;
    expect(request("PATCH", path, null, { badge: 7 }).status).toBe(200);
    expect(ME.primary_guild?.tag).toBe("ROOT");
    expect(ME.primary_guild?.badge).not.toBe(badge);
    expect(request("PATCH", path, null, { tag: "LEAF" }).status).toBe(200);
    expect(ME.primary_guild).toBeNull();
    expect(request("GET", path, null, null).body).toMatchObject({ tag: "LEAF", visibility: 1, badge: 7 });
  } finally {
    Object.assign(guild.properties, original);
    self.roles = roles;
    everyone.permissions = permissions;
    ME.primary_guild = primary;
  }
});
test("failed processor authentication never creates slots or updates a premium subscription", () => {
  const s = mockState();
  const source = s.paymentSources[0];
  source.last_4 = "3184";
  const quote = checkout();
  const initialSlots = structuredClone(s.guildBoosts.slots);
  const original = structuredClone(s.guildBoosts.subscriptions);
  const failed = request("PATCH", quote.path, null, quote.body);
  expect(failed).toMatchObject({ status: 400, body: { code: 100047 } });
  const failedId = (failed.body as { payment_id: string }).payment_id;
  expect(completeMockBillingPayment(s, mockPaymentSecret(failedId))).toBe(false);
  expect(readMockStripePaymentIntent(s, mockPaymentSecret(failedId)).status).toBe("requires_payment_method");
  expect(s.guildBoosts.slots).toEqual(initialSlots);
  expect(s.guildBoosts.subscriptions).toEqual(original);
  source.last_4 = "3155";
  const pending = request("PATCH", quote.path, null, quote.body);
  const id = (pending.body as { payment_id: string }).payment_id;
  expect(s.guildBoosts.subscriptions).toEqual(original);
  expect(completeMockBillingPayment(s, mockPaymentSecret(id))).toBe(true);
  expect(s.guildBoosts.subscriptions[0].items).toContainEqual({ plan_id: BOOST_FIXTURE.monthly, quantity: 1 });
  expect(s.guildBoosts.slots.filter((slot) => slot.premium_guild_subscription === null)).toHaveLength(2);
});
