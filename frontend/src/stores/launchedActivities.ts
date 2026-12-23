import { readJSON, writeJSON } from "./core";
import { getCurrentUserId } from "./user";

const key = (account: string) => `wailscord:launched-activities:${account}`;

function launched(account: string): string[] {
  const ids = readJSON<unknown>(key(account), []);
  return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
}

export function activityLaunchedBefore(applicationId: string): boolean {
  const account = getCurrentUserId();
  return !!account && launched(account).includes(applicationId);
}

export function rememberActivityLaunch(applicationId: string): void {
  const account = getCurrentUserId();
  if (!account) return;
  const ids = launched(account);
  if (!ids.includes(applicationId)) writeJSON(key(account), [...ids, applicationId]);
}
