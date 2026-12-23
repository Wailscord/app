import { useEffect } from "react";
import { t } from "@/i18n";
import { api } from "@/stores/actions/messages";
import { defineStore, touch, type Versioned } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { getCurrentUserId } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";

type Result = "eligible" | "ineligible";
type Signal = Result | "success" | "failure";
interface Check {
  applicationId: string;
  account: string;
  state: "checking" | Result | "error" | "timeout";
  timer?: ReturnType<typeof setTimeout>;
  interactionId?: string;
  early?: Map<string, Signal>;
}
const useChecks = defineStore<Versioned & { entries: Map<string, Check> }>(() => ({ v: 0, entries: new Map() }));
const awaiting = new Set<Check>();
function stop(check: Check) {
  awaiting.delete(check);
  clearTimeout(check.timer);
  check.timer = undefined;
}
function finish(check: Check, state: Check["state"]) {
  stop(check);
  if (state !== "timeout") check.early = undefined;
  check.state = state;
  touch(useChecks);
}
export function clearGameEligibility() {
  const { entries } = useChecks.getState();
  if (!entries.size) return;
  for (const check of entries.values()) stop(check);
  entries.clear();
  touch(useChecks);
}
on(["READY", "LOGOUT"], clearGameEligibility);
export function invalidateGameEligibility(applicationId: string, skuId: string) {
  const { entries } = useChecks.getState();
  const check = entries.get(skuId);
  if (check?.applicationId !== applicationId) return;
  stop(check);
  entries.delete(skuId);
  touch(useChecks);
}

function receive(check: Check, id: string, signal: Signal) {
  if (!check.interactionId) {
    const early = check.early ??= new Map<string, Signal>();
    const previous = early.get(id);
    if (previous && (previous !== "success" || signal === "failure")) return;
    if (!previous && early.size >= 25) {
      const oldest = early.keys().next();
      if (!oldest.done) early.delete(oldest.value);
    }
    early.set(id, signal);
  } else if (check.interactionId === id) {
    if (signal === "success") awaiting.delete(check);
    else finish(check, signal === "failure" ? "error" : signal);
  }
}
for (const signal of ["success", "failure"] as const) {
  on<{ id: string }>(`INTERACTION_${signal.toUpperCase()}`, ({ id }) => {
    if (!awaiting.size || !snowflake(id)) return;
    for (const check of awaiting) receive(check, id, signal);
  });
}
interface Answer { interaction_id: string; recipient_id: string; sku_id: string; application_id: string; eligible: boolean }
on<Answer>("SOCIAL_LAYER_SKU_PURCHASE_ELIGIBILITY_RESPONSE", (event) => {
  const check = useChecks.getState().entries.get(event.sku_id);
  if (!check || check.applicationId !== event.application_id || check.account !== event.recipient_id ||
    check.account !== getCurrentUserId() || typeof event.eligible !== "boolean" || !snowflake(event.interaction_id)) return;
  if (check.state === "checking" || check.state === "timeout") receive(check, event.interaction_id, event.eligible ? "eligible" : "ineligible");
});

export async function checkGameEligibility(applicationId: string, skuId: string): Promise<void> {
  const account = getCurrentUserId();
  const { entries } = useChecks.getState();
  const previous = entries.get(skuId);
  if (!account || !snowflake(applicationId) || !snowflake(skuId) || previous &&
    (previous.applicationId !== applicationId || previous.state !== "error" && previous.state !== "timeout")) return;
  const check: Check = { applicationId, account, state: "checking" };
  entries.set(skuId, check);
  awaiting.add(check);
  check.timer = setTimeout(() => finish(check, "timeout"), 5000);
  touch(useChecks);
  let response: { interaction_id: string };
  try {
    response = await api("POST", `/partner-sdk/applications/${applicationId}/storefront/skus/${skuId}/eligibility`);
  } catch {
    if (entries.get(skuId) === check) finish(check, "error");
    return;
  }
  if (entries.get(skuId) !== check || check.account !== getCurrentUserId()) return;
  if (!snowflake(response?.interaction_id)) return finish(check, "error");
  check.interactionId = response.interaction_id;
  const early = check.early?.get(check.interactionId);
  check.early = undefined;
  if (early) receive(check, check.interactionId, early);
}

export function gameEligibility(applicationId: string, skuId: string) {
  const check = useChecks.getState().entries.get(skuId);
  return check?.applicationId === applicationId && check.account === getCurrentUserId() ? check.state : undefined;
}
export function useGameEligibility(applicationId: string, skuId: string, mode?: "details" | "review") {
  const state = useChecks(() => gameEligibility(applicationId, skuId));
  const missing = state == null;
  useEffect(() => {
    if (mode && (missing || mode === "details")) void checkGameEligibility(applicationId, skuId);
  }, [applicationId, skuId, mode, missing]);
  return state;
}
export function useGameReviewEligibility(applicationId: string, skuId: string, review: boolean) {
  const state = useGameEligibility(applicationId, skuId, review ? "review" : undefined);
  return { checking: review && (state == null || state === "checking"), denied: review && state === "ineligible" };
}

export function captureGameEligibility(applicationId: string, skuId: string) {
  const entry = useChecks.getState().entries.get(skuId);
  function recheck() {
    const state = gameEligibility(applicationId, skuId);
    if (state === "ineligible") throw new Error(t("IqlPbQ"));
    if (state === "checking") throw new Error("Wait for Discord to check this item's eligibility.");
    if (entry !== useChecks.getState().entries.get(skuId)) throw new Error("Eligibility changed. Review the item again.");
  }
  recheck();
  return recheck;
}
