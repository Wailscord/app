import { create } from "zustand";
import { api, DiscordAPIError } from "./actions/messages";
import { readJSON, writeJSON } from "./core";
import { emit, on } from "./dispatcher";
import { getCurrentUserId } from "./user";

interface Snapshot { balance: number; totalBurned: number }
interface Batch { sinkId: string; quantity: number; timestamp: string }
interface Saved { batch?: Batch; next?: Batch; consented: boolean; heardMusic: boolean; volume: number; muted: boolean }
interface VoidState extends Saved {
  account?: string;
  snapshot?: Snapshot;
  eligible: boolean;
  maxBatch?: number;
  clicks: number;
  burning: boolean;
  rejected: boolean;
}
export interface VoidTier { name: string; threshold: number; icon?: string; art?: string }

const endpoint = "/users/@me/virtual-currency/orb-void";
const flushDelay = 5000, firstRetry = 1000, lastRetry = 60_000;
const fresh = { snapshot: undefined, eligible: false, maxBatch: undefined, clicks: 0, burning: false, rejected: false };
const unsaved: Saved = { batch: undefined, next: undefined, consented: false, heardMusic: false, volume: 100, muted: false };
export const useOrbVoid = create<VoidState>(() => ({ ...fresh, ...unsaved }));
let tiers: readonly VoidTier[] = [];
let viewers = 0;
let flushTimer: ReturnType<typeof setTimeout> | undefined, retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryDelay = firstRetry;

const storageKey = (account: string) => `OrbVoidStore:${account}`;
function save() {
  const { account, batch, next, consented, heardMusic, volume, muted } = useOrbVoid.getState();
  if (account) writeJSON(storageKey(account), { batch, next, consented, heardMusic, volume, muted });
}
function change(patch: Partial<VoidState>) {
  useOrbVoid.setState(patch);
  save();
}

const pending = ({ batch, next, clicks }: VoidState) => (batch?.quantity ?? 0) + (next?.quantity ?? 0) + clicks;
export const voidBalance = (state: VoidState) => state.snapshot && Math.max(0, state.snapshot.balance - pending(state));
export const voidTotal = (state: VoidState) => state.snapshot && state.snapshot.totalBurned + pending(state);
export const voidVolume = ({ muted, volume }: VoidState) => muted ? 0 : volume / 100;

export function voidRank(list: readonly VoidTier[], total: number) {
  return list.findLastIndex(({ threshold }) => total >= threshold);
}
export function setVoidTiers(next: readonly VoidTier[]) { tiers = next; }

function snapshotOf(value: { balance: number; total_burned: number } | undefined): Snapshot {
  if (!value || !Number.isSafeInteger(value.balance) || value.balance < 0 || !Number.isSafeInteger(value.total_burned) || value.total_burned < 0) {
    throw new Error("Discord returned an invalid Orb balance.");
  }
  return { balance: value.balance, totalBurned: value.total_burned };
}

function retryLater(run: () => Promise<void>, seconds?: number) {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => { retryTimer = undefined; void run(); }, seconds != null ? seconds * 1000 : retryDelay);
  retryDelay = Math.min(lastRetry, retryDelay * 2);
}

async function load() {
  const { account } = useOrbVoid.getState();
  const current = () => account != null && useOrbVoid.getState().account === account && getCurrentUserId() === account;
  try {
    const result = await api<{ snapshot: { balance: number; total_burned: number }; eligible: boolean; max_batch_quantity: number }>("GET", endpoint);
    if (!current()) return;
    const snapshot = snapshotOf(result.snapshot);
    if (!Number.isSafeInteger(result.max_batch_quantity)) throw new Error("Discord returned an invalid Orb limit.");
    retryDelay = firstRetry;
    const state = useOrbVoid.getState();
    const patch: Partial<VoidState> = { eligible: result.eligible === true, maxBatch: result.max_batch_quantity, rejected: false };
    if (!state.burning || !state.snapshot) patch.snapshot = snapshot;
    let batch = state.rejected ? undefined : state.batch, { next, clicks } = state;
    if (!patch.eligible || snapshot.balance < (next?.quantity ?? 0) + clicks) { next = undefined; clicks = 0; }
    if (!patch.eligible && !state.burning) batch = undefined;
    if (!batch) { batch = next; next = undefined; }
    change({ ...patch, batch, next, clicks });
    flushVoid();
  } catch {
    if (current() && (viewers > 0 || useOrbVoid.getState().rejected)) retryLater(load);
  }
}

