import { api, DiscordAPIError } from "@/stores/actions/messages";
import type { ApplicationRecord } from "@/discord/games";
import { activeEntitlement, checkoutOwnership, commerceAccount, fetchCheckoutSKU, guardGameCheckout, pendingPurchase,
  readEntitlements, releasePurchase, reservePurchase, type CommerceSKU, type GameCheckout } from "./data";
import { t } from "@/i18n";
import { BillingOrderFailure, type BillingOrder } from "@/views/billing/data";
import { isApplicationInTestMode, useApplicationTestMode } from "@/stores/testMode";
import { captureGameEligibility } from "./eligibility";

export interface OrbOrder extends BillingOrder {
  order_line_items: { id: string; sku_id: string; quantity: number; purchase_type: number }[];
  billing_facet: { payment_gateway: number; invoice_preview: { total: number; subtotal: number; tax: number; currency: string } };
}
export function readOrbOrder(value: unknown, skuId: string): OrbOrder {
  const order = value as OrbOrder | null;
  if (!order || typeof order.id !== "string" || !/^\d{1,20}$/.test(order.id) || !Number.isSafeInteger(order.revision) || order.revision < 0 || !Number.isInteger(order.status) ||
    !Array.isArray(order.order_line_items) || order.order_line_items.length !== 1 || order.order_line_items[0]?.sku_id !== skuId || order.order_line_items[0]?.quantity !== 1 || order.order_line_items[0]?.purchase_type !== 1 ||
    order.billing_facet?.payment_gateway !== 8 || order.billing_facet.invoice_preview?.currency !== "discord_orb" ||
    !Number.isSafeInteger(order.billing_facet.invoice_preview.total) || order.billing_facet.invoice_preview.total < 0 || !Number.isSafeInteger(order.billing_facet.invoice_preview.subtotal) || !Number.isSafeInteger(order.billing_facet.invoice_preview.tax) ||
    order.unsatisfied_constraints != null && (!Array.isArray(order.unsatisfied_constraints) || order.unsatisfied_constraints.some((constraint) => !constraint || !Number.isInteger(constraint.reason_code) || constraint.message != null && typeof constraint.message !== "string" || constraint.actionable != null && typeof constraint.actionable !== "boolean")) ||
    order.error != null && (!Number.isInteger(order.error.code) || typeof order.error.message !== "string" || order.error.billing_error_code != null && !Number.isInteger(order.error.billing_error_code))) throw new Error("Discord returned an incomplete Orbs order.");
  return order.unsatisfied_constraints == null ? { ...order, unsatisfied_constraints: [] } : order;
}
const priceChecks = new Set<string | undefined>(["order_hydration_drift.storefront_promotions_unchanged", "order_hydration_drift.invoice_preview_unchanged"]);
export class OrbOrderChanged extends BillingOrderFailure {
  constructor(readonly order: OrbOrder) { super(order); this.message = t(order.unsatisfied_constraints.some(({ name }) => priceChecks.has(name)) ? "vfMgld" : "Wq++Jf"); }
}
export function pendingOrbPurchase(applicationId: string, skuId: string, catalog?: "collectibles"): OrbPurchase | undefined {
  const tx = pendingPurchase(applicationId, skuId, catalog);
  if (tx && "order" in tx) return tx;
}
export class OrbPurchase {
  readonly scope: Pick<GameCheckout, "account" | "session" | "applicationId" | "testMode" | "testModeGeneration" | "catalog">;
  readonly loadId = crypto.randomUUID();
  order: OrbOrder | undefined;
  balance: number | undefined;
  applicationName = "";
  private sku: CommerceSKU | undefined;
  state: "review" | "pending" | "completed" = "review";
  private task: Promise<void> | undefined;
  constructor(readonly applicationId: string, readonly skuId: string, readonly catalog?: "collectibles", private readonly assertOffer?: () => void) {
    const testMode = !catalog && isApplicationInTestMode(applicationId);
    this.scope = { ...commerceAccount(), applicationId, catalog, testMode, testModeGeneration: testMode ? useApplicationTestMode.getState().authorizationGeneration : 0 };
  }
  get testMode(): boolean { return this.scope.testMode; }
  get itemName(): string | undefined { return this.sku?.name; }
  async prepare(): Promise<void> {
    guardGameCheckout(this.scope);
    if (this.task || this.state !== "review") throw new Error("This redemption is already in progress.");
    this.assertOffer?.();
    const [balance, applications, listing] = await Promise.all([
      api<{ balance: number }>("GET", "/users/@me/virtual-currency/balance"),
      this.catalog ? undefined : api<ApplicationRecord[]>("GET", "/applications/public", undefined, { application_ids: [this.applicationId] }),
      fetchCheckoutSKU(this.applicationId, this.skuId, this.scope, this.catalog),
    ]);
    guardGameCheckout(this.scope);
    if (!this.testMode && !(listing.flags & 4)) throw new Error("This item is no longer available.");
    const application = Array.isArray(applications) ? applications.find((entry) => entry.id === this.applicationId) : undefined;
    const name = this.catalog ? t("pWG4ze") : application?.name;
    if (typeof name !== "string") throw new Error("Discord did not return this game's application.");
    this.applicationName = name;
    this.sku = listing;
    if (!Number.isSafeInteger(balance?.balance) || balance.balance < 0) throw new Error("Discord did not return your Orbs balance.");
    this.balance = balance.balance;
    this.assertOffer?.();
    const order = await api<unknown>("POST", "/billing/orders", {
      order_line_items: [{ sku_id: this.skuId, quantity: 1, purchase_type: 1 }], billing_facet: { payment_gateway: 8 },
      ...(this.testMode ? { application_facet: { test_mode: true } } : {}),
    }, undefined, { context: { load_id: this.loadId } });
    guardGameCheckout(this.scope);
    this.adopt(readOrbOrder(order, this.skuId));
  }
  private adopt(order: OrbOrder): void {
    if (order.status === 2 || order.status === 4) {
      if (!reservePurchase(this)) throw new Error("Another purchase of this item is still awaiting confirmation.");
      this.state = "pending";
    }
    this.order = order;
  }
  async refresh(): Promise<void> {
    guardGameCheckout(this.scope);
    if (this.task) return this.task;
    if (!this.order || this.state !== "review") return;
    const latest = readOrbOrder(await api<unknown>("GET", `/billing/orders/${this.order.id}`), this.skuId);
    guardGameCheckout(this.scope);
    if (latest.id !== this.order.id) throw new Error("Discord returned a different order.");
    if (latest.status !== 1 && latest.status !== 5 && latest.status !== 2 && latest.status !== 4) throw new Error("This order can no longer be redeemed.");
    this.adopt(latest);
  }
  submit(): Promise<void> {
    guardGameCheckout(this.scope);
    if (this.task) return this.task;
    if (!this.order || this.balance == null) return Promise.reject(new Error("Review the order first."));
    if (this.state !== "review") return Promise.reject(new Error("This redemption is awaiting confirmation."));
    if (!reservePurchase(this)) return Promise.reject(new Error("Another purchase of this item is still awaiting confirmation."));
    this.task = this.sign().finally(() => { this.task = undefined; if (this.state === "review") releasePurchase(this); });
    return this.task;
  }
  private async sign(): Promise<void> {
    const original = this.order;
    if (!original) return;
    const recheck = !this.catalog ? captureGameEligibility(this.applicationId, this.skuId) : undefined;
    const latest = readOrbOrder(await api<unknown>("GET", `/billing/orders/${original.id}`), this.skuId);
    guardGameCheckout(this.scope);
    if (latest.id !== original.id) throw new Error("Discord returned a different order.");
    if (latest.status === 2 || latest.status === 4) { this.adopt(latest); return this.settle(); }
    if (latest.revision !== original.revision || latest.billing_facet.invoice_preview.total !== original.billing_facet.invoice_preview.total) { this.order = latest; throw new OrbOrderChanged(latest); }
    if (latest.status !== 1 && latest.status !== 5) throw new Error("This order can no longer be redeemed.");
    this.order = latest;
    if (latest.unsatisfied_constraints.length || latest.error) throw new BillingOrderFailure(latest);
    if (!this.testMode && (this.balance ?? 0) < latest.billing_facet.invoice_preview.total) throw new Error("You do not have enough Orbs.");
    const ownership = await checkoutOwnership(this.applicationId, this.skuId, this.scope, this.catalog);
    if (this.sku?.type !== 3 && ownership.owned) throw new Error("You already own this item.");
    guardGameCheckout(this.scope);
    recheck?.();
    this.assertOffer?.();
    this.state = "pending";
    try {
      const signed = readOrbOrder(await api<unknown>("POST", `/billing/orders/${original.id}/sign`, { expected_revision: latest.revision }, undefined, { context: { load_id: this.loadId } }), this.skuId);
      guardGameCheckout(this.scope);
      if (signed.id !== original.id) throw new Error("Discord returned a different order.");
      this.order = signed;
      if (this.order.status === 5 || this.order.status === 1) {
        this.state = "review";
        throw new BillingOrderFailure(this.order);
      }
    } catch (error) {
      guardGameCheckout(this.scope);
      if (error instanceof DiscordAPIError && (error.status === 400 || error.status === 409) && typeof error.body === "object" && error.body !== null && "id" in error.body && "status" in error.body) {
        let failed: OrbOrder;
        try { failed = readOrbOrder(error.body, this.skuId); } catch { this.state = "review"; throw error; }
        if (failed.id !== original.id) { this.state = "review"; throw error; }
        if (failed.status === 2 || failed.status === 4) { this.adopt(failed); return this.settle(); }
        this.order = failed; this.state = "review";
        throw error.status === 409 ? new OrbOrderChanged(failed) : new BillingOrderFailure(failed);
      }
      if (error instanceof DiscordAPIError && error.status >= 400 && error.status < 500) this.state = "review";
      throw error;
    }
    await this.settle();
  }
  check(): Promise<void> {
    guardGameCheckout(this.scope);
    if (this.task) return this.task;
    if (this.state !== "pending") return Promise.reject(new Error("There is no pending redemption to check."));
    this.task = this.settle().finally(() => { this.task = undefined; });
    return this.task;
  }
  private async settle(): Promise<void> {
    if (!this.order) return;
    const raw = await api<unknown>("GET", `/billing/orders/${this.order.id}/entitlements`);
    guardGameCheckout(this.scope);
    const receipt = readEntitlements(raw, this.applicationId);
    const ownership = await checkoutOwnership(this.applicationId, this.skuId, this.scope, this.catalog);
    guardGameCheckout(this.scope);
    if (!ownership.owned) return;
    const now = Date.now();
    const matches = (entry: (typeof receipt)[number]) => entry.sku_id === this.skuId && entry.user_id === this.scope.account &&
      entry.guild_id == null && (entry.type === 4) === this.testMode && activeEntitlement(entry, now, this.testMode);
    if (receipt.some((grant) => matches(grant) && (this.catalog || ownership.entitlements.some((row) => row.id === grant.id && matches(row))))) {
      this.state = "completed"; releasePurchase(this);
    }
  }
}
