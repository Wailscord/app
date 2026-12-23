import type { ProgramReward } from "@/stores/programRewards";
import type { MockBoostSubscription } from "./guildBoosts";

export interface PendingNitroPayment {
  subscription: MockBoostSubscription;
  offerId?: string;
  baseline: string | null;
  sourceId: string;
  expectedInvoice: number;
  expectedRenewal: number;
  signature: string;
}
export interface ProgramRewardsMockState {
  marketingEnabled: boolean;
  rewards: ProgramReward[];
  pendingPayments: Map<string, PendingNitroPayment>;
  pendingSettlement: boolean;
}
export function programRewardsMockState(marketingEnabled = false): ProgramRewardsMockState {
  return { marketingEnabled, rewards: [], pendingPayments: new Map(), pendingSettlement: false };
}
