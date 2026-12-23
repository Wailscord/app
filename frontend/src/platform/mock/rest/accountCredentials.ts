import type { CurrentUser } from "@/discord/types";
import { dispatch, later } from "../emitter";
import { accounts } from "../fixtures/users";
import type { MockState } from "../state";
import { fail, noContent, ok, type Route } from "./core";
import { ACCOUNT_MFA_FIXTURE, fixtureMFAError, verifyFixtureMFA, fixtureMFARequired } from "./mfa";

export type AccountCredentialsFixtureMode = "success" | "removal-ready" | "captcha-unavailable" | "invalid-password" | "invalid-code" | "email-token-expired" | "username-required" | "owned-teams" | "owned-guilds" | "mfa-required" | "malformed-user" | "request-failed" | "unconfirmed-phone";
interface CredentialFixture {
  user: CurrentUser;
  mode: AccountCredentialsFixtureMode;
  emailCodeSent: boolean;
  emailVerified: boolean;
  phone: string | null;
  phoneVerified: boolean;
  mfaIssued: boolean;
  stepUpVerified: boolean;
  removed?: "disable" | "delete";
}
const fixtures = new WeakMap<MockState, CredentialFixture>();
const phoneReasons = ["user_settings_update", "user_action_required"];
const modes: AccountCredentialsFixtureMode[] = ["success", "removal-ready", "captcha-unavailable", "invalid-password", "invalid-code", "email-token-expired", "username-required", "owned-teams", "owned-guilds", "mfa-required", "malformed-user", "request-failed", "unconfirmed-phone"];

export function accountAgeFixture() {
  if (!accounts.primary) return;
  const mode = new URLSearchParams(globalThis.location?.search).get("ageGate");
  switch (mode) {
    case "assigned": return { status: 4, rollout: true };
    case "inferred-teen": return { status: 5, rollout: true };
    case "adult": return { status: 3, rollout: true };
    case "teen": return { status: 2, rollout: true };
    case "incode":
    case "unconfirmed": return { status: 1, rollout: true };
    case "legacy-assigned": return { status: 4, rollout: false };
    case "legacy-teen": return { status: 2, rollout: false };
  }
}

function fixture(state: MockState): CredentialFixture {
  let value = fixtures.get(state);
  if (!value || value.user.id !== accounts.me.id) {
    const requested = new URLSearchParams(globalThis.location?.search).get("accountCredentials");
    const mode = modes.find((mode) => mode === requested) ?? "success";
    value = { user: { ...accounts.me }, mode, emailCodeSent: false, emailVerified: false, phone: null, phoneVerified: false, mfaIssued: false, stepUpVerified: false };
    const age = accountAgeFixture();
    if (age) value.user.age_verification_status = age.status;
    fixtures.set(state, value);
  }
  return value;
}

export function accountCredentialsUser(state: MockState): CurrentUser {
  return fixture(state).user;
}

export function setAccountCredentialsFixture(state: MockState, mode: AccountCredentialsFixtureMode): void {
  fixture(state).mode = mode;
  clearAccountCredentialsFixtureProofs(state);
}

export function clearAccountCredentialsFixtureProofs(state: MockState): void {
  const value = fixtures.get(state);
  if (!value) return;
  value.emailCodeSent = value.emailVerified = value.phoneVerified = value.mfaIssued = value.stepUpVerified = false;
  value.phone = null;
  value.removed = undefined;
}

export function accountCredentialsMFATicketIssued(state: MockState, ticket: unknown): boolean {
  const value = fixtures.get(state);
  return !!value && value.user.id === accounts.me.id && value.mfaIssued && ticket === ACCOUNT_MFA_FIXTURE.ticket;
}

export function completeAccountCredentialsRemoval(state: MockState, accountId: unknown, action: unknown): void {
  const value = fixtures.get(state);
  if (!value || accountId !== accounts.me.id || value.user.id !== accountId || value.removed !== action || !value.removed) {
    throw new Error("Account removal was not confirmed for this login.");
  }
  clearAccountCredentialsFixtureProofs(state);
}

