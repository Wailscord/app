import { useEffect, useState } from "react";
import type { User } from "@/discord/types";
import { defineStore } from "./core";
import { on } from "./dispatcher";
import { getCurrentUser, getCurrentUserId, useCurrentUser } from "./user";
import { useLurkingStore } from "./lurking";
import { api } from "./actions/messages";

export type ProgramRewardState = "active" | "payment_processing" | "payment_error" | "program_rollback" | "premium_churning";
export interface ProgramReward {
  reward_program: 0 | 1;
  program_current_state: ProgramRewardState | null;
  next_reward_date: string | null;
  reward_amount: number | null;
  total_countdown_duration_ms: number | null;
  total_rewarded_from_program: number;
}
const day = 86400_000;

export function orbPerkSources(user: User | undefined, perk: 23 | 25): readonly number[] {
  const perks = user?.perks as { active_perks_bitmask?: (string | number)[]; config_by_perk?: Record<string, { source?: number[] }> } | undefined;
  const word = perks?.active_perks_bitmask?.[0];
  if (word == null || typeof word === "number" && !Number.isSafeInteger(word) || !/^[0-9]+$/.test(String(word)) || (BigInt(word) & (1n << BigInt(perk))) === 0n) return [];
  return perks?.config_by_perk?.[String(perk)]?.source ?? [1];
}
function eligible(): boolean {
  const user = getCurrentUser();
  return user?.premium_type === 2 || orbPerkSources(user, 23).includes(2);
}
export function programRewardView(programReward: ProgramReward | undefined, now = Date.now()) {
  const duration = programReward?.total_countdown_duration_ms;
  const totalDays = duration != null && Number.isFinite(duration) && duration > 0 ? Math.ceil(duration / day) : null;
  const date = programReward?.next_reward_date;
  const next = date ? new Date(date) : null;
  const validDate = next != null && Number.isFinite(next.getTime()) && next.getTime() > now;
  const today = new Date(now);
  const daysUntilReward = validDate ? Math.round((Date.UTC(next.getFullYear(), next.getMonth(), next.getDate()) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / day) : null;
  const state = programReward?.program_current_state;
  const passesGeneralUIInvariant = state != null && (date ? validDate : state === "payment_processing" || state === "payment_error");
  const passesProgressBarInvariant = validDate && totalDays != null && daysUntilReward != null && daysUntilReward <= totalDays;
  return { programReward, passesGeneralUIInvariant, passesProgressBarInvariant, totalDays, daysUntilReward };
}
export const useProgramRewardsStore = defineStore(() => ({
  v: 0, rewards: [] as ProgramReward[], fetchedAt: null as number | null, expiresAt: 0, loading: false, error: null as unknown, revision: 0,
}));
let inFlight: Promise<void> | null = null;
let entitlement: readonly unknown[] = [];
function invalidate() {
  inFlight = null;
  useProgramRewardsStore.setState((state) => ({ rewards: [], fetchedAt: null, expiresAt: 0, loading: false, error: null, revision: state.revision + 1 }));
}
on<{ user: User }>("READY", ({ user }) => { entitlement = [user.premium_type, user.perks, user.premium_state]; invalidate(); });
on(["LOGOUT", "CONNECTION_CLOSED"], () => { entitlement = []; invalidate(); });
on<{ userId: string }>("USER_CHANGE", ({ userId }) => {
  if (userId !== getCurrentUserId()) return;
  const user = getCurrentUser();
  const next = [user?.premium_type, user?.perks, user?.premium_state];
  if (next.every((value, index) => value === entitlement[index])) return;
  entitlement = next;
  invalidate();
});
function assertSession(account: string, generation: number, revision: number) {
  const session = useLurkingStore.getState();
  if (getCurrentUserId() !== account || !session.connected || !session.sessionId || session.generation !== generation || useProgramRewardsStore.getState().revision !== revision) throw new DOMException("The Discord session changed", "AbortError");
}
export function refreshProgramRewards(force = false): Promise<void> {
  if (inFlight) return inFlight;
  const account = getCurrentUserId(), session = useLurkingStore.getState(), state = useProgramRewardsStore.getState();
  if (!account || !session.connected || !session.sessionId || !eligible()) return Promise.resolve();
  if (!force && state.fetchedAt != null && state.expiresAt > Date.now() && state.rewards.find((reward) => reward.reward_program === 0)?.program_current_state !== "payment_processing") return Promise.resolve();
  const { generation } = session, { revision } = state;
  useProgramRewardsStore.setState({ loading: true, error: null });
  const request = api<{ rewards?: ProgramReward[] }>("GET", "/users/@me/program-rewards").then((response) => {
    assertSession(account, generation, revision);
    const rewards = response.rewards ?? [];
    if (!Array.isArray(rewards) || rewards.some((reward) => reward == null || typeof reward !== "object" || ![0, 1].includes(reward.reward_program) ||
      reward.next_reward_date != null && typeof reward.next_reward_date !== "string" ||
      reward.reward_amount != null && (!Number.isSafeInteger(reward.reward_amount) || reward.reward_amount < 0))) throw new Error("Discord didn't return program rewards.");
    const now = Date.now();
    let expiresAt = now + day;
    for (const reward of rewards) {
      const next = Date.parse(reward.next_reward_date ?? "");
      if (Number.isFinite(next) && next - day <= now && next + 600_000 > now) expiresAt = Math.min(expiresAt, next + 600_000);
    }
    useProgramRewardsStore.setState({ rewards, fetchedAt: now, expiresAt });
  }).catch((error: unknown) => {
    assertSession(account, generation, revision);
    useProgramRewardsStore.setState({ error });
    throw error;
  }).finally(() => {
    if (inFlight === request) { inFlight = null; useProgramRewardsStore.setState({ loading: false }); }
  });
  inFlight = request;
  return request;
}
export function useProgramRewards() {
  const state = useProgramRewardsStore(), session = useLurkingStore(), user = useCurrentUser();
  const [now, setNow] = useState(Date.now);
  const connected = !!user && session.connected && !!session.sessionId;
  useEffect(() => {
    if (connected) void refreshProgramRewards().catch(() => undefined);
  }, [connected, user?.id, user?.premium_type, user?.perks, user?.premium_state, session.generation, state.revision]);
  const reward = connected ? state.rewards.find((reward) => reward.reward_program === 0) : undefined;
  useEffect(() => {
    if (!connected) return;
    const midnight = new Date(); midnight.setHours(24, 0, 0, 0);
    const next = Date.parse(reward?.next_reward_date ?? "") + 1;
    const changes = [midnight.getTime(), ...(next > Date.now() ? [next] : []), ...(state.expiresAt > Date.now() && !state.error ? [state.expiresAt] : [])];
    const timeout = setTimeout(() => {
      setNow(Date.now());
      if (state.expiresAt <= Date.now() && !state.error) void refreshProgramRewards().catch(() => undefined);
    }, Math.max(1, Math.min(...changes) - Date.now()));
    return () => clearTimeout(timeout);
  }, [connected, reward, state.expiresAt, state.error, now]);
  return { ...programRewardView(reward, Math.max(now, Date.now())), isReady: connected && !state.loading && (state.fetchedAt != null || !eligible() || state.error != null) };
}
