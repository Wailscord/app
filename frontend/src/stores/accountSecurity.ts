import { useEffect, useSyncExternalStore } from "react";
import type { CurrentUser } from "@/discord/types";
import { DiscordService } from "@/platform/native";
import { requestInSession, responseInSession } from "./actions/messages";
import { defineStore } from "./core";
import { emit, on } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { beginAccountUpdate, getCurrentUser, getCurrentUserId, useUserStore } from "./user";
import { isJoinedGuild, useGuildStore } from "./guild";
import { useMemberStore } from "./member";
import { can } from "./permission";
import { Permissions } from "@/utils/permissions";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";

export interface SecurityKey {
  id: string;
  name: string;
  type: number;
  last_used: string | null;
}

export interface BackupCode { code: string; consumed: boolean }
export interface AuthenticatorEnrollment { secret: string; uri: string }
export type SecurityUser = CurrentUser & { authenticator_types?: number[] };
export interface AccountSecurityPolicy {
  disableAuthenticator: "staff" | "subscriptions" | null;
  sms: "staff" | "partner" | "email" | null;
}

const STAFF = 0xc000000000001n;

function accountFlags(user: CurrentUser | undefined) {
  return BigInt(user?.flags ?? 0) | BigInt(user?.public_flags ?? 0);
}

export function isStaffAccount(user: CurrentUser | undefined) {
  return (accountFlags(user) & STAFF) !== 0n;
}

function removalRestriction(): AccountSecurityPolicy["disableAuthenticator"] {
  if (isStaffAccount(getCurrentUser())) return "staff";
  for (const guild of useGuildStore.getState().guilds.values()) {
    if (guild.features?.includes("ROLE_SUBSCRIPTIONS_AVAILABLE_FOR_PURCHASE") && isJoinedGuild(guild.id) &&
      can(Permissions.ADMINISTRATOR, guild)) return "subscriptions";
  }
  return null;
}

function smsRestriction(user: CurrentUser | undefined): AccountSecurityPolicy["sms"] {
  const flags = accountFlags(user);
  return (flags & STAFF) !== 0n ? "staff" : (flags & 2n) !== 0n ? "partner" : !user?.email ? "email" : null;
}

function watchRemovalPolicy(listener: () => void) {
  const user = useUserStore.subscribe(listener);
  const guild = useGuildStore.subscribe(listener);
  const member = useMemberStore.subscribe(listener);
  return () => { user(); guild(); member(); };
}

export function useAccountSecurityPolicy(user: CurrentUser | undefined): AccountSecurityPolicy {
  const disableAuthenticator = useSyncExternalStore(watchRemovalPolicy, removalRestriction, removalRestriction);
  return { disableAuthenticator, sms: smsRestriction(user) };
}

export interface SecurityKeyCapability {
  supported: boolean;
  authorized: boolean;
  origin: string;
  relyingParty: "discord.com";
  blocker: "insecure-context" | "credential-api-unavailable" | "relying-party-authority-unavailable" | null;
}

export interface AccountSecuritySession {
  readonly closed: boolean;
  readonly backupChallengeExpiresAt: number;
  close(): void;
  refresh(): Promise<SecurityUser>;
  keys(): Promise<SecurityKey[]>;
  beginAuthenticator(): AuthenticatorEnrollment;
  enableAuthenticator(code: string): Promise<BackupCode[]>;
  disableAuthenticator(confirmedLast: boolean): Promise<"removed" | "confirm-last">;
  enableSMS(phone: string): Promise<void>;
  disableSMS(password: string, phone: CurrentUser["phone"]): Promise<void>;
  requestBackupCodes(password: string): Promise<void>;
  resendBackupCodeEmail(): Promise<void>;
  verifyBackupCodes(key: string): Promise<BackupCode[]>;
  regenerateBackupCodes(): Promise<BackupCode[]>;
  copyBackupCode(item: BackupCode): Promise<void>;
  saveBackupCodes(usedLabel: string, caption?: string): Promise<boolean>;
  renameKey(id: string, name: string): Promise<SecurityKey>;
  removeKey(id: string, confirmedLast?: boolean): Promise<{ keys: SecurityKey[]; confirm?: SecurityKey }>;
  createKey(): Promise<void>;
  registerKey(name: string): Promise<{ key: SecurityKey; codes: BackupCode[] }>;
}

