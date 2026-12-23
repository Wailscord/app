import { cacheJSON, readJSON } from "./core";
import { on } from "./dispatcher";
import { isBlocked, isIgnored } from "./relationship";
import { getCurrentUserId } from "./user";

export type Restriction = "blocked" | "ignored";
export type RestrictedPeers = ReadonlyMap<string, Restriction>;

export function restriction(id: string): Restriction | undefined {
  return isBlocked(id) ? "blocked" : isIgnored(id) ? "ignored" : undefined;
}

const hour = 3_600_000;
const key = (account: string) => `shared-spaces-warning-storage:${account}`;
interface Dismissals {
  globalDismissTimestamp?: number;
  userDismissTimestamps?: Record<string, number>;
  channelDismissTimestamps?: Record<string, number>;
}
let saved: { account: string; value: Dismissals } | undefined;
on(["READY", "LOGOUT"], () => { saved = undefined; });

function dismissals(account: string) {
  if (saved?.account === account) return saved.value;
  let value: Dismissals;
  try { value = readJSON<Dismissals | null>(key(account), null) ?? {}; }
  catch { value = {}; }
  saved = { account, value };
  return value;
}

function recent(timestamp: number | undefined, now: number, duration: number) {
  return typeof timestamp === "number" && timestamp <= now && timestamp > now - duration;
}

export function needsVoiceWarning(ids: Iterable<string>) {
  const account = getCurrentUserId();
  if (!account) return true;
  const last = dismissals(account);
  const now = Date.now();
  if (recent(last.globalDismissTimestamp, now, hour)) return false;
  for (const id of ids) if (!recent(last.userDismissTimestamps?.[id], now, 48 * hour)) return true;
  return false;
}

export function groupWarningDismissed(id: string) {
  const account = getCurrentUserId();
  return !!account && recent(dismissals(account).channelDismissTimestamps?.[id], Date.now(), 72 * hour);
}

function unexpired(entries: Record<string, number> | undefined, now: number, duration: number) {
  const result: Record<string, number> = {};
  for (const [id, timestamp] of Object.entries(entries ?? {})) {
    if (recent(timestamp, now, duration)) result[id] = timestamp;
  }
  return result;
}

function acknowledge(target: { group: string } | { peers: Iterable<string> }) {
  const account = getCurrentUserId();
  if (!account) return;
  const now = Date.now();
  const last = dismissals(account);
  const users = unexpired(last.userDismissTimestamps, now, 48 * hour);
  const channels = unexpired(last.channelDismissTimestamps, now, 72 * hour);
  let global = last.globalDismissTimestamp;
  if ("group" in target) channels[target.group] = now;
  else {
    global = now;
    for (const id of target.peers) users[id] = now;
  }
  const value = { globalDismissTimestamp: global, userDismissTimestamps: users, channelDismissTimestamps: channels };
  saved = { account, value };
  cacheJSON(key(account), value);
}

export const acknowledgeVoicePeers = (peers: Iterable<string>) => acknowledge({ peers });
export const acknowledgeGroupWarning = (group: string) => acknowledge({ group });
