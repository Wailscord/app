import type { User } from "@/discord/types";
import { snowflake } from "@/utils/snowflake";
import { codedLinkSession, visibleLinkLookups } from "../codedLinks";
import { defineStore, touch } from "../core";
import { on } from "../dispatcher";
import { isBlockedOrIgnored, isFriend } from "../relationship";
import { getUser } from "../user";
import { api, DiscordAPIError } from "./messages";
import { privatePanelSession, type PrivatePanelSession } from "./privatePanelSession";

export const referralHelp = "https://support.discord.com/hc/en-us/articles/22567595858327";
export const referralTrial = "1073698058383917056";
export const nitroSKU = "521847234246082599";
export interface Referral { id: string; sender: string; recipient: string }
interface TrialWire {
  id: string; user_id: string; referrer_id: string; trial_id: string; is_generic?: boolean;
  expires_at?: string | null; redeemed_at?: string | null;
  subscription_trial?: { id: string; sku_id: string; interval: number; interval_count: number } | null;
}
export interface ResolvedTrial extends Referral { expires: number | null; redeemed: boolean; ends?: number }
const store = defineStore(() => ({ v: 0, revision: 0, plan: 0 }));
export const useReferralRevision = () => store((s) => s.revision);
export const useReferralPlanRevision = () => store((s) => s.plan);
function refreshAllowance() {
  store.getState().revision++;
  touch(store);
}
on("BILLING_REFERRAL_TRIAL_OFFER_UPDATE", refreshAllowance);
on(["USER_SUBSCRIPTION_CREATE", "USER_SUBSCRIPTION_UPDATE", "USER_SUBSCRIPTION_DELETE"], () => {
  store.getState().plan++;
  touch(store);
});
interface TrialState { value: ResolvedTrial | null; refreshing: boolean }
const waiting: TrialState = { value: null, refreshing: true };
const unavailable: TrialState = { value: null, refreshing: false };
const offers = new Map<string, TrialState>();
const lookups = visibleLinkLookups();
const root = "/users/@me/referrals";
const stale = () => new Error("Unavailable Nitro trial");

function date(value: string) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw stale();
  return Date.parse(value);
}
function parse(row: TrialWire, source: Referral): ResolvedTrial {
  const trial = row?.subscription_trial;
  if (!row || row.id !== source.id || row.user_id !== source.recipient || row.referrer_id !== source.sender || row.is_generic ||
    row.trial_id !== referralTrial || trial && (trial.id !== referralTrial || trial.sku_id !== nitroSKU || trial.interval !== 3 || trial.interval_count !== 14)) throw stale();
  return { id: source.id, sender: source.sender, recipient: source.recipient, expires: row.expires_at == null ? null : date(row.expires_at),
    redeemed: row.redeemed_at != null && date(row.redeemed_at) > 0 };
}
export async function freshTrial(session: PrivatePanelSession, source: Referral) {
  if (!snowflake(source.id) || source.recipient !== session.account || !snowflake(source.sender) || source.sender === session.account) throw stale();
  const trial = parse(await session.request<TrialWire>("GET", `/referrals/${source.id}`), source);
  if (trial.redeemed || trial.expires !== null && trial.expires <= Date.now()) {
    publish(source.id, trial);
    throw stale();
  }
  return trial;
}
function publish(id: string, value: ResolvedTrial | null) {
  offers.set(id, value ? { value, refreshing: false } : unavailable);
  touch(store);
}
function clear(id: string) {
  const prior = offers.get(id);
  if (prior === undefined) return;
  lookups.cancel(id);
  offers.set(id, { value: prior.value, refreshing: true });
  touch(store);
}
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => { offers.clear(); touch(store); });
on<{ user_trial_offer_id: string; recipient_id?: string }>("BILLING_REFERRAL_TRIAL_OFFER_UPDATE", ({ user_trial_offer_id: id, recipient_id: recipient }) => {
  const offer = offers.get(id)?.value;
  if (snowflake(id) && (!recipient || !offer || recipient === offer.recipient)) clear(id);
});
export function markTrialRedeemed(source: Referral, ends: number) {
  lookups.cancel(source.id);
  publish(source.id, { id: source.id, recipient: source.recipient, sender: source.sender, redeemed: true, expires: null, ends });
}
export function useTrial(source: Referral) {
  return store(() => {
    const entry = offers.get(source.id) ?? waiting;
    const offer = entry.value;
    return !offer || offer.sender === source.sender && offer.recipient === source.recipient ? entry : unavailable;
  });
}
export function watchTrial(source: Referral & { current(): boolean; sent: boolean }) {
  const cached = offers.get(source.id);
  if (cached === undefined) offers.set(source.id, waiting);
  else if (!cached.refreshing) return;
  return lookups.watch(source.id, source.current, async (signal, current) => {
    try {
      const trial = parse(await api<TrialWire>("GET", `/referrals/${source.id}`, undefined, undefined, undefined, signal), source);
      if (!current()) return;
      if (!source.sent && trial.redeemed) {
        type Row = { user_id: string; type: number; trial_id?: string; trial_ends_at?: string };
        const rows = await api<Row[]>("GET", "/users/@me/billing/subscriptions", undefined, undefined, undefined, signal).catch(() => []);
        const sub = rows.find((row) => row.type === 1 && row.user_id === source.recipient && row.trial_id === referralTrial);
        if (sub?.trial_ends_at && Number.isFinite(Date.parse(sub.trial_ends_at))) trial.ends = Date.parse(sub.trial_ends_at);
      }
      if (current()) publish(source.id, trial);
    } catch { if (current()) publish(source.id, null); }
  });
}

