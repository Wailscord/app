import type { CurrentUser } from "@/discord/types";
import type { BackupCode, SecurityKey, SecurityUser } from "@/stores/accountSecurity";
import type { APIResponse } from "../../types";
import { accounts } from "../fixtures/users";
import { dispatch, later } from "../emitter";
import type { MockState } from "../state";
import { fail, ok, type Req, type Route } from "./core";
import { accountCredentialsUser } from "./accountCredentials";

const modes = ["enabled", "disabled", "unverified", "passkey-only", "totp-only", "last-key", "restricted", "error", "key-update"] as const;
export type AccountSecurityFixtureMode = typeof modes[number];
export const ACCOUNT_SECURITY_FIXTURE = {
  password: "mock-security-password", totpCode: "123456", emailKey: "A1B2C3D4", keyId: "offline-security-key-1",
} as const;

interface Fixture {
  mode: AccountSecurityFixtureMode;
  account: string;
  user: SecurityUser;
  keys: SecurityKey[];
  codes: BackupCode[];
  sequence: number;
  nonce: string;
  regenerateNonce: string;
  expiresAt: number;
  verified: boolean;
}

const sessions = new WeakMap<MockState, Fixture>();

function codeSet(generation: number): BackupCode[] {
  return Array.from({ length: 10 }, (_, index) => ({ code: `${generation.toString(16).padStart(4, "0")}${(index + 1).toString(16).padStart(4, "0")}`, consumed: generation === 1 && index === 0 }));
}

export function configureAccountSecurityFixture(state: MockState, mode: AccountSecurityFixtureMode, current: CurrentUser = accounts.me): void {
  const types = mode === "disabled" || mode === "unverified" ? [] :
    mode === "passkey-only" || mode === "last-key" ? [1] : mode === "totp-only" ? [2] : [1, 2];
  const user: SecurityUser = accountCredentialsUser(state);
  Object.assign(user, { verified: mode !== "unverified", mfa_enabled: types.length > 0,
    authenticator_types: types, flags: mode === "restricted" ? 1 : 0, email: current.email ?? "security@example.invalid",
    phone: mode === "disabled" || mode === "unverified" ? null : "+12025550141" });
  sessions.set(state, { mode, account: current.id, user, keys: types.includes(1) ? [{
    id: ACCOUNT_SECURITY_FIXTURE.keyId, name: "Offline security key", type: 1, last_used: "2026-12-01T10:00:00.000Z",
  }] : [], codes: codeSet(1), sequence: 1, nonce: "", regenerateNonce: "", expiresAt: 0, verified: false });
}

function fixture(state: MockState): Fixture | undefined {
  let current = sessions.get(state);
  const account = accounts.me;
  if (current && current.account !== account.id) { sessions.delete(state); current = undefined; }
  if (!current) {
    const requested = new URLSearchParams(globalThis.location?.search).get("accountSecurity");
    const mode = modes.find((item) => item === requested);
    if (!mode) return;
    configureAccountSecurityFixture(state, mode);
    current = sessions.get(state);
  }
  return current;
}

export function accountSecurityUser(state: MockState) {
  return fixture(state)?.user;
}

export function clearAccountSecurityFixtureProofs(state: MockState): void {
  const current = sessions.get(state);
  if (!current) return;
  current.nonce = current.regenerateNonce = "";
  current.expiresAt = 0;
  current.verified = false;
}

function userResponse(current: Fixture) { return structuredClone(current.user); }
function refreshMFA(current: Fixture) {
  const types = current.user.authenticator_types ?? [];
  current.user.mfa_enabled = types.some((type) => type === 1 || type === 2);
  if (!current.user.mfa_enabled) { current.user.flags = (current.user.flags ?? 0) & ~16; current.user.authenticator_types = types.filter((type) => type !== 3); }
}

function withFixture(handler: (req: Req, current: Fixture) => APIResponse) {
  return (req: Req, state: MockState): APIResponse => {
    const current = fixture(state);
    if (!current) return fail(501, 0, "Choose an explicit offline accountSecurity fixture.");
    if (current.mode === "error") return fail(503, 0, "Offline security service unavailable.");
    return handler(req, current);
  };
}

function toggleAuthenticator(req: Req, current: Fixture) {
  const enabled = req.path.endsWith("/enable");
  const flags = BigInt(current.user.flags ?? 0) | BigInt(current.user.public_flags ?? 0);
  if (!enabled && (flags & 0xc000000000001n) !== 0n) return fail(403, 50013, "This cannot be disabled for staff.");
  if (enabled && (!current.user.verified || typeof req.body.secret !== "string" || !/^[A-Z2-7]{32}$/.test(req.body.secret))) {
    return fail(400, 50035, "Verify your email and provide a valid authenticator secret.");
  }
  if (enabled && req.body.code !== ACCOUNT_SECURITY_FIXTURE.totpCode) return fail(400, 60008, "Invalid two-factor code.");
  const types = current.user.authenticator_types ?? [];
  current.user.authenticator_types = enabled ? [...new Set([...types, 2])] : types.filter((type) => type !== 2);
  refreshMFA(current);
  if (enabled) current.codes = codeSet(++current.sequence);
  return ok({ user: userResponse(current), ...(enabled ? { backup_codes: structuredClone(current.codes) } : {}) });
}

