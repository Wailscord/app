import { useSyncExternalStore } from "react";
import { on } from "./dispatcher";
import { getCurrentUserId, useUserStore } from "./user";
import { snowflake } from "@/utils";

export interface PendingFamilyConnection {
  readonly teenId: string;
  readonly linkCode: string;
}

const storageKey = (account: string) => `FamilyCenterPendingConnectionStore:${account}`;
const listeners = new Set<() => void>();
let owner: string | null = null;
let pending: PendingFamilyConnection | null = null;

function publish() { for (const listener of listeners) listener(); }
export function onPendingFamilyConnectionChange(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function valid(value: unknown): value is PendingFamilyConnection {
  if (!value || typeof value !== "object") return false;
  const { teenId, linkCode } = value as PendingFamilyConnection;
  return snowflake(teenId) &&
    typeof linkCode === "string" && linkCode.length > 0 && linkCode.length <= 2331 &&
    linkCode !== "." && linkCode !== ".." && !/[\u0000-\u001f\u007f]/.test(linkCode);
}
function restore(account: string) {
  owner = account;
  const raw = globalThis.localStorage?.getItem(storageKey(account));
  if (raw != null) {
    try {
      const saved: unknown = JSON.parse(raw);
      if (saved && typeof saved === "object" && "ownerId" in saved && saved.ownerId === account && valid(saved) && saved.teenId !== account) {
        pending = Object.freeze({ teenId: saved.teenId, linkCode: saved.linkCode });
      } else globalThis.localStorage?.removeItem(storageKey(account));
    } catch { globalThis.localStorage?.removeItem(storageKey(account)); }
  }
  publish();
}

export function getPendingFamilyConnection(): PendingFamilyConnection | null {
  return owner === getCurrentUserId() ? pending : null;
}

export function setPendingFamilyConnection(teenId: string, linkCode: string): PendingFamilyConnection | null {
  const account = getCurrentUserId();
  if (!account || teenId === account || !valid({ teenId, linkCode })) return null;
  owner = account;
  pending = Object.freeze({ teenId, linkCode });
  globalThis.localStorage?.setItem(storageKey(account), JSON.stringify({ ownerId: account, teenId, linkCode }));
  publish();
  return pending;
}

export function clearPendingFamilyConnection(expected?: PendingFamilyConnection): void {
  if (expected && getPendingFamilyConnection() !== expected) return;
  if (owner) globalThis.localStorage?.removeItem(storageKey(owner));
  pending = null;
  publish();
}

export function usePendingFamilyConnection() {
  return useSyncExternalStore(onPendingFamilyConnectionChange, getPendingFamilyConnection, () => null);
}

on("FAMILY_CENTER_PENDING_CONNECTION_CLEAR", () => clearPendingFamilyConnection());
on("LOGOUT", () => { clearPendingFamilyConnection(); owner = null; });
useUserStore.subscribe((state, previous) => {
  if (state.currentUserId !== previous.currentUserId) {
    clearPendingFamilyConnection();
    owner = null;
    if (state.currentUserId) restore(state.currentUserId);
  } else if (state.authSession !== previous.authSession && previous.authSession != null) {
    clearPendingFamilyConnection();
  }
});
const initialAccount = getCurrentUserId();
if (initialAccount) restore(initialAccount);
