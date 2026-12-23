import { t } from "@/i18n";
import { on } from "@/stores/dispatcher";
import { DiscordAPIError } from "@/stores/actions/messages";
import { snowflake } from "@/utils/snowflake";
import { appReceipt, purchaseAppSubscription, reconcileAppSubscription, type AppCheckout } from "../discoverApps/subscription";
import type { AppSubscription } from "../discoverApps/storeData";
import { loadRoleSubscriptions, purchaseRoleSubscription, type RoleCheckout, type RoleSubscription } from "../roleSubscriptions/data";
import type { ActivityPayment } from "./activityPayment";
import { billingAccess, billingSessionId, releaseNitro, reserveNitro } from "./data";
import { purchaseHosting, reconcileHosting, type HostingReceipt, type HostingReview } from "./hosting";
import { authenticatePayment, PaymentAuthenticationFailed, PaymentRedirectVerificationPending } from "./provider";
import { reconcileTrial, startTrial, trialReceipt, type TrialCheckout, type TrialReceipt } from "./trial";

export type SubscriptionReview = AppCheckout | RoleCheckout | TrialCheckout | HostingReview;
type Subscription = AppSubscription | RoleSubscription | TrialReceipt | HostingReceipt;
type Target = Pick<AppCheckout, "account" | "guildId" | "tier"> | Pick<RoleCheckout, "account" | "guildId"> |
  Pick<TrialCheckout, "account" | "offer"> | Pick<HostingReview, "account" | "order">;

interface PaymentChallenge { id: string; redirect?: string; initialized: boolean }
const transactions = new Map<string, SubscriptionPurchase>();
const purchaseKey = (target: Target) => "order" in target ? `hosting:${target.account}:${target.order.active?.subscriptionId ?? "new"}`
  : "offer" in target ? `nitro:${target.account}` : "tier" in target
  ? `app:${target.account}:${target.tier.sku.application_id}:${target.tier.group?.id}:${target.guildId ?? "@me"}`
  : `role:${target.account}:${target.guildId}`;
on(["READY", "LOGOUT"], () => transactions.clear());
on(["CONNECTION_CLOSED", "AUTH_SESSION_CHANGE"], () => {
  for (const [key, order] of transactions) if ("login" in order.checkout) transactions.delete(key);
});
export const pendingSubscription = (target: Target) => transactions.get(purchaseKey(target));