interface BackupChallenge {
  expiresAt: number;
  timer: ReturnType<typeof setTimeout>;
  regenerateNonce: string;
  proof: { viewNonce: string; password: string } | { key: string };
}

interface PrivateSecurityState {
  account: string;
  auth: ReturnType<typeof useUserStore.getState>["authSession"];
  gateway: { generation: number; sessionId: string | null };
  epoch: number;
  closed: boolean;
  busy: "credentials" | "last-key" | "account" | "recovery" | false;
  secret: string;
  recovery: boolean;
  challenge?: BackupChallenge;
  codes: BackupCode[];
  created?: { ticket: string; credential: string };
  controller: AbortController;
}

const keyPath = "/users/@me/mfa/webauthn/credentials";
const useKeySummary = defineStore(() => ({ v: 0, empty: undefined as boolean | undefined }));

export async function checkPasskeyBackup(account: string, signal: AbortSignal): Promise<boolean> {
  const user = getCurrentUser();
  if (signal.aborted || user?.id !== account || !user.verified || !user.mfa_enabled ||
      !useLurkingStore.getState().connected || useStreamerMode.getState().enabled) return false;
  const before = useKeySummary.getState();
  if (before.empty !== undefined) return before.empty;
  const response = await responseInSession(DiscordService.request<unknown>("GET", keyPath));
  if (signal.aborted || before !== useKeySummary.getState() || response.status !== 200 || !Array.isArray(response.body)) return false;
  const empty = response.body.length === 0;
  useKeySummary.setState({ empty });
  return empty;
}

export function usePasskeyBackup(account: string | null) {
  const summary = useKeySummary();
  useEffect(() => {
    if (!account || summary.empty !== undefined) return;
    const controller = new AbortController();
    queueMicrotask(() => {
      void checkPasskeyBackup(account, controller.signal).catch(() => undefined);
    });
    return () => controller.abort();
  }, [account, summary]);
  return !!account && summary.empty === true;
}

const privateSessions = new WeakMap<object, PrivateSecurityState>();
const active = new Set<PrivateSecurityState>();
const listeners = new Set<() => void>();
let generation = 0;

function clearChallenge(state: PrivateSecurityState) {
  if (!state.challenge) return;
  clearTimeout(state.challenge.timer);
  state.challenge = undefined;
}

function currentChallenge(state: PrivateSecurityState) {
  if (state.challenge && Date.now() >= state.challenge.expiresAt) clearChallenge(state);
  return state.challenge;
}

function clear(state: PrivateSecurityState) {
  state.closed = true;
  state.secret = "";
  clearChallenge(state);
  state.codes = [];
  state.created = undefined;
  state.controller.abort();
  active.delete(state);
}

function reset() {
  for (const state of active) clear(state);
  useKeySummary.setState({ empty: undefined });
  generation++;
  for (const listener of listeners) listener();
}

