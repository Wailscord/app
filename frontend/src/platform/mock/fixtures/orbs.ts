import type { OrbAchievement } from "@/stores/orbs";

export interface OrbsMockState {
  balance: number;
  totalRedeemed: number;
  achievements: OrbAchievement[];
  pendingClaims: Set<string>;
  hasUnreadNewAchievement: boolean;
}
export function orbsMockState(): OrbsMockState {
  const low = new URLSearchParams(globalThis.location?.search).get("gameOrbs") === "low";
  return { balance: low ? 500 : 4000, totalRedeemed: 0, pendingClaims: new Set(), hasUnreadNewAchievement: true,
    achievements: [
      { achievement_identifier: "offline-orb-introduction", achievement_definition_id: "1531422538125676707", title: "Explore the offline Orb shop", reward_amount: 200, status: 2 },
      { achievement_identifier: "offline-orb-nitro", achievement_definition_id: "1531422538125676709", title: "Learn about Nitro in the offline demo", reward_amount: 100, status: 0 },
    ] };
}
