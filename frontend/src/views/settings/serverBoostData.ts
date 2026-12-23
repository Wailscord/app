import type { CurrentUser } from "@/discord/types";
import { t } from "@/i18n";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { nitroSKU } from "@/stores/actions/referrals";
import { boostTierLimits } from "@/views/guildSpace/boosts/BoostTierTable";
import { boostSlotCanceled } from "@/views/guildSpace/boosts/manageData";
import type { BoostSlot } from "@/views/guildSpace/boosts/model";
import { boostPlanSKU, boostSubscriptionEligibility, ownedBoostSubscription, type BoostSubscription } from "@/views/guildSpace/boosts/policy";

type Plan = BoostSubscription & { trial_ends_at?: string | null };
export interface BoostPlanState { subscription?: Plan; end?: number }

export async function loadBoostPlan(session: PrivatePanelSession): Promise<BoostPlanState> {
  const rows = await session.request<Plan[]>("GET", "/users/@me/billing/subscriptions");
  const subscription = ownedBoostSubscription(rows, session.account) ?? undefined;
  return { subscription, end: subscription && Date.parse(subscription.current_period_end) };
}

export function pauseLocked(subscription: BoostSubscription | undefined) {
  return boostSubscriptionEligibility(subscription ? { ...subscription, payment_gateway: null, renewal_mutations: null } : null) === "paused";
}

export function coolingDown(slot: BoostSlot, now: number) {
  return slot.cooldown_ends_at != null && Date.parse(slot.cooldown_ends_at) >= now;
}

export function includedBoosts(subscription: BoostSubscription | undefined) {
  return subscription?.items.some((item) => boostPlanSKU(item.plan_id) === nitroSKU) ? 2 : 0;
}

export function boostCounts(slots: readonly BoostSlot[], { subscription }: BoostPlanState) {
  const byGuild = new Map<string, BoostSlot[]>(), unused: BoostSlot[] = [];
  let active = 0;
  for (const slot of slots) {
    if (!boostSlotCanceled(slot, subscription)) active++;
    const guildId = slot.premium_guild_subscription?.guild_id;
    if (!guildId) { unused.push(slot); continue; }
    const applied = byGuild.get(guildId);
    if (applied) applied.push(slot);
    else byGuild.set(guildId, [slot]);
  }
  return { byGuild, unused, cancelable: active > includedBoosts(subscription) };
}

export function freeIncludedBoosts(user: CurrentUser, { subscription }: BoostPlanState, slots: readonly BoostSlot[], now: number) {
  const included = includedBoosts(subscription);
  if (user.premium_type !== 2 || !included || included !== slots.length || pauseLocked(subscription)) return 0;
  return slots.filter((slot) => !slot.premium_guild_subscription && !coolingDown(slot, now)).length;
}

export function boostCooldown(end: number, now: number) {
  const minutes = Math.max(0, Math.floor((end - now) / 60_000));
  return { days: Math.floor(minutes / 1440), hours: Math.floor(minutes % 1440 / 60), minutes: minutes % 60 };
}

export function boostPerk(tier: number, slotId: string) {
  const limits = tier > 0 ? boostTierLimits[tier] : undefined;
  if (!limits) return;
  const perks = [
    t("dLlKX/", { numEmojiSlots: limits.emoji }), t("+ANIfv", { numStickerSlots: limits.stickers }), t("4gt60b", { numSoundboardSlots: limits.sounds }),
    t("XahSjZ", { resolution: limits.resolution, framerate: limits.framerate }), t("NbNs7S", { bitrate: limits.bitrate }),
    t("VVKcpn", { filesize: limits.upload }), t("TbpCvv", { numVideoStageSeats: limits.seats }), t("LDyX3i"), t("YtGlPW"),
  ];
  if (tier >= 2) perks.push(t("SztbtN"), t("3GK91n"));
  if (tier >= 3) perks.push(t("XUUJd+"));
  let hash = 0;
  for (let i = 0; i < slotId.length; i++) hash = 31 * hash + slotId.charCodeAt(i) | 0;
  return perks[Math.abs(hash) % perks.length];
}
