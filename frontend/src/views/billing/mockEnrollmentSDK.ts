import { mockState } from "@/platform/mock/state";
import { dispatch } from "@/platform/mock/emitter";
import type { MockEnrollmentOutcome } from "@/platform/mock/fixtures/paymentEnrollment";
import { PaymentEnrollmentCanceled, PaymentEnrollmentPending, type EnrollmentMethod, type PaymentSourceEnrollment } from "./enrollment";
import type { HostedEnrollment } from "./enrollmentSDK";

export function createMockHostedEnrollment(method: EnrollmentMethod, enrollment: PaymentSourceEnrollment, mount: HTMLElement): HostedEnrollment {
  const select = document.createElement("select");
  select.setAttribute("aria-label", "Mock authorization outcome");
  for (const [value, label] of [["approved", "Mock approved"], ["canceled", "Mock canceled"], ["declined", "Mock declined"], ["pending", "Mock pending"]]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    select.append(option);
  }
  mount.replaceChildren(select);
  return {
    async authorize(signal) {
      enrollment.assertAccess();
      if (signal.aborted || select.value === "canceled") throw new PaymentEnrollmentCanceled();
      if (select.value === "pending" && method.gateway !== 5) throw new PaymentEnrollmentPending();
      const state = mockState().paymentEnrollment;
      const token = `mock_enrollment_token_${state.sequence++}`;
      const bank = [5, 15, 16].includes(method.type) ? "mock_bank" : undefined;
      state.tokens.set(token, { type: method.type, outcome: select.value as MockEnrollmentOutcome, bank });
      const account = { 2: "mock-payer@example.invalid", 11: "mock-payer", 17: "$mock-payer" }[method.type as number];
      return { token, bank, account, ...(method.type === 20 ? { pix: { tax_id: "mock-tax-id" } } : {}) };
    },
    destroy() { select.remove(); },
  };
}

export function finishMockPaymentAuthorization(enrollment: PaymentSourceEnrollment, approved: boolean): void {
  enrollment.assertAccess();
  const bridgeState = enrollment.pendingState;
  if (!bridgeState) throw new Error("No mock payment authorization is pending");
  const state = mockState();
  const redirect = state.paymentEnrollment.redirects.get(bridgeState);
  if (!redirect || redirect.completed) return;
  if (approved) state.paymentSources.push(redirect.source);
  redirect.completed = true;
  dispatch("BILLING_POPUP_BRIDGE_CALLBACK", { payment_source_type: redirect.type, state: bridgeState, path: approved ? "success" : "cancel",
    query: approved ? { payment_source_id: redirect.source.id } : {} });
}
