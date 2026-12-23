import { useEffect } from "react";
import { api } from "@/stores/actions/messages";
import { defineStore } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { getCurrentUserId } from "@/stores/user";
import { billingAccess, billingError, billingSessionId } from "@/views/billing/data";
import type { BoostSlot } from "./model";

const useStore = defineStore(() => ({
  v: 0, slots: [] as BoostSlot[], status: "idle" as "idle" | "loading" | "ready" | "error", error: "",
}));
let request: Promise<void> | undefined;

on(["READY", "LOGOUT"], () => {
  request = undefined;
  useStore.setState({ slots: [], status: "idle", error: "" });
});
on<BoostSlot>(["USER_PREMIUM_GUILD_SUBSCRIPTION_SLOT_CREATE", "USER_PREMIUM_GUILD_SUBSCRIPTION_SLOT_UPDATE"], updateBoostSlot);

export function updateBoostSlot(slot: BoostSlot) {
  const { slots, status } = useStore.getState();
  if (status === "idle") return;
  const known = slots.some((item) => item.id === slot.id);
  useStore.setState({ slots: known ? slots.map((item) => item.id === slot.id ? slot : item) : [...slots, slot] });
}

export function refreshBoostSlots(): Promise<void> {
  const account = getCurrentUserId();
  if (!account) return Promise.resolve();
  const session = billingSessionId();
  if (useStore.getState().status !== "ready") useStore.setState({ status: "loading", error: "" });
  const pending = api<BoostSlot[]>("GET", "/users/@me/guilds/premium/subscription-slots").then((slots) => {
    billingAccess(null, account, session);
    if (request === pending) useStore.setState({ slots, status: "ready", error: "" });
  }).catch((error: unknown) => {
    if (request === pending) useStore.setState({ status: "error", error: billingError(error) });
  });
  request = pending;
  return pending;
}

export function useBoostSlots(): { slots: BoostSlot[]; status: "loading" | "ready" | "error"; error: string; retry(): void } {
  const { slots, status, error } = useStore();
  useEffect(() => { if (status === "idle") void refreshBoostSlots(); }, [status]);
  return { slots, error, status: status === "idle" ? "loading" : status, retry: () => void refreshBoostSlots() };
}