export class SubscriptionPurchase {
  state: "review" | "pending" | "complete" = "review";
  subscription: Subscription | undefined;
  private task: Promise<void> | undefined;
  private readonly session = billingSessionId();
  private authentication: PaymentChallenge | undefined;
  constructor(readonly checkout: SubscriptionReview) {}
  private assertAccess() {
    billingAccess(this.checkout.guildId, this.checkout.account, this.session);
    if ("tier" in this.checkout) this.checkout.assertCurrent(this.checkout.guildId);
    if ("login" in this.checkout) this.checkout.login.throwIfAborted();
  }
  private release() {
    if (transactions.get(purchaseKey(this.checkout)) === this) transactions.delete(purchaseKey(this.checkout));
    if ("offer" in this.checkout) releaseNitro(this);
  }
  private finish(subscription: Subscription): boolean {
    this.assertAccess();
    if ("order" in this.checkout) {
      if (subscription.type !== 4) return false;
    } else if ("offer" in this.checkout) {
      if (!("trial_id" in subscription) || subscription.type !== 1 || !trialReceipt(this.checkout, subscription)) return false;
    } else if ("tier" in this.checkout) {
      if (!("user_id" in subscription) || subscription.type !== 3 || !appReceipt(this.checkout, subscription)) return false;
    } else {
      const planId = this.checkout.listing.subscription_plans[0].id;
      if (subscription.type !== 2 || this.checkout.active && subscription.id !== this.checkout.active.id ||
        !(subscription.status === 1 && subscription.items.some((item) => item.plan_id === planId) ||
          subscription.renewal_mutations?.items.some((item) => item.plan_id === planId))) return false;
    }
    this.subscription = subscription;
    this.authentication = undefined;
    this.state = "complete";
    this.release();
    return true;
  }
  private async reconcile(current?: () => boolean): Promise<boolean> {
    const { checkout } = this;
    if ("order" in checkout) {
      const confirmed = await reconcileHosting(checkout, undefined, current);
      return !!confirmed && this.finish(confirmed);
    }
    if ("offer" in checkout || "tier" in checkout) {
      const subscription = "offer" in checkout ? await reconcileTrial(checkout) : await reconcileAppSubscription(checkout);
      return !!subscription && this.finish(subscription);
    }
    const catalog = await loadRoleSubscriptions(checkout.guildId, checkout.account);
    this.assertAccess();
    const candidates = catalog.subscriptions.filter((subscription) => subscription.type === 2 &&
      (checkout.active ? subscription.id === checkout.active.id : subscription.items.some((item) => item.plan_id === checkout.listing.subscription_plans[0].id)));
    return candidates.length === 1 && this.finish(candidates[0]);
  }
  private async authenticate(challenge: PaymentChallenge): Promise<"authenticated" | "pending"> {
    try {
      const status = await authenticatePayment(this.checkout.guildId, this.checkout.account, challenge.id,
        this.checkout.paymentSources.find((source) => source.id === this.checkout.paymentSourceId), challenge.redirect, (progress) => {
          if (progress.type === "redirect-ready") { challenge.redirect = progress.url; challenge.initialized = false; }
          else challenge.initialized = true;
        }, "order" in this.checkout ? this.checkout.assertCurrent : undefined);
      this.assertAccess();
      challenge.initialized = true;
      return status;
    } catch (error) {
      if (error instanceof PaymentRedirectVerificationPending) challenge.initialized = false;
      else if (error instanceof PaymentAuthenticationFailed) {
        this.authentication = undefined; this.state = "review"; this.release();
      }
      throw error;
    }
  }
  submit(acceptedTerms: boolean, activity?: ActivityPayment): Promise<void> {
    this.assertAccess();
    if (this.task) return this.task;
    const existing = pendingSubscription(this.checkout);
    if (this.state !== "review" || existing && existing !== this) return Promise.reject(new Error(t("TfxqUO")));
    if ("offer" in this.checkout) {
      try { reserveNitro(this); } catch (error) { return Promise.reject(error); }
    }
    transactions.set(purchaseKey(this.checkout), this);
    this.task = this.purchase(acceptedTerms, activity).finally(() => {
      this.task = undefined;
      if (this.state === "review") this.release();
    });
    return this.task;
  }
  private async purchase(acceptedTerms: boolean, activity?: ActivityPayment): Promise<void> {
    let subscription: Subscription;
    let hosted: HostingReceipt | undefined;
    const submitting = (pending = true) => { this.assertAccess(); this.state = pending ? "pending" : "review"; };
    try {
      if ("order" in this.checkout) {
        hosted = await purchaseHosting(this.checkout, acceptedTerms, submitting);
        if (!hosted) return;
        subscription = hosted;
      } else if ("offer" in this.checkout) {
        const result = await startTrial(this.checkout, acceptedTerms, submitting);
        if (!result) return;
        subscription = result;
      } else subscription = "tier" in this.checkout ? await purchaseAppSubscription(this.checkout, acceptedTerms, submitting, activity)
        : await purchaseRoleSubscription(this.checkout, acceptedTerms, submitting);
    } catch (error) {
      if (this.state !== "pending") throw error;
      this.assertAccess();
      if (error instanceof DiscordAPIError && (error.code === 100029 || error.code === 100047) && typeof error.body.payment_id === "string") {
        if ("order" in this.checkout && !snowflake(error.body.payment_id)) throw error;
        const challenge = { id: error.body.payment_id, redirect: typeof error.body.adyen_redirect_url === "string" ? error.body.adyen_redirect_url : undefined, initialized: false };
        this.authentication = challenge;
        if (await this.authenticate(challenge) === "authenticated" && !await this.reconcile()) throw new Error(t("TfxqUO"));
        return;
      }
      if (error instanceof DiscordAPIError && error.status >= 400 && error.status < 500 && error.status !== 408 &&
          error.code !== 100029 && error.code !== 100047 && !("order" in this.checkout && (error.status === 409 || error.body.payment_id))) this.state = "review";
      throw error;
    }
    if ("order" in this.checkout) {
      const confirmed = await reconcileHosting(this.checkout, hosted);
      if (confirmed) this.finish(confirmed);
    } else this.finish(subscription);
  }
  verify(current?: () => boolean): Promise<void> {
    this.assertAccess();
    if (this.task) return this.task;
    if (this.state === "complete") return Promise.resolve();
    if (this.state !== "pending") return Promise.reject(new Error(t("TfxqUO")));
    this.task = this.verifyPending(current).finally(() => { this.task = undefined; });
    return this.task;
  }
  private async verifyPending(current?: () => boolean): Promise<void> {
    if (await this.reconcile(current)) return;
    if (this.authentication && !this.authentication.initialized) {
      await this.authenticate(this.authentication);
      if (await this.reconcile(current)) return;
    }
    throw new Error(t("TfxqUO"));
  }
}