const pending = 2;
export interface Allowance { remaining: number; hasFriends: boolean; recipients: Map<string, number>; sent: Set<string>; refreshAt?: number }
export async function trialAllowance(session: PrivatePanelSession): Promise<Allowance> {
  const row = await session.request<{ referrals_remaining: number; sent_user_ids: string[]; has_eligible_friends: boolean;
    recipient_status?: Record<string, number>; refresh_at?: string | null }>("GET", `${root}/eligibility`);
  const remaining = row.referrals_remaining, recipients = new Map(Object.entries(row.recipient_status ?? {}));
  if (!Number.isInteger(remaining) || remaining < 0 || remaining > 3 || !Array.isArray(row.sent_user_ids) || row.sent_user_ids.length > 3 ||
      !row.sent_user_ids.every((id) => snowflake(id) && id !== session.account) || recipients.size > 3) throw stale();
  const sent = new Set(row.sent_user_ids);
  if (sent.size !== row.sent_user_ids.length || [...recipients].some(([id, status]) => !sent.has(id) || ![1, 2, 3, 4].includes(status))) throw stale();
  const refreshAt = row.refresh_at ? Date.parse(row.refresh_at) : undefined;
  return { remaining, hasFriends: row.has_eligible_friends === true, recipients, sent, refreshAt };
}
function friend(id: string) { return isFriend(id) && !isBlockedOrIgnored(id); }
export function trialSelection(allowance: Allowance, ids: string[]) {
  let available = allowance.remaining;
  if (ids.length > 3 || new Set(ids).size !== ids.length) return false;
  for (const id of ids) {
    if (!snowflake(id) || !friend(id)) return false;
    if (allowance.recipients.get(id) === pending) continue;
    if (allowance.sent.has(id) || allowance.recipients.has(id) || !allowance.hasFriends || --available < 0) return false;
  }
  return true;
}
interface Users { users: User[]; next_index?: number | null }
export async function trialCandidates(session: PrivatePanelSession, allowance: Allowance, search: string, index: number) {
  session.assertCurrent();
  const rows: { user: User; eligible: boolean }[] = [];
  const reminder = allowance.recipients.size === 3;
  if (!index) for (const [id, status] of allowance.recipients) {
    const user = getUser(id);
    if (user && !user.bot && !user.system && friend(id) && (reminder || status === pending) &&
      (!search || `${user.username} ${user.global_name ?? ""}`.toLowerCase().includes(search.toLowerCase()))) rows.push({ user, eligible: status === pending });
  }
  if (reminder || !allowance.remaining || !allowance.hasFriends) return { rows, next: null };
  const page = await session.request<Users>("POST", `${root}/eligible-users`, { index, limit: 10, search_query: search });
  const next = page.next_index ?? null;
  if (next !== null && (!Number.isSafeInteger(next) || next <= index)) throw stale();
  const seen = new Set(allowance.recipients.keys());
  for (const user of page.users) {
    if (!snowflake(user.id) || user.id === session.account || seen.has(user.id) || allowance.sent.has(user.id) || !friend(user.id)) continue;
    const local = getUser(user.id);
    if (!local || local.bot || local.system || user.bot || user.system) continue;
    seen.add(user.id);
    rows.push({ user: local, eligible: true });
  }
  return { rows, next };
}

let sending: AbortSignal | undefined;
export async function shareTrials(session: PrivatePanelSession, reviewed: Allowance, picks: readonly { user: User; eligible: boolean }[]) {
  const login = codedLinkSession(), ids = picks.map((row) => row.user.id);
  if (sending === login || !ids.length || ids.includes(session.account) || picks.some((row) => !row.eligible) || !trialSelection(reviewed, ids)) throw stale();
  sending = login;
  let attempted = false;
  try {
    const fresh = await trialAllowance(session);
    if (!trialSelection(fresh, ids) || ids.some((id) => reviewed.recipients.get(id) !== fresh.recipients.get(id))) throw stale();
    const first = ids.filter((id) => !fresh.recipients.has(id));
    if (first.length) {
      const page = await session.request<Users>("POST", `${root}/eligible-users`, { index: 0, user_ids: first });
      if (!first.every((id) => page.users.some((user) => user.id === id && !user.bot && !user.system))) throw stale();
    }
    const results = [];
    for (const { user } of picks) {
      session.assertCurrent();
      if (!friend(user.id)) { results.push({ user, sent: false }); continue; }
      try {
        const guarded = privatePanelSession(() => { session.assertCurrent(); return friend(user.id); });
        attempted = true;
        const offer = await guarded.request<TrialWire>("POST", `${root}/${user.id}`);
        if (!snowflake(offer?.id)) throw stale();
        const result = parse(offer, { id: offer.id, sender: session.account, recipient: user.id });
        publish(result.id, result);
        results.push({ user, sent: true });
      } catch (error) {
        session.assertCurrent();
        if (!(error instanceof DiscordAPIError) || error.status >= 500) throw error;
        results.push({ user, sent: false });
      }
    }
    return results;
  } finally {
    if (sending === login) sending = undefined;
    if (attempted && !login.aborted) refreshAllowance();
  }
}
