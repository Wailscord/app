import { useEffect, useState } from "react";
import { AppService } from "@/platform/native";
import type { RegistrationOptions } from "@/platform/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { locatePhone } from "./phone";

export interface RegistrationRules {
  consentRequired: boolean | null;
  minimumAge: number | null;
  promotionalEmail: { required: boolean; preChecked: boolean };
  trackingCopy: boolean;
}

const initial: RegistrationRules = {
  consentRequired: null, minimumAge: null, promotionalEmail: { required: false, preChecked: false }, trackingCopy: false,
};
const trackingExperiment = murmurhash3("2026-09-registration-email-opt-in-copy");

export function registrationRules({ location, experiments }: RegistrationOptions, consentRequired: boolean | null): RegistrationRules {
  const promotion = location?.promotional_email_opt_in;
  return {
    consentRequired: consentRequired ?? location?.consent_required ?? true,
    minimumAge: location?.minimum_age ?? null,
    promotionalEmail: { required: promotion?.required ?? false, preChecked: promotion?.pre_checked ?? false },
    trackingCopy: experiments?.assignments?.findLast(([hash]) => hash === trackingExperiment)?.[1] === 1,
  };
}

export function useRegistrationRules(enabled: boolean): RegistrationRules {
  const [rules, setRules] = useState(initial);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    const requireConsent = () => { if (current) setRules((rules) => ({ ...rules, consentRequired: rules.consentRequired ?? true })); };
    const timer = setTimeout(requireConsent, 5000);
    AppService.registrationOptions().then((options) => {
      if (!current) return;
      setRules((rules) => registrationRules(options, rules.consentRequired));
      locatePhone(options.location?.country_code);
    }, requireConsent).finally(() => clearTimeout(timer));
    return () => { current = false; clearTimeout(timer); };
  }, [enabled]);
  return rules;
}
