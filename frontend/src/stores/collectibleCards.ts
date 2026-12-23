import { getLocale } from "@/i18n";
import { snowflake } from "@/utils/snowflake";
import { COLLECTIBLES_APPLICATION_ID, fetchOwnedCollectibles, fetchShopSelections, type ShopSelection } from "./actions/shop";
import { codedLinkSession } from "./codedLinks";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { getCurrentUserId } from "./user";

const batchSize = 50, capacity = 10, refillMs = 2000, delay = 300;
const hour = 3600_000;
type Visible = () => boolean;
interface Result { expires: number; selection?: ShopSelection }
interface Job { viewers: Set<Visible>; started: boolean }
const initial = () => ({ v: 0, locale: getLocale(), entries: new Map<string, Result>(), owned: undefined as Set<string> | undefined });
export const useCollectibleCards = defineStore(initial);
const jobs = new Map<string, Job>();
let timer: ReturnType<typeof setTimeout> | undefined;
let tokens = capacity, lastRefill = 0;
let ownership: Promise<void> | undefined;

function clear() {
  clearTimeout(timer);
  timer = undefined;
  jobs.clear();
  ownership = undefined;
  useCollectibleCards.setState(initial(), true);
}
on(["READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED", "LOGOUT"], clear);

function schedule(wait: number) {
  if (timer == null) timer = setTimeout(flush, wait);
}
function visible(job: Job) {
  for (const check of job.viewers) if (check()) return true;
  return false;
}
function flush() {
  timer = undefined;
  const now = Date.now();
  tokens = Math.min(capacity, tokens + Math.max(0, now - lastRefill) / refillMs);
  lastRefill = now;
  const ids: string[] = [];
  for (const [id, job] of jobs) {
    if (job.started) continue;
    if (!visible(job)) { jobs.delete(id); continue; }
    if (tokens < 1) { schedule(Math.max(delay, Math.ceil((1 - tokens) * refillMs))); break; }
    tokens--;
    job.started = true;
    ids.push(id);
  }
  if (ids.length) void load(ids);
}

async function load(ids: string[]) {
  const signal = codedLinkSession();
  const { entries, locale } = useCollectibleCards.getState();
  const active = (id: string) => {
    const job = jobs.get(id);
    return !signal.aborted && getLocale() === locale && useCollectibleCards.getState().entries === entries && !!job && visible(job);
  };
  const results = await fetchShopSelections(ids, signal, active).catch(() => undefined);
  if (signal.aborted || useCollectibleCards.getState().entries !== entries) return;
  const now = Date.now();
  for (const id of ids) {
    if (active(id)) {
      const selection = results?.get(id);
      const until = selection?.category.unpublished_at;
      const expires = now + (selection ? 12 * hour : 10 * 60_000);
      entries.set(id, { selection, expires: until ? Math.min(Date.parse(until), expires) : expires });
      if (entries.size > 2000) {
        const oldest = entries.keys().next().value;
        if (oldest) entries.delete(oldest);
      }
    }
    jobs.delete(id);
  }
  touch(useCollectibleCards);
}

export function watchCollectible(id: string, current: Visible) {
  if (!snowflake(id) || !getCurrentUserId() || !current()) return;
  if (useCollectibleCards.getState().locale !== getLocale()) clear();
  const { entries } = useCollectibleCards.getState();
  const cached = entries.get(id);
  if (cached && cached.expires > Date.now()) return;
  if (cached) entries.delete(id);
  let job = jobs.get(id);
  if (!job) {
    if (jobs.size >= batchSize) return;
    job = { viewers: new Set(), started: false };
    jobs.set(id, job);
    schedule(delay);
  }
  const viewer = () => current();
  job.viewers.add(viewer);
  return () => {
    job.viewers.delete(viewer);
    if (!job.started && !job.viewers.size && jobs.get(id) === job) jobs.delete(id);
  };
}

export function loadCardOwnership(force = false) {
  if (!force && (ownership || useCollectibleCards.getState().owned)) return ownership;
  const signal = codedLinkSession();
  const account = getCurrentUserId();
  if (!account) return;
  const request = fetchOwnedCollectibles().then((owned) => {
    if (request === ownership && !signal.aborted && getCurrentUserId() === account) useCollectibleCards.setState({ owned });
  }).catch(() => { }).finally(() => {
    if (request === ownership) ownership = undefined;
  });
  ownership = request;
  return request;
}

on<{ application_id: string }>(["ENTITLEMENT_CREATE", "ENTITLEMENT_UPDATE", "ENTITLEMENT_DELETE"], (grant) => {
  if (grant.application_id === COLLECTIBLES_APPLICATION_ID && (ownership || useCollectibleCards.getState().owned)) void loadCardOwnership(true);
});
