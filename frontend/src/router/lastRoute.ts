import { cacheJSON, readJSON } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { getCurrentUserId } from "@/stores/user";

const key = (account: string) => `LastRoute:${account}`;

export function saveLastRoute(paths: string[]) {
  const account = getCurrentUserId();
  if (account) cacheJSON(key(account), paths);
}

export function savedLastRoute(): string[] {
  const account = getCurrentUserId();
  const paths = account ? readJSON<unknown>(key(account), null) : null;
  return Array.isArray(paths) ? paths.filter((path) => typeof path === "string" && path.startsWith("/channels/")) : [];
}

export function forgetLastRoute(account: string) {
  globalThis.localStorage?.removeItem(key(account));
}

on<{ isSwitchingAccount?: boolean } | null>("LOGOUT", (payload) => {
  const account = getCurrentUserId();
  if (account && !payload?.isSwitchingAccount) forgetLastRoute(account);
});