on(["READY", "LOGOUT", "CONNECTION_OPEN", "CONNECTION_CLOSED", "AUTH_SESSION_CHANGE"], reset);
useUserStore.subscribe((next, previous) => {
  if (next.currentUserId !== previous.currentUserId || next.authSession !== previous.authSession) reset();
  else if (next.authenticatorRevision !== previous.authenticatorRevision) {
    useKeySummary.setState({ empty: undefined });
    for (const state of active) {
      if (state.secret && !state.busy) clear(state);
      else if (state.busy === "credentials" || state.busy === "last-key") state.controller.abort();
    }
  }
});
on<Partial<SecurityUser>>("USER_UPDATE", (user) => {
  if (user.id !== getCurrentUserId()) return;
  if (user.mfa_enabled === false || user.verified === false) useKeySummary.setState({ empty: undefined });
  const current = getCurrentUser();
  const changedEmail = "email" in user && (user.email ?? null) !== (current?.email ?? null);
  const revoked = changedEmail || user.verified === false && current?.verified || user.mfa_enabled === false && current?.mfa_enabled;
  const enrolled = Array.isArray(user.authenticator_types) && user.authenticator_types.includes(2);
  if (!revoked && !enrolled && user.mfa_enabled !== false) return;
  for (const state of active) {
    if (state.secret && (revoked || enrolled && !state.busy) ||
        (revoked || user.mfa_enabled === false) && (state.recovery || state.codes.length)) clear(state);
  }
}, "first");
on<Partial<SecurityUser>>("USER_UPDATE", (user) => {
  if (user.id !== getCurrentUserId()) return;
  const types = user.authenticator_types;
  const lostTOTP = "authenticator_types" in user && (!Array.isArray(types) || !types.includes(2));
  if (user.mfa_enabled !== false && !lostTOTP) return;
  for (const state of active) if (state.busy === "last-key") state.controller.abort();
});
useStreamerMode.subscribe((next, previous) => {
  if (hidePersonalInformation(next) !== hidePersonalInformation(previous)) reset();
});
useLurkingStore.subscribe((next, previous) => {
  if (next.generation !== previous.generation || next.sessionId !== previous.sessionId || next.connected !== previous.connected) reset();
});

