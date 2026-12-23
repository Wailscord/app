import { defineStore } from "./core";
import { on } from "./dispatcher";

export const useRequiredAction = defineStore(() => ({ v: 0, action: null as string | null }));

on<{ required_action?: string | null }>(["READY", "USER_REQUIRED_ACTION_UPDATE"], ({ required_action }) => {
  useRequiredAction.setState({ action: required_action ?? null });
});

export type VerificationType = "captcha" | "email" | "phone" | "reverify_email" | "reverify_phone";

const verificationTypes: Record<string, VerificationType[]> = {
  REQUIRE_CAPTCHA: ["captcha"],
  REQUIRE_VERIFIED_EMAIL: ["email"],
  REQUIRE_VERIFIED_PHONE: ["phone"],
  REQUIRE_REVERIFIED_EMAIL: ["reverify_email"],
  REQUIRE_REVERIFIED_PHONE: ["reverify_phone"],
  REQUIRE_VERIFIED_EMAIL_OR_VERIFIED_PHONE: ["email", "phone"],
  REQUIRE_REVERIFIED_EMAIL_OR_VERIFIED_PHONE: ["phone", "reverify_email"],
  REQUIRE_VERIFIED_EMAIL_OR_REVERIFIED_PHONE: ["email", "reverify_phone"],
  REQUIRE_REVERIFIED_EMAIL_OR_REVERIFIED_PHONE: ["reverify_email", "reverify_phone"],
};

export function requiredVerifications(action: string | null): VerificationType[] {
  return action != null && Object.hasOwn(verificationTypes, action) ? verificationTypes[action] : [];
}

export function phoneReverificationRequired() {
  return requiredVerifications(useRequiredAction.getState().action).includes("reverify_phone");
}
