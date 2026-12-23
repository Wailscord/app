import { useEffect } from "react";
import { create } from "zustand";
import { api } from "./actions/messages";
import { promotionTier } from "./actions/giftPromotions";
import { useReferralRevision } from "./actions/referrals";
import { DiscoveryContent, dismissRecurring, isDiscoveryObjectDismissed } from "./discovery";
import { on } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { useCurrentUser } from "./user";
import { useUserSettingsStore } from "./userSettings";

interface Eligibility { referrals_remaining: number; reminder_state_id?: string | null; recurring_reminder_state_id?: string | null }
const useEligibility = create<{ account?: string; value?: Eligibility }>(() => ({}));
on("LOGOUT", () => useEligibility.setState({ account: undefined, value: undefined }));

export function useReferralReminder() {
  const user = useCurrentUser(), revision = useReferralRevision(), connected = useLurkingStore((state) => state.connected);
  const eligible = !!user?.verified && promotionTier(user) === "nitro";
  useEffect(() => {
    if (!eligible || !connected || !user) return;
    const abort = new AbortController();
    api<Eligibility>("GET", "/users/@me/referrals/eligibility", undefined, undefined, undefined, abort.signal)
      .then((value) => useEligibility.setState({ account: user.id, value }), () => undefined);
    return () => abort.abort();
  }, [eligible, connected, revision, user?.id]);
  useUserSettingsStore((state) => state.v);
  const { account, value } = useEligibility();
  const id = value?.reminder_state_id;
  if (!eligible || !id || account !== user?.id || !(value.referrals_remaining > 0)) return;
  if (isDiscoveryObjectDismissed(DiscoveryContent.REFERRAL_PROGRAM_POPOVER_V2, id)) return;
  return { again: value.recurring_reminder_state_id != null, dismiss: () => dismissRecurring(DiscoveryContent.REFERRAL_PROGRAM_POPOVER_V2, id) };
}
