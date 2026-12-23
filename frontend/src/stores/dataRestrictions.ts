import { defineStore } from "./core";
import { on } from "./dispatcher";
import { getCurrentUser } from "./user";

export const useDataRestrictions = defineStore(() => ({ v: 0, adsDisabled: false, teenDefaults: 0, ageGates: 0, webMessagesLocked: true, webMessagesOptedOut: true }));

interface AccountRestrictions {
  ad_personalization_toggles_disabled?: boolean;
  swp_message_promotion_locked?: boolean;
  swp_message_promotion_default_opted_out?: boolean | null;
  regional_feature_config?: { teen_by_default_settings?: number; age_gated_features?: number };
}

on<AccountRestrictions>("READY", (data) => {
  useDataRestrictions.setState({
    adsDisabled: data.ad_personalization_toggles_disabled === true,
    teenDefaults: data.regional_feature_config?.teen_by_default_settings ?? 0,
    ageGates: data.regional_feature_config?.age_gated_features ?? 0,
    webMessagesLocked: data.swp_message_promotion_locked ?? true,
    webMessagesOptedOut: data.swp_message_promotion_default_opted_out ?? true,
  });
});

export function requiresDMVerification(): boolean {
  const status = getCurrentUser()?.age_verification_status;
  return status !== 3 && status !== 4 && (useDataRestrictions.getState().ageGates & 4) !== 0;
}
