import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DiscordAPIError } from "@/stores/actions/messages";
import { emit } from "@/stores/dispatcher";
import { useFamilyCenter } from "@/stores/familyCenter";
import { useUserStore } from "@/stores/user";
import { useLurkingStore } from "@/stores/lurking";
import { BillingOrderNotice } from "./BillingNotice";
import { billingConstraintMessage, billingError, billingOrderConstraint, billingSessionId, BillingOrderFailure, currentBillingError, type BillingConstraint, type BillingOrder } from "./data";

vi.mock("@/platform/native", () => ({ DiscordService: { request: vi.fn() }, isMock: false, proxied: (url: string) => url }));
const spendingMessage = "This purchase would put you over your monthly spending cap. Ask your guardian to increase it, or try again next month.";
function order(constraints: BillingConstraint[] = [], revision = 2, status = 1): BillingOrder {
  return { id: "order", revision, status, unsatisfied_constraints: constraints };
}
function orderMessage(current: BillingOrder): string | undefined {
  const constraint = billingOrderConstraint(current);
  return constraint && billingConstraintMessage(constraint);
}
function snapshot() {
  Object.assign(useUserStore.getInitialState(), useUserStore.getState());
  Object.assign(useFamilyCenter.getInitialState(), useFamilyCenter.getState());
  Object.assign(useLurkingStore.getInitialState(), useLurkingStore.getState());
}
beforeEach(() => { emit("READY", { user: { id: "account", username: "Viewer" }, guilds: [], session_id: "billing-notices" }); snapshot(); });
afterEach(() => { emit("LOGOUT", {}); snapshot(); });

