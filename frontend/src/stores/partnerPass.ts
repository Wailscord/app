import { useEffect, useState } from "react";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { useCurrentUser } from "./user";
import { rewardAccess, promotionTier, type RewardAccess } from "./actions/giftPromotions";
import { DiscordAPIError } from "./actions/messages";
import { privatePanelSession, type PrivatePanelSession } from "./actions/privatePanelSession";
import { defineStore } from "./core";
import { on } from "./dispatcher";

const passSKU = "1476683556242718862", nitroApplication = "521842831262875670";
const perkPath = "/users/@me/partner-perks/1", notActivated = 10138;
const ACTIVATED = 3, REMOVING = 6;
const pendingRemoval: readonly unknown[] = [3, 5, 8];
const redirectLifetime = 5 * 60_000;

interface PassEntitlement { sku_id: string; deleted?: boolean; ends_at?: string | null; fulfillment_status?: number | null }
interface Activation { state: number; redirect?: { url: string } | null }
export type PassStatus = "open" | "claiming" | "claimed" | "removing";

export const usePartnerPass = defineStore(() => ({ v: 0, known: false, busy: false, state: null as number | null, redirect: null as string | null, fetchedAt: 0 }));

export function entitlementState({ sku_id, deleted, ends_at: end, fulfillment_status: status }: PassEntitlement): number | null {
  if (sku_id !== passSKU || deleted) return null;
  if (!end || Date.parse(end) > Date.now()) return ACTIVATED;
  return pendingRemoval.includes(status) ? REMOVING : null;
}

export function passStatus(state: number | null): PassStatus {
  switch (state) {
    case 1: case 2: return "claiming";
    case ACTIVATED: return "claimed";
    case REMOVING: return "removing";
    default: return "open";
  }
}

on<PassEntitlement>(["ENTITLEMENT_CREATE", "ENTITLEMENT_UPDATE"], (entitlement) => {
  if (entitlement.sku_id === passSKU) usePartnerPass.setState({ known: true, state: entitlementState(entitlement), redirect: null });
});
on<PassEntitlement>("ENTITLEMENT_DELETE", ({ sku_id }) => {
  if (sku_id === passSKU) usePartnerPass.setState({ known: true, state: null, redirect: null });
});

function store({ state, redirect }: Activation) {
  usePartnerPass.setState({ known: true, state, redirect: redirect?.url ?? null, fetchedAt: Date.now() });
}

export async function loadPartnerPass(session: PrivatePanelSession) {
  if (usePartnerPass.getState().busy) return;
  usePartnerPass.setState({ busy: true });
  try {
    if (!usePartnerPass.getState().known) {
      const rows = await session.request<PassEntitlement[]>("GET", `/users/@me/applications/${nitroApplication}/entitlements`, undefined, { exclude_consumed: ["true"] });
      const states = rows.map(entitlementState);
      const state = states.includes(ACTIVATED) ? ACTIVATED : states.includes(REMOVING) ? REMOVING : null;
      if (state) usePartnerPass.setState({ known: true, state });
    }
    const { known, state } = usePartnerPass.getState();
    if (!known || state === REMOVING) store(await session.request<Activation>("GET", `${perkPath}/activation-status`));
  } catch (error) {
    session.assertCurrent();
    usePartnerPass.setState(error instanceof DiscordAPIError && error.code === notActivated ? { known: true, state: null, redirect: null, fetchedAt: 0 } : { known: true });
  } finally { usePartnerPass.setState({ busy: false }); }
}

async function change(run: () => Promise<void>) {
  if (usePartnerPass.getState().busy) return;
  usePartnerPass.setState({ busy: true });
  try { await run(); }
  catch (error) {
    if (!(error instanceof DOMException && error.name === "AbortError")) showToast(t("F8FvUy"), { kind: "error" });
  } finally { usePartnerPass.setState({ busy: false }); }
}

export async function claimPartnerPass(session: PrivatePanelSession): Promise<string | null> {
  const { redirect, fetchedAt } = usePartnerPass.getState();
  if (redirect && Date.now() - fetchedAt < redirectLifetime) return redirect;
  let url: string | null = null;
  await change(async () => {
    const activation = await session.request<Activation>("POST", perkPath, {});
    store(activation);
    url = activation.redirect?.url ?? null;
  });
  return url;
}

export function removePartnerPass(session: PrivatePanelSession) {
  return change(async () => {
    await session.request("DELETE", perkPath);
    usePartnerPass.setState({ known: true, state: REMOVING, redirect: null, fetchedAt: 0 });
  });
}

export function useRewardAccess(enabled: boolean): RewardAccess | undefined {
  const user = useCurrentUser();
  const [access, setAccess] = useState<RewardAccess>();
  const tier = user && promotionTier(user);
  useEffect(() => {
    setAccess(undefined);
    if (!enabled || !tier) return;
    let active = true;
    rewardAccess(privatePanelSession(() => active), tier).then((value) => { if (active) setAccess(value); }, () => {});
    return () => { active = false; };
  }, [enabled, tier]);
  return access;
}