export function useAccountSecurityGeneration() {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => generation);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function backupCodes(body: unknown): BackupCode[] {
  if (!record(body) || !Array.isArray(body.backup_codes) || body.backup_codes.some((code) =>
    !record(code) || typeof code.code !== "string" || !/^[a-zA-Z0-9]{8}$/.test(code.code) || typeof code.consumed !== "boolean")) {
    throw new Error("Discord did not return valid backup codes.");
  }
  return body.backup_codes.map((code: BackupCode) => ({ code: code.code, consumed: code.consumed }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

function securityKey(body: unknown): SecurityKey {
  if (!record(body) || typeof body.id !== "string" || !body.id || typeof body.name !== "string" || body.type !== 1 ||
      (body.last_used != null && (typeof body.last_used !== "string" || !Number.isFinite(Date.parse(body.last_used))))) {
    throw new Error("Discord did not return a valid security key.");
  }
  return { id: body.id, name: body.name, type: body.type, last_used: typeof body.last_used === "string" ? body.last_used : null };
}

export function readSecurityKeyCapability(): SecurityKeyCapability {
  const origin = globalThis.location?.origin ?? "";
  const supported = typeof PublicKeyCredential !== "undefined" && typeof navigator !== "undefined" && !!navigator.credentials?.create &&
    typeof PublicKeyCredential.parseCreationOptionsFromJSON === "function" && typeof PublicKeyCredential.prototype.toJSON === "function";
  const secure = globalThis.isSecureContext === true;
  const hostname = globalThis.location?.hostname ?? "";
  const authorized = secure && supported && globalThis.location?.protocol === "https:" &&
    (hostname === "discord.com" || hostname.endsWith(".discord.com"));
  return { supported, authorized, origin, relyingParty: "discord.com", blocker: !secure ? "insecure-context" :
    !supported ? "credential-api-unavailable" : !authorized ? "relying-party-authority-unavailable" : null };
}

function base32(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0, out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { bits -= 5; out += alphabet[(value >>> bits) & 31]; }
  }
  if (bits) out += alphabet[(value << (5 - bits)) & 31];
  return out;
}

export function formatBackupCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export function backupCodeText(codes: readonly BackupCode[], usedLabel: string): string {
  return codes.map(({ code, consumed }) => `* ${formatBackupCode(code)}${consumed ? ` (${usedLabel})` : ""}`).join("\r\n");
}

function requireSession(handle: object): PrivateSecurityState {
  const state = privateSessions.get(handle);
  const current = useLurkingStore.getState();
  if (!state || state.closed || !state.account || state.account !== getCurrentUserId() || state.epoch !== generation ||
      state.auth !== useUserStore.getState().authSession || !current.connected ||
      current.generation !== state.gateway.generation || current.sessionId !== state.gateway.sessionId) {
    if (state) clear(state);
    throw new DOMException("The Discord session changed.", "AbortError");
  }
  return state;
}

export function canChangeSMS(phone: CurrentUser["phone"], enable: boolean) {
  const user: SecurityUser | undefined = getCurrentUser();
  if (!user?.verified || !user.mfa_enabled || user.phone !== phone || hidePersonalInformation(useStreamerMode.getState())) return false;
  if (!(user.authenticator_types?.includes(2) ?? useUserStore.getState().readyTOTP)) return false;
  const enabled = ((user.flags ?? 0) & 16) !== 0;
  return enable ? !enabled && !!phone && !smsRestriction(user) : enabled;
}

function recoveryCodes(handle: object) {
  const { codes } = requireSession(handle);
  if (!codes.length || !getCurrentUser()?.mfa_enabled || hidePersonalInformation(useStreamerMode.getState())) {
    throw new DOMException("Backup codes unavailable", "AbortError");
  }
  return codes;
}

async function operation<T>(handle: object, action: (state: PrivateSecurityState) => Promise<T>, scope: "account" | "credentials" | "recovery" = "account"): Promise<T> {
  const state = requireSession(handle);
  if (state.busy) throw new Error("A security operation is already in progress.");
  state.busy = scope;
  try {
    const result = await action(state);
    state.controller.signal.throwIfAborted();
    return result;
  } finally {
    state.busy = false;
    if (!state.closed && state.controller.signal.aborted) state.controller = new AbortController();
  }
}

async function request<T>(handle: object, method: string, path: string, body?: unknown, beforeWrite?: () => void): Promise<T> {
  const { signal } = requireSession(handle).controller;
  const result = await requestInSession<T>(method, path, body, undefined, undefined, signal, () => {
    requireSession(handle);
    beforeWrite?.();
  });
  requireSession(handle);
  return result.body;
}

function checkEnrollment() {
  const user: SecurityUser | undefined = getCurrentUser();
  if (!user?.verified || !user.email) throw new Error("Verify your email address before enabling an authenticator app.");
  if (hidePersonalInformation(useStreamerMode.getState()) ||
      user.mfa_enabled && (user.authenticator_types?.includes(2) ?? useUserStore.getState().readyTOTP) !== false) {
    throw new DOMException("Authenticator setup unavailable", "AbortError");
  }
  return user.email;
}

function requestCodes(handle: object, state: PrivateSecurityState, challenge: BackupChallenge, body: unknown) {
  return request<unknown>(handle, "POST", "/users/@me/mfa/codes-verification", body, () => {
    if (currentChallenge(state) !== challenge) throw new Error("Request a new verification email.");
  });
}

async function refresh(handle: object, response?: unknown): Promise<SecurityUser> {
  const state = requireSession(handle);
  const candidate = record(response) && record(response.user) ? response.user : response;
  const supplied = record(candidate) && candidate.id === state.account && typeof candidate.username === "string" && typeof candidate.mfa_enabled === "boolean";
  const filter = supplied ? null : beginAccountUpdate();
  const raw = filter ? filter(await request<unknown>(handle, "GET", "/users/@me")) : candidate;
  requireSession(handle);
  if (!record(raw) || raw.id !== state.account || typeof raw.username !== "string") {
    throw new Error("Discord did not return the current account's security state.");
  }
  const access: Partial<CurrentUser> = { id: state.account };
  if (!supplied) {
    if (typeof raw.verified === "boolean") access.verified = raw.verified;
    if (typeof raw.email === "string" || raw.email === null) access.email = raw.email;
    if (typeof raw.phone === "string" || raw.phone === null) access.phone = raw.phone;
    if (raw.restricted_schedule !== undefined) access.restricted_schedule = raw.restricted_schedule as CurrentUser["restricted_schedule"];
    if (Array.isArray(raw.linked_users)) access.linked_users = raw.linked_users;
    if (typeof raw.age_verification_status === "number" || raw.age_verification_status === null) access.age_verification_status = raw.age_verification_status;
    if (typeof raw.nsfw_allowed === "boolean" || raw.nsfw_allowed === null) access.nsfw_allowed = raw.nsfw_allowed;
  }
  if (typeof raw.mfa_enabled !== "boolean") {
    emit("USER_UPDATE", access);
    throw new Error("Discord did not return the current account's security state.");
  }
  const user: SecurityUser = { id: raw.id, username: raw.username, discriminator: typeof raw.discriminator === "string" ? raw.discriminator : "0",
    avatar: typeof raw.avatar === "string" ? raw.avatar : null, global_name: typeof raw.global_name === "string" ? raw.global_name : null,
    mfa_enabled: raw.mfa_enabled };
  if (typeof raw.flags === "number") user.flags = raw.flags;
  if (typeof raw.public_flags === "number") user.public_flags = raw.public_flags;
  if (Array.isArray(raw.authenticator_types) && raw.authenticator_types.every((type) => typeof type === "number")) user.authenticator_types = raw.authenticator_types;
  emit("USER_UPDATE", Object.assign(user, access));
  return user;
}

async function keys(handle: object): Promise<SecurityKey[]> {
  const before = useKeySummary.getState();
  const body = await request<unknown>(handle, "GET", keyPath);
  requireSession(handle).controller.signal.throwIfAborted();
  if (!Array.isArray(body)) throw new Error("Discord did not return your security keys.");
  const list = body.map(securityKey);
  if (new Set(list.map((key) => key.id)).size !== list.length) throw new Error("Discord returned duplicate security keys.");
  if (list.length > 0 || before === useKeySummary.getState()) useKeySummary.setState({ empty: list.length === 0 });
  return list;
}

async function finishMFA(handle: object, enrollment?: { code: string; secret: string }): Promise<BackupCode[]> {
  const path = enrollment ? "/users/@me/mfa/totp/enable" : "/users/@me/mfa/totp/disable";
  const response = await request<unknown>(handle, "POST", path, enrollment, enrollment ? checkEnrollment : undefined);
  await refresh(handle, response);
  const state = requireSession(handle);
  if (record(response) && response.backup_codes !== undefined) state.codes = backupCodes(response);
  return state.codes;
}

function creationOptionsJSON(value: unknown): value is PublicKeyCredentialCreationOptionsJSON {
  return record(value) && record(value.rp) && value.rp.id === "discord.com" && typeof value.rp.name === "string" &&
    record(value.user) && typeof value.user.id === "string" && typeof value.user.name === "string" && typeof value.user.displayName === "string" &&
    typeof value.challenge === "string" && Array.isArray(value.pubKeyCredParams) &&
    value.pubKeyCredParams.every((parameter: unknown) => record(parameter) && parameter.type === "public-key" && typeof parameter.alg === "number");
}

function creationOptions(challenge: string): PublicKeyCredentialCreationOptions {
  const parsed: unknown = JSON.parse(challenge);
  if (!record(parsed) || !creationOptionsJSON(parsed.publicKey)) {
    throw new Error("Discord returned invalid WebAuthn creation options or an unexpected relying party.");
  }
  return PublicKeyCredential.parseCreationOptionsFromJSON(parsed.publicKey);
}

class SecuritySession implements AccountSecuritySession {
  constructor(scope?: "recovery") {
    const gateway = useLurkingStore.getState();
    const state: PrivateSecurityState = {
      account: getCurrentUserId() ?? "", auth: useUserStore.getState().authSession,
      gateway: { generation: gateway.generation, sessionId: gateway.sessionId }, epoch: generation,
      closed: false, busy: false, secret: "", recovery: scope === "recovery", codes: [], controller: new AbortController(),
    };
    privateSessions.set(this, state);
    active.add(state);
  }
  get closed() { return privateSessions.get(this)?.closed ?? true; }
  get backupChallengeExpiresAt() { return privateSessions.get(this)?.challenge?.expiresAt ?? 0; }
  close() {
    const state = privateSessions.get(this);
    if (state) clear(state);
    privateSessions.delete(this);
  }
  refresh() { return operation(this, () => refresh(this)); }
  keys() { return operation(this, () => keys(this), "credentials"); }
  beginAuthenticator(): AuthenticatorEnrollment {
    const state = requireSession(this);
    const email = checkEnrollment();
    state.secret = base32(crypto.getRandomValues(new Uint8Array(20)));
    return { secret: state.secret.toLowerCase().replaceAll(/(.{4})(?=.)/g, "$1 "),
      uri: `otpauth://totp/Discord:${encodeURIComponent(email)}?secret=${state.secret}&issuer=Discord` };
  }
  enableAuthenticator(code: string) {
    return operation(this, async (state) => {
      if (!state.secret) throw new Error("Start authenticator setup again.");
      const normalized = code.replaceAll(/\s/g, "");
      if (!/^\d{6}$/.test(normalized)) throw new Error("Enter the 6-digit verification code generated.");
      const codes = await finishMFA(this, { code: normalized, secret: state.secret });
      state.secret = "";
      return codes;
    });
  }
  disableAuthenticator(confirmedLast: boolean) {
    return operation<"removed" | "confirm-last">(this, async (state) => {
      const policy = removalRestriction();
      if (policy) throw new Error(policy === "staff" ? "This cannot be disabled for staff." : "You cannot disable this as you are an admin of a server with published subscription tiers.");
      if (!getCurrentUser()?.verified) throw new Error("Verify your email address before changing authenticator settings.");
      const stop = watchRemovalPolicy(() => {
        if (removalRestriction() || !getCurrentUser()?.verified) state.controller.abort();
      });
      try {
        if (!confirmedLast && (await keys(this)).length === 0) return "confirm-last";
        await finishMFA(this);
        state.codes = [];
        return "removed";
      } finally { stop(); }
    }, "credentials");
  }
  enableSMS(phone: string) {
    return this.#changeSMS(phone, "enable");
  }
  disableSMS(password: string, phone: CurrentUser["phone"]) {
    return this.#changeSMS(phone, "disable", { password });
  }
  #changeSMS(phone: CurrentUser["phone"], action: "enable" | "disable", body?: { password: string }) {
    return operation(this, async (state) => {
      const enable = action === "enable";
      if (enable && !phone) throw new Error("Verify a phone number before enabling SMS authentication.");
      if (!canChangeSMS(phone, enable)) throw new Error("SMS authentication is unavailable for this account or phone number.");
      const stop = useUserStore.subscribe(() => {
        if (!canChangeSMS(phone, enable)) state.controller.abort();
      });
      let receipt: unknown;
      try {
        receipt = await request(this, "POST", `/users/@me/mfa/sms/${action}`, body);
      } finally { stop(); }
      await refresh(this, receipt);
    }, "credentials");
  }
  requestBackupCodes(password: string) {
    return operation(this, async (state) => {
      const user = getCurrentUser();
      if (!user?.mfa_enabled || !user.verified || !user.email || hidePersonalInformation(useStreamerMode.getState())) {
        throw new DOMException("Backup codes unavailable", "AbortError");
      }
      state.recovery = true;
      const body = await request<unknown>(this, "POST", "/auth/verify/view-backup-codes-challenge", { password });
      clearChallenge(state);
      state.codes = [];
      if (!record(body) || typeof body.nonce !== "string" || !body.nonce || typeof body.regenerate_nonce !== "string" ||
          !body.regenerate_nonce || body.nonce === body.regenerate_nonce) {
        throw new Error("Discord did not return a backup-code verification challenge.");
      }
      const lifetime = 30 * 60_000;
      state.challenge = {
        expiresAt: Date.now() + lifetime, timer: setTimeout(() => clearChallenge(state), lifetime),
        regenerateNonce: body.regenerate_nonce, proof: { viewNonce: body.nonce, password },
      };
    }, "recovery");
  }
  async resendBackupCodeEmail() {
    const challenge = currentChallenge(requireSession(this));
    if (!challenge || !("password" in challenge.proof)) throw new Error("Request a new verification email.");
    await this.requestBackupCodes(challenge.proof.password);
  }
  verifyBackupCodes(key: string) {
    return operation(this, async (state) => {
      const challenge = currentChallenge(state);
      if (!challenge || !("viewNonce" in challenge.proof)) throw new Error("Request a new verification email.");
      const body = await requestCodes(this, state, challenge, { key, nonce: challenge.proof.viewNonce, regenerate: false });
      challenge.proof = { key };
      try {
        state.codes = backupCodes(body);
      } catch (error) {
        clearChallenge(state);
        throw error;
      }
      return state.codes;
    }, "recovery");
  }
  regenerateBackupCodes() {
    return operation(this, async (state) => {
      const challenge = currentChallenge(state);
      if (!challenge || !("key" in challenge.proof)) throw new Error("Verify your email before generating new backup codes.");
      const body = await requestCodes(this, state, challenge, {
        key: challenge.proof.key, nonce: challenge.regenerateNonce, regenerate: true,
      });
      clearChallenge(state);
      state.codes = [];
      state.codes = backupCodes(body);
      return state.codes;
    }, "recovery");
  }
  copyBackupCode(item: BackupCode) {
    return operation(this, async () => {
      if (!recoveryCodes(this).includes(item)) throw new DOMException("Backup codes changed", "AbortError");
      await navigator.clipboard.writeText(formatBackupCode(item.code));
      requireSession(this);
    });
  }
  saveBackupCodes(usedLabel: string, caption?: string) {
    return operation(this, async (state) => {
      const codes = backupCodeText(recoveryCodes(this), usedLabel);
      const text = caption ? `${caption}\r\n\r\n${codes}` : codes;
      const saved = await DiscordService.saveBackupCodes(state.account, text, state.controller.signal);
      requireSession(this);
      return saved;
    });
  }
  renameKey(id: string, name: string) {
    return operation(this, async () => {
      if (!name.trim() || name.length > 32) throw new Error("Enter a security key name between 1 and 32 characters.");
      const key = securityKey(await request<unknown>(this, "PATCH", `${keyPath}/${encodeURIComponent(id)}`, { name }));
      if (key.id !== id) throw new Error("Discord returned a different security key.");
      return key;
    }, "credentials");
  }
  removeKey(id: string, confirmedLast = false) {
    return operation(this, async (state) => {
      const user = await refresh(this);
      const current = await keys(this);
      const target = current.find((key) => key.id === id);
      if (!target) return { keys: current };
      const me = getCurrentUser();
      if (!confirmedLast && current.length === 1) {
        if (!me?.mfa_enabled || me.authenticator_types !== user.authenticator_types || !user.authenticator_types?.includes(2)) {
          return { keys: current, confirm: target };
        }
        state.busy = "last-key";
      }
      const before = useKeySummary.getState();
      await request(this, "DELETE", `${keyPath}/${encodeURIComponent(id)}`);
      state.busy = "credentials";
      await refresh(this);
      const remaining = current.filter((key) => key.id !== id);
      if (before === useKeySummary.getState()) useKeySummary.setState({ empty: remaining.length === 0 });
      return { keys: remaining };
    }, "credentials");
  }
  createKey() {
    return operation(this, async (state) => {
      state.created = undefined;
      const capability = readSecurityKeyCapability();
      if (!capability.authorized) throw new Error(`Security-key creation is unavailable: ${capability.blocker}. Wailscord has no verified native associated-domain authority for discord.com. Existing security keys can still be managed.`);
      const start = await request<unknown>(this, "POST", keyPath, {});
      if (!record(start) || typeof start.ticket !== "string" || typeof start.challenge !== "string") throw new Error("Discord did not return a security-key registration challenge.");
      const created = await navigator.credentials.create({ publicKey: creationOptions(start.challenge), signal: state.controller.signal });
      requireSession(this);
      if (!(created instanceof PublicKeyCredential)) throw new Error("Security-key registration did not return a credential.");
      state.created = { ticket: start.ticket, credential: JSON.stringify(created.toJSON()) };
    });
  }
  registerKey(name: string) {
    return operation(this, async (state) => {
      const { created } = state;
      if (!created) throw new Error("Create a security key before naming it.");
      if (!name.trim()) throw new Error("Enter a name for your security key.");
      state.created = undefined;
      const body = await request<unknown>(this, "POST", keyPath, { name, ...created });
      const key = securityKey(body);
      useKeySummary.setState({ empty: false });
      await refresh(this, body);
      if (record(body) && body.backup_codes !== undefined) state.codes = backupCodes(body);
      return { key, codes: state.codes };
    });
  }
}

export function createAccountSecuritySession(scope?: "recovery"): AccountSecuritySession {
  return new SecuritySession(scope);
}