function toggleSMS(req: Req, current: Fixture) {
  const enabled = req.path.endsWith("/enable");
  const flags = BigInt(current.user.flags ?? 0) | BigInt(current.user.public_flags ?? 0);
  if (enabled && (!current.user.phone || !current.user.authenticator_types?.includes(2) || !current.user.verified || (flags & 0xc000000000003n) !== 0n)) {
    return fail(400, 50035, "SMS authentication is unavailable for this account.");
  }
  if (!enabled && req.body.password !== ACCOUNT_SECURITY_FIXTURE.password) return fail(400, 50018, "Invalid password.");
  current.user.flags = enabled ? (current.user.flags ?? 0) | 16 : (current.user.flags ?? 0) & ~16;
  const types = current.user.authenticator_types ?? [];
  current.user.authenticator_types = enabled ? [...new Set([...types, 3])] : types.filter((type) => type !== 3);
  return ok({ user: userResponse(current) });
}

function backupChallenge(req: Req, current: Fixture) {
  if (!current.user.mfa_enabled) return fail(400, 50035, "Multi-Factor Authentication is not enabled.");
  if (req.body.password !== ACCOUNT_SECURITY_FIXTURE.password) return fail(400, 50018, "Invalid password.");
  current.nonce = `mock-view-${++current.sequence}`;
  current.regenerateNonce = `mock-regenerate-${current.sequence}`;
  current.expiresAt = Date.now() + 30 * 60_000;
  current.verified = false;
  return ok({ nonce: current.nonce, regenerate_nonce: current.regenerateNonce });
}

function verifyBackupCodes(req: Req, current: Fixture) {
  if (Date.now() >= current.expiresAt || typeof req.body.regenerate !== "boolean" || !current.user.mfa_enabled || req.body.key !== ACCOUNT_SECURITY_FIXTURE.emailKey ||
      (req.body.regenerate ? !current.verified || req.body.nonce !== current.regenerateNonce : !current.nonce || req.body.nonce !== current.nonce)) {
    return fail(400, 50035, "Invalid or expired verification key.");
  }
  if (req.body.regenerate) {
    current.regenerateNonce = "";
    current.verified = false;
    current.codes = codeSet(++current.sequence);
  } else { current.verified = true; current.nonce = ""; }
  return ok({ backup_codes: structuredClone(current.codes) });
}

export const accountSecurityRoutes: Route[] = [
  { method: "GET", pattern: /^\/users\/@me$/, matches: (_req, state) => fixture(state) !== undefined,
    handler: withFixture((_req, current) => ok(userResponse(current))) },
  { method: "POST", pattern: /^\/users\/@me\/mfa\/totp\/(?:enable|disable)$/, handler: withFixture(toggleAuthenticator) },
  { method: "POST", pattern: /^\/users\/@me\/mfa\/sms\/(?:enable|disable)$/, handler: withFixture(toggleSMS) },
  { method: "POST", pattern: /^\/auth\/verify\/view-backup-codes-challenge$/, handler: withFixture(backupChallenge) },
  { method: "POST", pattern: /^\/users\/@me\/mfa\/codes-verification$/, handler: withFixture(verifyBackupCodes) },
  { method: "GET", pattern: /^\/users\/@me\/mfa\/webauthn\/credentials$/, handler: withFixture((_req, current) => {
    if (current.mode === "key-update") {
      current.mode = "enabled";
      later(0, () => {
        if (accounts.me.id !== current.account || !current.keys[0]) return;
        current.keys[0].name = "Renamed on another device";
        dispatch("AUTHENTICATOR_UPDATE", {});
      });
    }
    return ok(structuredClone(current.keys));
  }) },
  { method: "POST", pattern: /^\/users\/@me\/mfa\/webauthn\/credentials$/, handler: withFixture(() => fail(501, 0, "Offline fixtures cannot grant discord.com WebAuthn relying-party authority.")) },
  { method: "PATCH", pattern: /^\/users\/@me\/mfa\/webauthn\/credentials\/([^/]+)$/, handler: withFixture((req, current) => {
    const key = current.keys.find((candidate) => candidate.id === decodeURIComponent(req.params[0]));
    if (!key) return fail(404, 10003, "Unknown security key.");
    if (typeof req.body.name !== "string" || !req.body.name.trim() || req.body.name.length > 32) return fail(400, 50035, "Enter a security key name between 1 and 32 characters.");
    key.name = req.body.name;
    return ok(structuredClone(key));
  }) },
  { method: "DELETE", pattern: /^\/users\/@me\/mfa\/webauthn\/credentials\/([^/]+)$/, handler: withFixture((req, current) => {
    const id = decodeURIComponent(req.params[0]);
    if (!current.keys.some((key) => key.id === id)) return fail(404, 10003, "Unknown security key.");
    current.keys = current.keys.filter((key) => key.id !== id);
    if (!current.keys.length) current.user.authenticator_types = current.user.authenticator_types?.filter((type) => type !== 1);
    refreshMFA(current);
    return { status: 204, body: null };
  }) },
];
