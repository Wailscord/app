import type { CurrentUser } from "@/discord/types";
import type { APIResponse, MFAVerification, MFAVerificationType } from "../../types";
import type { MockState } from "../state";
import { fail, ok, type Route } from "./core";

export const ACCOUNT_MFA_FIXTURE = {
  ticket: "fixture-account-credentials",
  deviceTicket: "fixture-device-logout",
  code: "123456",
  password: "fixture-password",
  backupCode: "abcd1234",
} as const;

export function fixtureMFARequired(ticket: string, phone: boolean): APIResponse {
  const methods: MFAVerificationType[] = ["totp", "password", "backup"];
  if (phone) methods.push("sms");
  return ok({ code: 60003, message: "Two-factor authentication is required.", mfa: { ticket, methods: methods.map((type) => ({ type })) } }, 401);
}

export function fixtureMFAError(code: number, message: string): APIResponse {
  return { ...fail(400, code, message), mfaError: true };
}

export function verifyFixtureMFA(proof: MFAVerification, ticket: string): APIResponse | null {
  if (proof.ticket !== ticket) return fixtureMFAError(60006, "The verification request expired.");
  let expected: string;
  switch (proof.mfa_type) {
    case "totp":
    case "sms": expected = ACCOUNT_MFA_FIXTURE.code; break;
    case "password": expected = ACCOUNT_MFA_FIXTURE.password; break;
    case "backup": expected = ACCOUNT_MFA_FIXTURE.backupCode; break;
    default: return { ...fail(501, 0, "Security keys require genuine relying-party authority."), mfaError: true };
  }
  return proof.data === expected ? null : fixtureMFAError(60008, "Invalid verification code or password.");
}

export function mfaSMSRoutes(currentUser: (state: MockState) => CurrentUser, issued: (state: MockState, ticket: unknown) => boolean): Route[] {
  return [{ method: "POST", pattern: /^\/auth\/mfa\/sms\/send$/, handler: ({ body }, state) => {
    const user = currentUser(state);
    if (!issued(state, body.ticket)) return fail(400, 60006, "The verification request expired.");
    if (!user.phone || ((user.flags ?? 0) & 16) === 0) return fail(400, 50035, "SMS verification is unavailable for this account.");
    return ok({ phone: `**** ${user.phone.slice(-4)}` });
  } }];
}