test.each([
  [100150, spendingMessage], [100151, spendingMessage],
  [100166, "Purchases are currently unavailable for your account due to regional age requirements."],
  [50035, "The offline store rejected this payment."],
] as const)("billing failure %s retains the native meaning without turning into success", (code, expected) => {
  expect(billingError(new DiscordAPIError(400, { code, message: "The offline store rejected this payment." }))).toBe(expected);
});
test.each([[1035, 100151], [1036, 100150], [1030, 100166]] as const)("order reason %s maps to billing failure %s", (reason_code, code) => {
  const failure = new BillingOrderFailure(order([{ reason_code }]));
  expect(failure.code).toBe(code);
  expect(failure.status).toBe(400);
  expect(failure.message).toBe(reason_code === 1030 ? "Purchases are currently unavailable for your account due to regional age requirements." : spendingMessage);
});
test("purchase restriction controls the signing error while the first non-actionable spend constraint controls the notice", () => {
  const current = order([{ reason_code: 1030, message: "Regional restriction" }, { reason_code: 1036 }, { reason_code: 1035 }]);
  expect(new BillingOrderFailure(current).code).toBe(100166);
  expect(billingOrderConstraint(current)?.reason_code).toBe(1036);
  expect(orderMessage(current)).toBe(spendingMessage);
});
test("actionable constraints, balance shortfalls and hydration drift cannot replace a blocking spend notice", () => {
  const current = order([{ reason_code: 1035, actionable: true }, { reason_code: 1000 }, { reason_code: 1037 },
    { reason_code: 9876, message: "Server eligibility check failed." }, { reason_code: 1036 }]);
  expect(orderMessage(current)).toBe(spendingMessage);
  current.unsatisfied_constraints.pop();
  expect(orderMessage(current)).toBe("Server eligibility check failed.");
  current.unsatisfied_constraints.pop();
  expect(billingOrderConstraint(current)).toBeUndefined();
});
test.each([0, 2, 3, 4])("order status %s does not display a stale blocking constraint", (status) => {
  expect(billingOrderConstraint(order([{ reason_code: 1035 }], 2, status))).toBeUndefined();
});
test("the first spend reason remains authoritative when multiple spend reasons are returned", () => {
  expect(new BillingOrderFailure(order([{ reason_code: 1036 }, { reason_code: 1035 }])).code).toBe(100150);
  expect(new BillingOrderFailure(order([{ reason_code: 1035 }, { reason_code: 1036 }])).code).toBe(100151);
});
test("unknown order errors and raw messages remain failures", () => {
  const unknown = order([{ reason_code: 9876, message: "The offer expired on the server." }]);
  const failure = new BillingOrderFailure(unknown);
  expect(failure.code).toBeUndefined();
  expect(failure.message).toBe("The offer expired on the server.");
  const explicit = order(); explicit.error = { code: 4001, message: "The payment was declined." };
  expect(new BillingOrderFailure(explicit).message).toBe("The payment was declined.");
  const unrecognized = order(); unrecognized.error = { code: 9999, billing_error_code: 100151, message: "Unrecognized order error" };
  expect(new BillingOrderFailure(unrecognized).code).toBeUndefined();
  expect(new BillingOrderFailure(unrecognized).message).toBe("Something went wrong while processing your request, please try again!");
});
test("signing failures clear only when the same account receives a newer order revision or another order", () => {
  const current = order();
  const failure = { error: new BillingOrderFailure(current), account: "account", session: 7 };
  expect(currentBillingError(failure, "account", 7, current)).not.toBe("");
  expect(currentBillingError(failure, "account", 7, order([], 1))).not.toBe("");
  expect(currentBillingError(failure, "account", 7, order([], 3))).toBe("");
  expect(currentBillingError(failure, "account", 7, { ...current, id: "other-order" })).toBe("");
  expect(currentBillingError(failure, "other-account", 7, current)).toBe("");
  expect(currentBillingError(failure, "account", 8, current)).toBe("");
});
test("a visible constraint notice replaces signing and spend errors without hiding unrelated failures", () => {
  const current = order([{ reason_code: 1035 }]);
  const failure = { error: new BillingOrderFailure(current), account: "account", session: 7 };
  expect(currentBillingError(failure, "account", 7, current)).toBe("");
  expect(currentBillingError({ ...failure, error: new DiscordAPIError(400, { code: 100150 }) }, "account", 7, current)).toBe("");
  expect(currentBillingError({ ...failure, error: new Error("Offline connection lost") }, "account", 7, current)).toBe("Offline connection lost");
  const paymentRequired = order([{ reason_code: 1046, message: "Choose a payment source." }]);
  expect(currentBillingError({ ...failure, error: new BillingOrderFailure(paymentRequired) }, "account", 7, paymentRequired)).toBe("Choose a payment source.");
});
test("guardian recovery appears only for canonical active parent links, not parent-view child links", () => {
  const current = order([{ reason_code: 1035 }]);
  const scope = { account: "account", session: billingSessionId() };
  const link = { user_id: "linked", requestor_id: "account", link_status: 2, link_type: 2, created_at: "", updated_at: "" };
  useFamilyCenter.setState({ links: [link], ageGroup: "adult" }); snapshot();
  expect(renderToStaticMarkup(<BillingOrderNotice order={current} scope={scope} />)).not.toContain("<a");
  useFamilyCenter.setState({ links: [{ ...link, link_type: 1 }] }); snapshot();
  const html = renderToStaticMarkup(<BillingOrderNotice order={current} scope={scope} />);
  expect(html).toContain('href="/settings/family-center"');
  expect(html).toContain("Ask your guardian</a>");
  useFamilyCenter.setState({ links: [{ ...link, link_type: 1, link_status: 1 }] }); snapshot();
  expect(renderToStaticMarkup(<BillingOrderNotice order={current} scope={scope} />)).not.toContain("<a");
});
test("an unknown blocking constraint without a server message retains the native failure notice", () => {
  const scope = { account: "account", session: billingSessionId() };
  expect(renderToStaticMarkup(<BillingOrderNotice order={order([{ reason_code: 9876 }])} scope={scope} />))
    .toContain("An issue has occurred with your purchase. Please wait and try again.");
});
test("a failed server order displays its own error without a successful invoice or entitlement fallback", () => {
  const current = order([], 2, 5);
  current.error = { code: 4001, message: "The offline issuer declined this payment." };
  const scope = { account: "account", session: billingSessionId() };
  expect(renderToStaticMarkup(<BillingOrderNotice order={current} scope={scope} />)).toContain("The offline issuer declined this payment.");
  const failure = { error: new BillingOrderFailure(current), account: "account", session: 7 };
  expect(currentBillingError(failure, "account", 7, current)).toBe("");
  current.error = { code: 1003, billing_error_code: 100166, message: "Server purchase restriction" };
  expect(renderToStaticMarkup(<BillingOrderNotice order={current} scope={scope} />)).toContain("Purchases are currently unavailable for your account due to regional age requirements.");
});
test("order notices cannot survive an account or session replacement", () => {
  const current = order([{ reason_code: 1035 }]);
  const scope = { account: "account", session: billingSessionId() };
  expect(renderToStaticMarkup(<BillingOrderNotice order={current} scope={scope} />)).toContain("monthly spending cap");
  emit("READY", { user: { id: "other-account", username: "Other viewer" }, guilds: [], session_id: "replacement" }); snapshot();
  expect(renderToStaticMarkup(<BillingOrderNotice order={current} scope={scope} />)).toBe("");
  expect(renderToStaticMarkup(<BillingOrderNotice order={current} scope={{ account: "other-account", session: scope.session }} />)).toBe("");
});