export function openVoidStore() {
  const account = getCurrentUserId();
  if (!account) return () => undefined;
  if (useOrbVoid.getState().account !== account) {
    useOrbVoid.setState({ ...fresh, ...unsaved, ...readJSON<Partial<Saved>>(storageKey(account), {}), account });
  }
  viewers++;
  void load();
  return () => { viewers--; flushVoid(); };
}

export function flushVoid() {
  clearTimeout(flushTimer);
  flushTimer = undefined;
  const { clicks, batch, next } = useOrbVoid.getState();
  if (clicks > 0) {
    const added = { sinkId: crypto.randomUUID(), quantity: clicks, timestamp: new Date().toISOString() };
    if (!batch) change({ clicks: 0, batch: added });
    else change({ clicks: 0, next: next ? { ...next, quantity: next.quantity + clicks } : added });
  }
  if (!retryTimer) void burn();
}

async function burn(): Promise<void> {
  const { account, batch, burning, rejected, maxBatch } = useOrbVoid.getState();
  if (!batch || burning || rejected || maxBatch == null) return;
  useOrbVoid.setState({ burning: true });
  const current = () => useOrbVoid.getState().account === account && useOrbVoid.getState().batch?.sinkId === batch.sinkId;
  try {
    const result = await api<{ snapshot: { balance: number; total_burned: number } }>("POST", endpoint,
      { sink_id: batch.sinkId, quantity: batch.quantity, batch_timestamp: batch.timestamp });
    if (!current()) return;
    const snapshot = snapshotOf(result.snapshot);
    retryDelay = firstRetry;
    change({ snapshot, batch: useOrbVoid.getState().next, next: undefined, burning: false });
    emit("VIRTUAL_CURRENCY_BALANCE_UPDATE", { balance: snapshot.balance });
    await burn();
  } catch (error) {
    if (!current()) return;
    const status = error instanceof DiscordAPIError ? error.status : 0;
    const retryable = !status || status >= 500 || status === 429;
    useOrbVoid.setState({ burning: false, rejected: !retryable });
    if (retryable) retryLater(burn, error instanceof DiscordAPIError ? error.body.retry_after : undefined);
    else void load();
  }
}

export function spendOrb(): number | undefined {
  const state = useOrbVoid.getState(), balance = voidBalance(state), total = voidTotal(state);
  if (!state.consented || !state.eligible || state.maxBatch == null || balance == null || total == null || balance < 1 ||
    (state.next?.quantity ?? 0) + state.clicks + 1 > state.maxBatch) return;
  useOrbVoid.setState({ clicks: state.clicks + 1 });
  if (total === 0 || voidRank(tiers, total + 1) > voidRank(tiers, total)) flushVoid();
  else flushTimer ??= setTimeout(flushVoid, flushDelay);
  return total + 1;
}

export const acceptVoid = () => change({ consented: true });
export const markMusicHeard = () => change({ heardMusic: true });
export const setVoidVolume = (volume: number) => change({ volume: Math.min(200, Math.max(0, volume)), muted: false });
export function toggleVoidMute() {
  const { muted, volume } = useOrbVoid.getState();
  change(!muted && volume === 0 ? { volume: 100 } : { muted: !muted });
}

on("LOGOUT", () => {
  clearTimeout(flushTimer); clearTimeout(retryTimer);
  flushTimer = retryTimer = undefined;
  retryDelay = firstRetry;
  tiers = [];
  useOrbVoid.setState({ ...fresh, ...unsaved, account: undefined });
});
