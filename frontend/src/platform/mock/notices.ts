import { giftRewards } from "./rest/shop";
import type { StartupFacts } from "../native";
import type { ReadyPayload } from "@/stores/normalize";
import { dispatch, later } from "./emitter";
import { CROWD, U } from "./fixtures/users";
import { GUILDS } from "./fixtures/guilds";
import type { MockState } from "./state";
import { HOUR } from "./util";
import { mockPromotion } from "./rest/giftPromotions";
import { shopMarketing, rewardMarketing } from "./fixtures/nitroMarketing";
import { mockPremiumOffer } from "./fixtures/nitroSubscription";

const selected = new URLSearchParams(globalThis.location?.search).get("notice");

export function noticeSnapshot(snapshot: Record<string, unknown>): Record<string, unknown> {
  const user = snapshot.user as ReadyPayload["user"];
  switch (selected) {
    case "quarantined": return { ...snapshot, user: { ...user, flags: (user.flags ?? 0) + 2 ** 44 } };
    case "last-call": {
      const voice = GUILDS[0].channels.find((channel) => channel.type === 2);
      if (voice) globalThis.localStorage?.setItem("lastVoiceChannel", JSON.stringify({ account: user.id, channelId: voice.id }));
      return snapshot;
    }
    default: return snapshot;
  }
}

export const noticeRelease = (release: string) => selected === "macos" ? "21.6.0" : release;

export function mockStartupFacts(state: MockState): StartupFacts {
  if (selected === "raid") {
    later(500, () => dispatch("AUTO_MODERATION_MENTION_RAID_DETECTION", {
      guild_id: GUILDS[0].id, decision_id: "1", suspicious_mention_activity_until: new Date(Date.now() + HOUR).toISOString(),
    }));
  }
  return {
    maintenance: selected === "maintenance" ? { id: "k2w9f1x0ql3p", scheduled_for: new Date(Date.now() + HOUR).toISOString(),
      scheduled_until: new Date(Date.now() + 2 * HOUR).toISOString() } : null,
    friendSuggestions: [U.cleo, U.vex, ...CROWD.slice(0, 1)].filter(({ id }) => !state.relationships.some((r) => r.id === id))
      .map((suggested_user, index) => ({ suggested_user, reasons: [{ platform_type: index ? "contacts" : "steam", name: index ? "Riverbend" : "Orbit Walker" }] })),
    premiumOffer: mockPremiumOffer(),
    checkoutRecovery: selected === "checkout",
    promotions: selected === "promotion" ? [mockPromotion()] : selected === "shop-tip" ? [shopMarketing()] : new URLSearchParams(globalThis.location?.search).get("gifts") === "rewards" ? [rewardMarketing(giftRewards)] : [],
    shopMarketing: null,
  };
}

export function mockStatusIncident() {
  return selected === "incident" ? { name: "Messages are slow to send", body: "We found the cause and are rolling out a fix." } : null;
}