function scopedCredentialsRoutes(routes: Route[]): Route[] {
  return routes.map((route) => ({ ...route, handler: (req, state) => {
    const value = fixture(state);
    if (req.mfa) {
      if (!accountCredentialsMFATicketIssued(state, req.mfa.ticket)) return fixtureMFAError(60006, "The verification request expired.");
      const error = verifyFixtureMFA(req.mfa, ACCOUNT_MFA_FIXTURE.ticket);
      if (error) return error;
      value.stepUpVerified = true;
    }
    try { return route.handler(req, state); }
    finally { value.stepUpVerified = false; }
  } }));
}

function fieldError(field: string, message: string, code = 50035) {
  return ok({ code, message: "Invalid Form Body", errors: { [field]: { _errors: [{ code: "INVALID_VALUE", message }] } } }, 400);
}
function rejection(value: CredentialFixture, password?: unknown) {
  if (value.mode === "request-failed") return fail(503, 0, "The offline account service is unavailable.");
  if (value.mode === "captcha-unavailable") return ok({ captcha_key: ["captcha-required"], captcha_service: "offline-unavailable", captcha_sitekey: "offline-unavailable" }, 400);
  if (value.mode === "mfa-required" && !value.stepUpVerified) {
    value.mfaIssued = true;
    return fixtureMFARequired(ACCOUNT_MFA_FIXTURE.ticket, !!value.user.phone && ((value.user.flags ?? 0) & 16) !== 0);
  }
  if (password !== undefined && (value.mode === "invalid-password" || password !== "fixture-password")) return fieldError("password", "Password does not match.", 50018);
  return null;
}

