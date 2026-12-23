import { t } from "@/i18n";
import { billingAccess, billingSessionId, type PaymentSource } from "@/views/billing/data";
import { api, DiscordAPIError } from "@/stores/actions/messages";
import { authenticatePayment, PaymentAuthenticationFailed, PaymentRedirectVerificationPending } from "@/views/billing/provider";
import { assignBoostSlots, BoostCurrencyChanged, BoostPriceChanged, boostPurchaseCompleted, loadBoostSlots, purchaseBoostSubscription, type BoostCheckout } from "./checkoutData";
import type { BoostSubscription } from "./policy";
import { purchasedBoostSlotIds } from "./policy";

export type BoostPurchaseState = "review" | "pending" | "complete";
interface PaymentChallenge {
  paymentId: string;
  source: PaymentSource | undefined;
  redirectURL: string | undefined;
  initialized: boolean;
}

export class BoostPurchaseTransaction {
  private currentState: BoostPurchaseState = "review";
  private subscription: BoostSubscription | undefined;
  private authentication: PaymentChallenge | undefined;
  private readonly slots: BoostSlotSettlement;
  get state(): BoostPurchaseState { return this.currentState; }
  constructor(readonly checkout: BoostCheckout, private readonly onStateChange?: (state: BoostPurchaseState) => void) {
    this.slots = new BoostSlotSettlement(checkout.guildId, checkout.account);
  }
  private setState(state: BoostPurchaseState) { this.currentState = state; this.onStateChange?.(state); }
  private async finish() {
    if (!this.subscription) return;
    await this.slots.finish(this.checkout, this.subscription.id);
    this.setState("complete");
  }
  private async resumeAuthentication(challenge: PaymentChallenge): Promise<"authenticated" | "pending"> {
    const checkout = this.checkout;
    try {
      const status = await authenticatePayment(checkout.guildId, checkout.account, challenge.paymentId, challenge.source, challenge.redirectURL, (progress) => {
        if (progress.type === "redirect-ready") { challenge.redirectURL = progress.url; challenge.initialized = false; }
        else challenge.initialized = true;
      });
      challenge.initialized = true;
      return status;
    } catch (error) {
      if (error instanceof PaymentRedirectVerificationPending) challenge.initialized = false;
      if (error instanceof PaymentAuthenticationFailed) { this.authentication = undefined; this.setState("review"); }
      throw error;
    }
  }
  private async loadPurchasedSubscription(): Promise<BoostSubscription | undefined> {
    const checkout = this.checkout;
    const subscriptions = await api<BoostSubscription[]>("GET", "/users/@me/billing/subscriptions", undefined, { with_gift_subscription: ["true"] });
    billingAccess(checkout.guildId, checkout.account, checkout.sessionId);
    const candidates = subscriptions.filter((subscription) => subscription.type === 1 &&
      (checkout.active ? subscription.id === checkout.active.id : !checkout.baselineSubscriptionIds.includes(subscription.id)) && boostPurchaseCompleted(subscription, checkout));
    return candidates.length === 1 ? candidates[0] : undefined;
  }
  async verify(): Promise<void> {
    const checkout = this.checkout;
    billingAccess(checkout.guildId, checkout.account, checkout.sessionId);
    if (this.state === "complete") return;
    if (!this.subscription) {
      this.subscription = await this.loadPurchasedSubscription();
      if (!this.subscription && this.authentication && !this.authentication.initialized) {
        await this.resumeAuthentication(this.authentication);
        this.subscription = await this.loadPurchasedSubscription();
      }
      if (!this.subscription) throw new Error(t("TfxqUO"));
      this.authentication = undefined;
    }
    await this.finish();
  }
  async submit(accepted: boolean): Promise<void> {
    if (this.state !== "review") throw new Error(t("TfxqUO"));
    const checkout = this.checkout;
    try {
      const subscription = await purchaseBoostSubscription(checkout, accepted, () => this.setState("pending"));
      if (boostPurchaseCompleted(subscription, checkout)) { this.subscription = subscription; await this.finish(); }
    } catch (error) {
      if (this.subscription) throw error;
      if (error instanceof BoostPriceChanged || error instanceof BoostCurrencyChanged) { this.setState("review"); throw error; }
      if (!(error instanceof DiscordAPIError && (error.code === 100029 || error.code === 100047) && typeof error.body.payment_id === "string")) {
        if (error instanceof DiscordAPIError && error.status >= 400 && error.status < 500) this.setState("review");
        throw error;
      }
      const challenge = { paymentId: error.body.payment_id,
        source: checkout.paymentSources.find((source) => source.id === checkout.paymentSourceId),
        redirectURL: typeof error.body.adyen_redirect_url === "string" ? error.body.adyen_redirect_url : undefined, initialized: false };
      this.authentication = challenge;
      if (await this.resumeAuthentication(challenge) === "authenticated") await this.verify();
    }
  }
}

export class BoostSlotSettlement {
  private ids: readonly string[] | undefined;
  private readonly session = billingSessionId();
  constructor(private readonly guildId: string, private readonly account: string) {}
  async finish(checkout: BoostCheckout | undefined, subscriptionId: string | undefined, selectedIds?: readonly string[]): Promise<void> {
    billingAccess(this.guildId, this.account, this.session);
    if (!this.ids) {
      if (selectedIds) this.ids = selectedIds;
      else {
        if (!checkout || !subscriptionId) throw new Error(t("TfxqUO"));
        const slots = await loadBoostSlots(this.guildId, this.account);
        billingAccess(this.guildId, this.account, this.session);
        const ids = purchasedBoostSlotIds(checkout.allocation, slots, subscriptionId);
        if (!ids) throw new Error(t("TfxqUO"));
        this.ids = ids;
      }
    }
    await assignBoostSlots(this.guildId, this.account, this.ids);
    billingAccess(this.guildId, this.account, this.session);
  }
}
