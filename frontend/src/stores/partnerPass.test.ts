import { afterEach, expect, test, vi } from "vitest";
import { DiscordAPIError } from "./actions/messages";
import type { PrivatePanelSession } from "./actions/privatePanelSession";
import { resetStores } from "./core";
import { claimPartnerPass, entitlementState, loadPartnerPass, removePartnerPass, usePartnerPass } from "./partnerPass";

vi.mock("@/platform/native", () => ({ DiscordService: {}, isMock: false, proxied: (url: string) => url }));
vi.mock("@/extensions/registry", () => ({ showToast: vi.fn() }));
const sku_id = "1476683556242718862", past = "2020-01-01T00:00:00Z";
afterEach(() => resetStores());

function session(answers: Record<string, unknown>) {
  const calls: string[] = [];
  const current: PrivatePanelSession = { account: "1", assertCurrent: vi.fn(), async request<T>(method: string, path: string) {
    const call = `${method} ${path.split("/").slice(-1)}`;
    calls.push(call);
    const answer = answers[call];
    if (answer instanceof Error) throw answer;
    return answer as T;
  } };
  return { calls, current };
}

test("only the partner pass counts, and an ended one stays until its removal is fulfilled", () => {
  expect(entitlementState({ sku_id: "2" })).toBeNull();
  expect(entitlementState({ sku_id })).toBe(3);
  expect(entitlementState({ sku_id, deleted: true })).toBeNull();
  expect(entitlementState({ sku_id, ends_at: past, fulfillment_status: 5 })).toBe(6);
  expect(entitlementState({ sku_id, ends_at: past, fulfillment_status: 6 })).toBeNull();
});

test("an active entitlement needs no status request, and an unknown activation can be claimed once per redirect", async () => {
  const owned = session({ "GET entitlements": [{ sku_id }] });
  await loadPartnerPass(owned.current);
  expect(owned.calls).toEqual(["GET entitlements"]);
  expect(usePartnerPass.getState()).toMatchObject({ known: true, state: 3, busy: false });
  resetStores();
  const { calls, current } = session({ "GET entitlements": [], "GET activation-status": new DiscordAPIError(404, { code: 10138 }),
    "POST 1": { state: 2, redirect: { url: "https://example.test/go" } } });
  await loadPartnerPass(current);
  expect(usePartnerPass.getState()).toMatchObject({ known: true, state: null });
  expect(await claimPartnerPass(current)).toBe("https://example.test/go");
  expect(await claimPartnerPass(current)).toBe("https://example.test/go");
  expect(calls.filter((call) => call === "POST 1")).toHaveLength(1);
});

test("a refused removal keeps the pass", async () => {
  usePartnerPass.setState({ known: true, state: 3 });
  await removePartnerPass(session({ "DELETE 1": new DiscordAPIError(500, {}) }).current);
  expect(usePartnerPass.getState()).toMatchObject({ state: 3, busy: false });
  await removePartnerPass(session({}).current);
  expect(usePartnerPass.getState().state).toBe(6);
});