export const accountCredentialsRoutes: Route[] = scopedCredentialsRoutes([
  { method: "GET", pattern: /^\/users\/@me$/, matches: (_req, state) => fixtures.has(state), handler: (_req, state) => {
    const value = fixture(state);
    if (value.mode === "request-failed") return fail(503, 0, "The offline account service is unavailable.");
    if (value.mode === "malformed-user") return ok({ verified: true });
    return ok({ ...value.user });
  } },
  { method: "POST", pattern: /^\/users\/@me\/age-verification\/reset$/, handler: ({ body, query }, state) => {
    const value = fixture(state);
    if (!accounts.primary || value.user.age_verification_status !== 4 || Object.keys(body).length || Object.keys(query).length) {
      return fail(403, 50001, "No removable age group.");
    }
    const error = rejection(value);
    if (error) return error;
    value.user.age_verification_status = 1;
    return noContent();
  } },
  { method: "GET", pattern: /^\/teams$/, handler: (_req, state) => {
    const value = fixture(state);
    return rejection(value) ?? ok(value.mode === "owned-teams" ? [{ id: "fixture-owned-team", owner_user_id: value.user.id, name: "Offline developer team" }] : []);
  } },
  { method: "POST", pattern: /^\/users\/@me\/pomelo-attempt$/, handler: ({ body }, state) => rejection(fixture(state)) ?? ok({ taken: body.username === "taken.username" }) },
  { method: "PUT", pattern: /^\/users\/@me\/email$/, handler: (_req, state) => {
    const value = fixture(state), error = rejection(value);
    if (error) return error;
    value.emailCodeSent = true; value.emailVerified = false;
    return noContent();
  } },
  { method: "POST", pattern: /^\/users\/@me\/email\/verify-code$/, handler: ({ body }, state) => {
    const value = fixture(state), error = rejection(value);
    if (error) return error;
    if (!value.emailCodeSent || body.code !== "123456" || value.mode === "invalid-code") return fieldError("code", "Invalid verification code.");
    value.emailVerified = true;
    return ok({ token: "fixture-email-proof" });
  } },
  { method: "PATCH", pattern: /^\/users\/@me$/, matches: ({ body }) => ["username", "discriminator", "email", "email_token", "password", "new_password"].some((field) => field in body), handler: ({ body }, state) => {
    const value = fixture(state), error = rejection(value, body.password);
    if (error) return error;
    if (value.mode === "username-required" && body.username == null) return fieldError("username", "Update your username before changing account settings.");
    if (body.email !== undefined) {
      if (typeof body.email !== "string" || !body.email.includes("@")) return fieldError("email", "Enter a valid email address.");
      if (value.user.verified && (!value.emailVerified || body.email_token !== "fixture-email-proof" || value.mode === "email-token-expired")) return fieldError("email_token", "Email verification has expired.");
    }
    if (body.username !== undefined && (typeof body.username !== "string" || !body.username || body.username === "taken.username")) return fieldError("username", "This username is unavailable.");
    if (body.new_password !== undefined && (typeof body.new_password !== "string" || body.new_password.length < 8)) return fieldError("new_password", "Password must be at least 8 characters.");
    if (value.mode === "malformed-user") return ok({ username: body.username });
    if (typeof body.username === "string") value.user.username = body.username;
    if (typeof body.discriminator === "string") value.user.discriminator = body.discriminator;
    if (typeof body.email === "string") { value.user.email = body.email; value.user.verified = false; value.emailVerified = false; }
    return ok({ ...value.user });
  } },
  { method: "PATCH", pattern: /^\/users\/@me\/agreements$/, handler: ({ body }) => {
    if (body.terms !== true || body.privacy !== true) return fail(400, 50035, "Accept the terms and the privacy policy.");
    later(300, () => dispatch("USER_REQUIRED_ACTION_UPDATE", { required_action: null }));
    return noContent();
  } },
  { method: "POST", pattern: /^\/phone-verifications\/verify$/, handler: ({ body }, state) => {
    const value = fixture(state), error = rejection(value);
    if (error) return error;
    if (!value.phone || value.phone !== body.phone || body.code !== "123456" || value.mode === "invalid-code") return fieldError("code", "Invalid verification code.");
    value.phoneVerified = true;
    return ok({ token: "fixture-phone-proof" });
  } },
  { method: "POST", pattern: /^\/users\/@me\/phone(?:\/reverify)?$/, handler: ({ body }, state) => {
    const value = fixture(state), error = rejection(value, body.password);
    if (error) return error;
    if (!phoneReasons.includes(String(body.change_phone_reason))) return fieldError("change_phone_reason", "Invalid phone change reason.");
    if (body.phone !== undefined) {
      if (typeof body.phone !== "string" || !/^\+[1-9]\d{6,14}$/.test(body.phone)) return fieldError("phone", "Enter an international phone number including its country code.");
      value.phone = body.phone; value.phoneVerified = false;
    } else {
      if (!value.phoneVerified || body.phone_token !== "fixture-phone-proof" || body.password === undefined) return fieldError("phone_token", "Verify the phone number first.");
      if (value.mode !== "unconfirmed-phone") value.user.phone = value.phone;
      if (body.change_phone_reason === "user_action_required") later(300, () => dispatch("USER_REQUIRED_ACTION_UPDATE", { required_action: null }));
      value.phoneVerified = false;
    }
    return noContent();
  } },
  { method: "DELETE", pattern: /^\/users\/@me\/phone$/, handler: ({ body }, state) => {
    const value = fixture(state), error = rejection(value, body.password);
    if (error) return error;
    if (!value.user.email) return fieldError("phone", "Add an email address before removing your phone number.");
    if (!phoneReasons.includes(String(body.change_phone_reason))) return fieldError("change_phone_reason", "Invalid phone change reason.");
    if (value.mode !== "unconfirmed-phone") { value.user.phone = null; value.user.flags = (value.user.flags ?? 0) & ~16; }
    return noContent();
  } },
  { method: "POST", pattern: /^\/users\/@me\/(disable|delete)$/, handler: ({ body, params: [action] }, state) => {
    const value = fixture(state), error = rejection(value, value.user.email != null || value.user.phone != null ? body.password : undefined);
    if (error) return error;
    if (value.mode === "owned-guilds" || value.mode === "owned-teams") return fail(400, 40007, "Transfer ownership before removing this account.");
    value.removed = action === "delete" ? "delete" : "disable";
    return noContent();
  } },
]);
