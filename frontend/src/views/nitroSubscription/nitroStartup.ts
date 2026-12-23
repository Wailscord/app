import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { dismissDiscoveryObject, DiscoveryContent, isDiscoveryObjectDismissed } from "@/stores/discovery";
import { on } from "@/stores/dispatcher";
import { useStartupFacts } from "@/stores/startupFacts";
import { getCurrentUser } from "@/stores/user";
import { settingError } from "@/views/settings/prefs";
import { openPaymentAuthentication, type PendingPayment } from "./PaymentAuthentication";
import { openReverseTrial } from "./Winback";

const nitroApplication = "521842831262875670", reverseTrialOffer = "1268347360493174784", reverseTrialSource = 4;
interface Entitlement { id: string; application_id?: string; source_type?: number | null }

let paymentOpen = false, trialOpen = false;

on<{ pending_payments?: PendingPayment[] | null }>("READY", ({ pending_payments: payments }) => {
  const payment = payments?.[0], account = getCurrentUser()?.id;
  if (!payment || !account || paymentOpen) return;
  paymentOpen = true;
  const started = Date.now();
  openPaymentAuthentication(payment, account, () => {
    if (getCurrentUser()?.id !== account || started < signedOut) throw new DOMException("The account changed", "AbortError");
  }, () => { paymentOpen = false; });
});
let signedOut = 0;
on("LOGOUT", () => { signedOut = Date.now() + 1; paymentOpen = trialOpen = false; });

const onReverseTrial = () => (getCurrentUser()?.premium_state as { premium_source?: number } | undefined)?.premium_source === 3;
function showReverseTrial(kind: "initial" | "followup", object: string) {
  const content = kind === "initial" ? DiscoveryContent.ML_REVERSE_TRIAL_UPSELL_MODAL : DiscoveryContent.ML_REVERSE_TRIAL_FOLLOWUP_UPSELL_MODAL;
  if (trialOpen || isDiscoveryObjectDismissed(content, object)) return;
  trialOpen = true;
  openReverseTrial(kind, () => { trialOpen = false; void dismissDiscoveryObject(content, object).catch(settingError); });
}
on<Entitlement>("ENTITLEMENT_CREATE", (entitlement) => {
  if (entitlement.source_type === reverseTrialSource && onReverseTrial()) showReverseTrial("initial", entitlement.id);
});
on("CONNECTION_OPEN", () => {
  if (!onReverseTrial()) return;
  const account = getCurrentUser()?.id;
  void privatePanelSession(() => getCurrentUser()?.id === account).request<Entitlement[]>("GET", `/users/@me/applications/${nitroApplication}/entitlements`, undefined, { exclude_consumed: ["true"] })
    .then((rows) => { const trial = rows.find((row) => row.source_type === reverseTrialSource); if (trial && onReverseTrial()) showReverseTrial("initial", trial.id); }).catch(() => undefined);
});
let seenOffer: unknown;
useStartupFacts.subscribe(({ premiumOffer }) => {
  if (premiumOffer === seenOffer) return;
  seenOffer = premiumOffer;
  const trial = premiumOffer?.user_trial_offer;
  if (trial?.trial_id === reverseTrialOffer && !getCurrentUser()?.premium_type) showReverseTrial("followup", trial.id);
});

