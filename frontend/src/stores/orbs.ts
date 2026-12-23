import { useEffect } from "react";
import { defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { getCurrentUser, getCurrentUserId } from "./user";
import { useExperimentBucket } from "./experiments";
import { useLurkingStore } from "./lurking";
import { api, requestInSession } from "./actions/messages";
import { assertQuestSession, questSession } from "./quests";

export interface OrbAchievement {
  achievement_identifier: string; achievement_definition_id: string | number; title: string; reward_amount: number; status: number | null;
}
export interface OrbUnreadState { has_unread_new_achievement: boolean; has_unclaimed_achievements: boolean }
interface OrbAchievementList { achievements: OrbAchievement[]; orb_multiplier?: number | null; nitro_gated_orb_multiplier?: number | null; has_unclaimed_achievements?: boolean }
export const useOrbStore = defineStore(() => ({
  v: 0, balance: null as number | null, totalRedeemed: null as number | null, loading: false, error: null as unknown,
  achievements: [] as OrbAchievement[], achievementsLoaded: false, achievementsLoading: false, achievementError: null as unknown,
  multiplier: null as number | null, nitroMultiplier: null as number | null, unread: null as OrbUnreadState | null,
  claiming: new Set<string>(), pendingClaims: new Set<string>(),
}));
let balanceRequest: Promise<void> | null = null;
let achievementsRequest: Promise<void> | null = null;
let balanceRevision = 0;
let achievementRevision = 0;
const claims = new Map<string, Promise<void>>();
on(["READY", "LOGOUT", "CONNECTION_CLOSED"], () => {
  balanceRevision++; achievementRevision++;
  balanceRequest = null; achievementsRequest = null; claims.clear();
  useOrbStore.setState({ balance: null, totalRedeemed: null, loading: false, error: null, achievements: [], achievementsLoaded: false, achievementsLoading: false,
    achievementError: null, multiplier: null, nitroMultiplier: null, unread: null, claiming: new Set(), pendingClaims: new Set() });
});
on<{ balance: number; totalRedeemed?: number }>("VIRTUAL_CURRENCY_BALANCE_UPDATE", (event) => {
  if (!getCurrentUserId() || !useLurkingStore.getState().connected || !Number.isSafeInteger(event.balance) || event.balance < 0) return;
  balanceRevision++;
  useOrbStore.setState({ balance: event.balance, ...(event.totalRedeemed != null && { totalRedeemed: event.totalRedeemed }) });
});
on<{ payload?: { type: string } }>("USER_DISCORD_ACHIEVEMENT_STATE_UPDATE", ({ payload }) => {
  if (!getCurrentUserId() || !useLurkingStore.getState().connected) return;
  if (payload?.type === "achievement_completed") useOrbStore.setState({ unread: { has_unread_new_achievement: useOrbStore.getState().unread?.has_unread_new_achievement ?? false, has_unclaimed_achievements: true } });
  void fetchOrbAchievements().catch(() => undefined);
});
export function refreshOrbBalance(): Promise<void> {
  if (balanceRequest) return balanceRequest;
  const started = questSession(), revision = balanceRevision;
  useOrbStore.setState({ loading: true, error: null });
  const request: Promise<void> = (async () => {
    try {
      const response = await api<{ balance: number }>("GET", "/users/@me/virtual-currency/balance");
      assertQuestSession(started);
      if (!Number.isSafeInteger(response.balance) || response.balance < 0) throw new Error("Discord returned an invalid Orb balance.");
      if (revision === balanceRevision) useOrbStore.setState({ balance: response.balance });
    } catch (error) { assertQuestSession(started); useOrbStore.setState({ error }); throw error; }
    finally { if (started.generation === useLurkingStore.getState().generation) { balanceRequest = null; useOrbStore.setState({ loading: false }); } }
  })();
  balanceRequest = request;
  return request;
}
export function useOrbBalance(enabled = true): { balance: number | null; refresh: () => Promise<void> } {
  const state = useOrbStore(), session = useLurkingStore();
  const accountId = getCurrentUserId();
  useEffect(() => {
    if (enabled && accountId && session.connected && session.sessionId && state.balance == null && !state.loading && !state.error) void refreshOrbBalance().catch(() => undefined);
  }, [enabled, accountId, session.generation, session.connected, state.balance, state.loading, state.error]);
  return { balance: state.balance, refresh: refreshOrbBalance };
}
export const useOrbWalletEnabled = () => useExperimentBucket("2026-07-orbchievements") === 1;
export function fetchOrbAchievements(): Promise<void> {
  if (achievementsRequest) return achievementsRequest;
  const started = questSession(), revision = achievementRevision;
  useOrbStore.setState({ achievementsLoading: true, achievementError: null });
  const request: Promise<void> = (async () => {
    try {
      const response = await api<OrbAchievementList>("GET", "/users/@me/achievements/list", undefined, { reward_type: ["orbs"] });
      assertQuestSession(started);
      if (!Array.isArray(response.achievements) || response.achievements.some((entry) => typeof entry.achievement_identifier !== "string" || !Number.isSafeInteger(entry.reward_amount) || entry.reward_amount < 0)) throw new Error("Discord didn't return Orb challenges.");
      if (revision === achievementRevision) {
        const state = useOrbStore.getState();
        for (const achievement of response.achievements) if (achievement.status === 3) state.pendingClaims.delete(achievement.achievement_identifier);
        useOrbStore.setState({ achievements: response.achievements, multiplier: response.orb_multiplier ?? null, nitroMultiplier: response.nitro_gated_orb_multiplier ?? null,
          achievementsLoaded: true, unread: { has_unread_new_achievement: state.unread?.has_unread_new_achievement ?? false, has_unclaimed_achievements: response.has_unclaimed_achievements ?? response.achievements.some((entry) => entry.status === 2) } });
      }
    } catch (error) { assertQuestSession(started); useOrbStore.setState({ achievementError: error }); throw error; }
    finally { if (started.generation === useLurkingStore.getState().generation) { achievementsRequest = null; useOrbStore.setState({ achievementsLoading: false }); } }
  })();
  achievementsRequest = request;
  return request;
}
export async function fetchOrbWalletMetadata(): Promise<void> {
  const started = questSession();
  const [unread, total] = await Promise.all([
    api<OrbUnreadState>("GET", "/users/@me/achievements/unread-state"),
    api<{ total_redeemed: number }>("GET", "/users/@me/virtual-currency/total-redeemed"),
  ]);
  assertQuestSession(started);
  if (!Number.isSafeInteger(total.total_redeemed) || total.total_redeemed < 0) throw new Error("Discord returned invalid Orb redemption data.");
  useOrbStore.setState({ unread, totalRedeemed: total.total_redeemed });
}
export async function acknowledgeOrbAchievements(): Promise<void> {
  const started = questSession();
  const unread = await api<OrbUnreadState>("POST", "/users/@me/achievements/unread-ack");
  assertQuestSession(started);
  useOrbStore.setState({ unread });
}
export function claimOrbAchievement(id: string): Promise<void> {
  const previous = claims.get(id);
  if (previous) return previous;
  const started = questSession(), state = useOrbStore.getState();
  const user = getCurrentUser();
  if (!user?.email && !user?.phone) return Promise.reject(new Error("Add an email to claim your account."));
  const achievement = state.achievements.find((entry) => entry.achievement_identifier === id);
  if (achievement?.status !== 2 || state.pendingClaims.has(id)) return Promise.reject(new Error("This Orb challenge isn't ready to claim."));
  state.claiming.add(id); touch(useOrbStore);
  const request: Promise<void> = (async () => {
    try {
      const result = await requestInSession<OrbAchievement>("POST", `/users/@me/achievements/${encodeURIComponent(id)}/claim`,
        undefined, undefined, undefined, undefined, () => assertQuestSession(started));
      assertQuestSession(started);
      achievementRevision++;
      if (result.status === 202) state.pendingClaims.add(id);
      else {
        if (result.body.achievement_identifier !== id || result.body.status !== 3) throw new Error("Discord didn't confirm the Orb reward. Refresh your wallet before trying again.");
        useOrbStore.setState({ achievements: state.achievements.map((entry) => entry.achievement_identifier === id ? result.body : entry) });
        state.pendingClaims.delete(id);
        const remaining = useOrbStore.getState().achievements.some((entry) => entry.status === 2);
        useOrbStore.setState({ unread: { has_unread_new_achievement: state.unread?.has_unread_new_achievement ?? false, has_unclaimed_achievements: remaining } });
      }
      await refreshOrbBalance();
      assertQuestSession(started);
    } catch (error) { assertQuestSession(started); useOrbStore.setState({ achievementError: error }); throw error; }
    finally { if (started.generation === useLurkingStore.getState().generation) { claims.delete(id); state.claiming.delete(id); touch(useOrbStore); } }
  })();
  claims.set(id, request);
  return request;
}
