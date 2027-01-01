import { dispatch, later } from "../emitter";
import { fail, notFound, ok, q1, type Route } from "./core";

const voidMode = new URLSearchParams(globalThis.location?.search).get("void");
const burned = new WeakMap<object, number>();
const voidSnapshot = (orbs: { balance: number }) => ({ balance: orbs.balance, total_burned: burned.get(orbs) ?? 20 });

export const orbsRoutes: Route[] = [
  { method: "GET", pattern: /^\/users\/@me\/virtual-currency\/orb-void$/, handler: (_r, s) => {
    if (voidMode === "empty") s.orbs.balance = 0;
    return ok({ snapshot: voidSnapshot(s.orbs), eligible: voidMode !== "closed", max_batch_quantity: 500 });
  } },
  { method: "POST", pattern: /^\/users\/@me\/virtual-currency\/orb-void$/, handler: (r, s) => {
    const quantity = Number(r.body.quantity);
    if (voidMode === "error") return fail(503, 0, "The Void is unavailable");
    if (!(quantity > 0) || quantity > s.orbs.balance) return fail(400, 50035, "Not enough Orbs");
    burned.set(s.orbs, voidSnapshot(s.orbs).total_burned + quantity);
    s.orbs.balance -= quantity;
    return ok({ snapshot: voidSnapshot(s.orbs) });
  } },
  { method: "GET", pattern: /^\/users\/@me\/virtual-currency\/balance$/, handler: (_r, s) => ok({ balance: s.orbs.balance }) },
  { method: "GET", pattern: /^\/users\/@me\/virtual-currency\/total-redeemed$/, handler: (_r, s) => ok({ total_redeemed: s.orbs.totalRedeemed }) },
  { method: "GET", pattern: /^\/users\/@me\/achievements\/list$/, matches: (r) => q1(r, "reward_type") === "orbs", handler: (_r, s) => ok({ achievements: structuredClone(s.orbs.achievements), orb_multiplier: 1, nitro_gated_orb_multiplier: 1.2, has_unclaimed_achievements: s.orbs.achievements.some((entry) => entry.status === 2) }) },
  { method: "GET", pattern: /^\/users\/@me\/achievements\/unread-state$/, handler: (_r, s) => ok({ has_unread_new_achievement: s.orbs.hasUnreadNewAchievement, has_unclaimed_achievements: s.orbs.achievements.some((entry) => entry.status === 2) }) },
  { method: "POST", pattern: /^\/users\/@me\/achievements\/unread-ack$/, handler: (_r, s) => {
    s.orbs.hasUnreadNewAchievement = false;
    return ok({ has_unread_new_achievement: false, has_unclaimed_achievements: s.orbs.achievements.some((entry) => entry.status === 2) });
  } },
  { method: "POST", pattern: /^\/users\/@me\/achievements\/([^/]+)\/claim$/, handler: (r, s) => {
    const achievement = s.orbs.achievements.find((entry) => entry.achievement_identifier === r.params[0]);
    if (!achievement) return notFound("offline Orb challenge");
    if (achievement.status === 3) return ok(structuredClone(achievement));
    if (achievement.status !== 2) return fail(400, 50035, "Complete this offline challenge first.");
    if (s.orbs.pendingClaims.has(achievement.achievement_identifier)) return ok(null, 202);
    achievement.status = 3;
    s.orbs.balance += achievement.reward_amount;
    later(0, () => dispatch("VIRTUAL_CURRENCY_BALANCE_UPDATE", { balance: s.orbs.balance, totalRedeemed: s.orbs.totalRedeemed }));
    return ok(structuredClone(achievement));
  } },
];
