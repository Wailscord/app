import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ACCOUNT_SECURITY_FIXTURE, accountSecurityRoutes, configureAccountSecurityFixture } from "@/platform/mock/rest/accountSecurity";
import { fail, type Req } from "@/platform/mock/rest/core";
import { ME } from "@/platform/mock/fixtures/users";
import { createState, type MockState } from "@/platform/mock/state";
import type { APIResponse } from "@/platform/types";
import { emit } from "./dispatcher";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { useLurkingStore } from "./lurking";
import { getCurrentUser, useUserStore } from "./user";
import { backupCodeText, checkPasskeyBackup, createAccountSecuritySession, readSecurityKeyCapability, type AccountSecuritySession } from "./accountSecurity";

const native = vi.hoisted(() => ({ request: vi.fn(), saveBackupCodes: vi.fn() }));
const presentMFA = vi.hoisted(() => vi.fn());
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: presentMFA }));
vi.mock("@/platform/native", () => ({ DiscordService: native, isMock: false, proxied: (url: string) => url }));

let state: MockState;
let session: AccountSecuritySession;
function request(method: string, path: string, query: Record<string, string[]> | null, body: unknown): APIResponse {
  for (const route of accountSecurityRoutes) {
    const match = route.pattern.exec(path);
    if (method !== route.method || !match) continue;
    const req: Req = { method, path, query: query ?? {}, body: (body ?? {}) as Record<string, unknown>, params: match.slice(1) };
    if (route.matches && !route.matches(req, state)) continue;
    return route.handler(req, state);
  }
  return fail(404, 0, "Unknown offline route.");
}
function deferred() {
  let resolve!: (response: APIResponse) => void;
  const promise = new Promise<APIResponse>((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  emit("LOGOUT", null);
  state = createState();
  configureAccountSecurityFixture(state, "disabled");
  useUserStore.setState({ currentUserId: ME.id, users: new Map([[ME.id, { ...ME, verified: true, mfa_enabled: false }]]), authSession: null });
  useLurkingStore.setState({ generation: useLurkingStore.getState().generation + 1, sessionId: "security-test", connected: true });
  native.request.mockReset().mockImplementation(request);
  native.saveBackupCodes.mockReset();
  presentMFA.mockReset();
  session = createAccountSecuritySession();
});
afterEach(() => { session.close(); emit("LOGOUT", null); vi.unstubAllGlobals(); });

test("the passkey reminder needs an empty list and observes new keys without exposing their details", async () => {
  const { signal } = new AbortController();
  expect(await checkPasskeyBackup(ME.id, signal)).toBe(false);
  expect(native.request).not.toHaveBeenCalled();
  configureAccountSecurityFixture(state, "totp-only");
  await session.refresh();
  native.request.mockClear();
  expect(await checkPasskeyBackup("another-account", signal)).toBe(false);
  expect(await checkPasskeyBackup(ME.id, signal)).toBe(true);
  expect(await checkPasskeyBackup(ME.id, signal)).toBe(true);
  expect(native.request).toHaveBeenCalledOnce();
  configureAccountSecurityFixture(state, "enabled");
  emit("AUTHENTICATOR_CREATE", { name: "other device" });
  expect(await checkPasskeyBackup(ME.id, signal)).toBe(false);
  expect(JSON.stringify([...useUserStore.getState().users.values()])).not.toMatch(/other device|Offline security key|offline-security-key-1/);
  await session.removeKey(ACCOUNT_SECURITY_FIXTURE.keyId);
  expect(await checkPasskeyBackup(ME.id, signal)).toBe(true);
});

test("a reminder never requests a second factor, accepts a missing list, or replaces an explicit security review", async () => {
  configureAccountSecurityFixture(state, "enabled");
  await session.refresh();
  const { signal } = new AbortController();
  native.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket: "review", methods: [{ type: "totp" }] } } });
  await expect(checkPasskeyBackup(ME.id, signal)).rejects.toMatchObject({ status: 401 });
  expect(presentMFA).not.toHaveBeenCalled();
  native.request.mockResolvedValueOnce({ status: 200, body: null });
  expect(await checkPasskeyBackup(ME.id, signal)).toBe(false);
  const pending = deferred();
  native.request.mockReturnValueOnce(pending.promise);
  const earlier = checkPasskeyBackup(ME.id, signal);
  expect((await session.keys())[0].id).toBe(ACCOUNT_SECURITY_FIXTURE.keyId);
  pending.resolve({ status: 200, body: [] });
  expect(await earlier).toBe(false);
  expect(await checkPasskeyBackup(ME.id, signal)).toBe(false);
});

test.each(["cancel", "session", "factor", "privacy", "verification", "disconnect"])("%s discards even a late successful passkey reminder", async (reason) => {
  configureAccountSecurityFixture(state, "totp-only");
  await session.refresh();
  const pending = deferred();
  native.request.mockReturnValueOnce(pending.promise);
  const controller = new AbortController();
  const read = checkPasskeyBackup(ME.id, controller.signal);
  const previous = useStreamerMode.getState();
  try {
    if (reason === "cancel") controller.abort();
    if (reason === "session") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
    if (reason === "factor") emit("AUTHENTICATOR_UPDATE", {});
    if (reason === "privacy") useStreamerMode.setState({ enabled: true, hidePersonalInformation: true });
    if (reason === "verification") emit("USER_UPDATE", { id: ME.id, verified: false });
    if (reason === "disconnect") emit("CONNECTION_CLOSED", null);
    pending.resolve({ status: 200, body: [] });
    expect(await read).toBe(false);
    configureAccountSecurityFixture(state, "enabled");
    expect(await checkPasskeyBackup(ME.id, new AbortController().signal)).toBe(false);
  } finally { useStreamerMode.setState(previous, true); }
});

test("authenticator enrollment validates codes, uses its private secret, and publishes only canonical MFA state", async () => {
  await session.refresh();
  const enrollment = session.beginAuthenticator();
  expect(enrollment.uri).toMatch(/^otpauth:\/\/totp\/Discord:/);
  expect(enrollment.secret.replaceAll(" ", "")).toMatch(/^[a-z2-7]{32}$/);
  await expect(session.enableAuthenticator("12345")).rejects.toThrow("6-digit");
  await expect(session.enableAuthenticator("999999")).rejects.toThrow("Invalid two-factor code");
  expect(getCurrentUser()?.mfa_enabled).toBe(false);
  const codes = await session.enableAuthenticator("123 456");
  expect(getCurrentUser()).toMatchObject({ mfa_enabled: true, authenticator_types: [2] });
  expect(codes[0]).toEqual({ code: "00020001", consumed: false });
  const publicUsers = JSON.stringify([...useUserStore.getState().users.values()]);
  expect(publicUsers).not.toContain(enrollment.secret.replaceAll(" ", "").toUpperCase());
  expect(publicUsers).not.toContain("mock-security-rotation");
  expect(publicUsers).not.toContain("00020001");
  expect(JSON.stringify(state)).not.toContain("mock-view");
});

test("disabling TOTP does not disable a remaining passkey and SMS state comes from the current user", async () => {
  configureAccountSecurityFixture(state, "enabled");
  await session.refresh();
  const phone = getCurrentUser()?.phone;
  if (!phone) throw new Error("Expected a verified fixture phone");
  await session.enableSMS(phone);
  expect((getCurrentUser()?.flags ?? 0) & 16).toBe(16);
  await expect(session.disableSMS("wrong", phone)).rejects.toThrow("Invalid password");
  expect((getCurrentUser()?.flags ?? 0) & 16).toBe(16);
  await session.disableSMS(ACCOUNT_SECURITY_FIXTURE.password, phone);
  expect((getCurrentUser()?.flags ?? 0) & 16).toBe(0);
  expect(await session.disableAuthenticator(false)).toBe("removed");
  expect(getCurrentUser()).toMatchObject({ mfa_enabled: true, authenticator_types: [1] });
});

test("backup codes require the emailed key, resend supersedes the first challenge, and regeneration replaces exported codes", async () => {
  configureAccountSecurityFixture(state, "enabled");
  await session.refresh();
  await expect(session.regenerateBackupCodes()).rejects.toThrow("Verify your email");
  await expect(session.requestBackupCodes("wrong")).rejects.toThrow("Invalid password");
  await session.requestBackupCodes(ACCOUNT_SECURITY_FIXTURE.password);
  await session.resendBackupCodeEmail();
  await expect(session.verifyBackupCodes("BADKEY00")).rejects.toThrow("Invalid or expired");
  const before = await session.verifyBackupCodes(ACCOUNT_SECURITY_FIXTURE.emailKey);
  expect(backupCodeText(before, "used").split("\r\n")[0]).toBe("* 0001-0001 (used)");
  const next = await session.regenerateBackupCodes();
  expect(next[0]).toEqual({ code: "00040001", consumed: false });
  expect(backupCodeText(next, "used")).not.toContain("0001-0001");
  native.request.mockClear();
  await expect(session.resendBackupCodeEmail()).rejects.toThrow("Request a new");
  await expect(session.regenerateBackupCodes()).rejects.toThrow("Verify your email");
  expect(native.request).not.toHaveBeenCalled();
  native.saveBackupCodes.mockResolvedValueOnce(true);
  await expect(session.saveBackupCodes("used")).resolves.toBe(true);
  expect(native.saveBackupCodes.mock.calls[0][1]).toBe(backupCodeText(next, "used"));
  expect(JSON.stringify([...useUserStore.getState().users.values()])).not.toContain(ACCOUNT_SECURITY_FIXTURE.emailKey);
});

async function openCodes() {
  configureAccountSecurityFixture(state, "enabled");
  await session.refresh();
  await session.requestBackupCodes(ACCOUNT_SECURITY_FIXTURE.password);
  return session.verifyBackupCodes(ACCOUNT_SECURITY_FIXTURE.emailKey);
}

test("resend starts a new lifetime, but viewing does not extend the regeneration deadline", async () => {
  vi.useFakeTimers();
  try {
    configureAccountSecurityFixture(state, "enabled");
    await session.refresh();
    await session.requestBackupCodes(ACCOUNT_SECURITY_FIXTURE.password);
    vi.advanceTimersByTime(29 * 60_000);
    await session.resendBackupCodeEmail();
    vi.advanceTimersByTime(30 * 60_000 - 1);
    const viewed = await session.verifyBackupCodes(ACCOUNT_SECURITY_FIXTURE.emailKey);
    vi.advanceTimersByTime(1);
    native.request.mockClear();
    await expect(session.regenerateBackupCodes()).rejects.toThrow("Verify your email");
    await expect(session.resendBackupCodeEmail()).rejects.toThrow("Request a new");
    expect(native.request).not.toHaveBeenCalled();
    native.saveBackupCodes.mockResolvedValueOnce(true);
    await session.saveBackupCodes("used");
    expect(native.saveBackupCodes.mock.calls[0][1]).toBe(backupCodeText(viewed, "used"));
    await session.requestBackupCodes(ACCOUNT_SECURITY_FIXTURE.password);
    await session.verifyBackupCodes(ACCOUNT_SECURITY_FIXTURE.emailKey);
    expect(await session.regenerateBackupCodes()).not.toEqual(viewed);
  } finally { vi.useRealTimers(); }
});

test("waking after expiry cannot resend a stored password, view codes or replay an MFA challenge", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    configureAccountSecurityFixture(state, "enabled");
    await session.refresh();
    await session.requestBackupCodes(ACCOUNT_SECURITY_FIXTURE.password);
    native.request.mockClear();
    vi.setSystemTime(Date.now() + 30 * 60_000);
    await expect(session.resendBackupCodeEmail()).rejects.toThrow("Request a new");
    await expect(session.verifyBackupCodes(ACCOUNT_SECURITY_FIXTURE.emailKey)).rejects.toThrow("Request a new");
    expect(native.request).not.toHaveBeenCalled();
    await session.requestBackupCodes(ACCOUNT_SECURITY_FIXTURE.password);
    const ticket = "timed";
    native.request.mockClear().mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket, methods: [{ type: "totp" }] } } });
    presentMFA.mockImplementationOnce(async (_, verify) => {
      vi.setSystemTime(Date.now() + 30 * 60_000);
      return verify({ ticket, mfa_type: "totp", data: "123456" });
    });
    await expect(session.verifyBackupCodes(ACCOUNT_SECURITY_FIXTURE.emailKey)).rejects.toThrow("Request a new");
    expect(presentMFA).toHaveBeenCalledOnce();
    expect(native.request).toHaveBeenCalledOnce();
  } finally { vi.useRealTimers(); }
});

test.each(["view", "regenerate"])("a malformed success consumes the %s challenge without retaining a stale export", async (step) => {
  configureAccountSecurityFixture(state, "enabled");
  await session.refresh();
  await session.requestBackupCodes(ACCOUNT_SECURITY_FIXTURE.password);
  const view = () => session.verifyBackupCodes(ACCOUNT_SECURITY_FIXTURE.emailKey);
  if (step === "regenerate") await view();
  native.request.mockClear().mockResolvedValueOnce({ status: 200, body: { backup_codes: ["bad"] } });
  await expect(step === "regenerate" ? session.regenerateBackupCodes() : view()).rejects.toThrow("valid backup codes");
  await expect(view()).rejects.toThrow("Request a new");
  await expect(session.regenerateBackupCodes()).rejects.toThrow("Verify your email");
  await expect(session.saveBackupCodes("used")).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request).toHaveBeenCalledOnce();
  expect(native.saveBackupCodes).not.toHaveBeenCalled();
});

test("only the chosen formatted code is copied, never an old set or a replaced challenge", async () => {
  const writeText = vi.fn();
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const first = await openCodes();
  await session.copyBackupCode(first[1]);
  expect(writeText.mock.calls).toEqual([["0001-0002"]]);
  await expect(session.verifyBackupCodes(ACCOUNT_SECURITY_FIXTURE.emailKey)).rejects.toThrow("Request a new");
  const next = await session.regenerateBackupCodes();
  await expect(session.copyBackupCode(first[1])).rejects.toMatchObject({ name: "AbortError" });
  await session.copyBackupCode(next[0]);
  expect(writeText.mock.calls).toEqual([["0001-0002"], ["0003-0001"]]);
  await session.requestBackupCodes(ACCOUNT_SECURITY_FIXTURE.password);
  await expect(session.copyBackupCode(next[0])).rejects.toMatchObject({ name: "AbortError" });
  await expect(session.saveBackupCodes("used")).rejects.toMatchObject({ name: "AbortError" });
  expect(native.saveBackupCodes).not.toHaveBeenCalled();
  expect(writeText).toHaveBeenCalledTimes(2);
});

test("cancelled downloads do not acknowledge recovery; regeneration cannot race an open save dialog", async () => {
  const codes = await openCodes();
  native.saveBackupCodes.mockResolvedValueOnce(false);
  await expect(session.saveBackupCodes("used", "Test account")).resolves.toBe(false);
  expect(native.saveBackupCodes.mock.calls[0].slice(0, 2)).toEqual([ME.id, `Test account\r\n\r\n${backupCodeText(codes, "used")}`]);
  let finish!: (value: boolean) => void;
  native.saveBackupCodes.mockReturnValueOnce(new Promise<boolean>((resolve) => { finish = resolve; }));
  const saving = session.saveBackupCodes("used");
  const [, text, signal] = native.saveBackupCodes.mock.calls[1];
  expect(text).toBe(backupCodeText(codes, "used"));
  await expect(session.regenerateBackupCodes()).rejects.toThrow("already in progress");
  session.close();
  expect(signal.aborted).toBe(true);
  finish(true);
  await expect(saving).rejects.toMatchObject({ name: "AbortError" });
});

test("an auth session replacement with the same hash invalidates pending clipboard success and exports", async () => {
  session.close();
  useUserStore.setState({ authSession: { hash: "same" } });
  session = createAccountSecuritySession();
  const codes = await openCodes();
  let resolve!: () => void;
  const writeText = vi.fn(() => new Promise<void>((done) => { resolve = done; }));
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const copy = session.copyBackupCode(codes[0]);
  useUserStore.setState({ authSession: { hash: "same" } });
  resolve();
  await expect(copy).rejects.toMatchObject({ name: "AbortError" });
  await expect(session.saveBackupCodes("used")).rejects.toMatchObject({ name: "AbortError" });
  expect(native.saveBackupCodes).not.toHaveBeenCalled();
});

test("changing the recovery email and changing it back retires a delayed challenge, not the settings reader", async () => {
  configureAccountSecurityFixture(state, "enabled");
  const reader = createAccountSecuritySession();
  const { email } = await reader.refresh();
  const pending = deferred();
  native.request.mockReturnValueOnce(pending.promise);
  const challenged = session.requestBackupCodes(ACCOUNT_SECURITY_FIXTURE.password);
  emit("USER_UPDATE", { id: ME.id, email: "replacement@example.invalid" });
  emit("USER_UPDATE", { id: ME.id, email });
  pending.resolve({ status: 200, body: { nonce: "old-view", regenerate_nonce: "old-regenerate" } });
  await expect(challenged).rejects.toMatchObject({ name: "AbortError" });
  await expect(session.verifyBackupCodes(ACCOUNT_SECURITY_FIXTURE.emailKey)).rejects.toMatchObject({ name: "AbortError" });
  await expect(reader.refresh()).resolves.toMatchObject({ email, mfa_enabled: true });
  reader.close();
});

test.each([{ mfa_enabled: false }, { verified: false }, { email: "replacement@example.invalid" }])("%o retires a recovery export and prevents reuse of its proof", async (change) => {
  const codes = await openCodes();
  const email = getCurrentUser()?.email;
  emit("USER_UPDATE", { id: "other", ...change });
  emit("USER_UPDATE", { id: ME.id, email, mfa_enabled: true });
  let finish!: (value: boolean) => void;
  native.saveBackupCodes.mockReturnValueOnce(new Promise<boolean>((resolve) => { finish = resolve; }));
  const saving = session.saveBackupCodes("used");
  const signal = native.saveBackupCodes.mock.calls[0][2];
  emit("USER_UPDATE", { id: ME.id, ...change });
  emit("USER_UPDATE", { id: ME.id, email, verified: true, mfa_enabled: true });
  expect(signal.aborted).toBe(true);
  finish(true);
  await expect(saving).rejects.toMatchObject({ name: "AbortError" });
  await expect(session.copyBackupCode(codes[0])).rejects.toMatchObject({ name: "AbortError" });
  await expect(session.regenerateBackupCodes()).rejects.toMatchObject({ name: "AbortError" });
});

test("a privacy transition retires backup authority even when personal information is visible again", async () => {
  const codes = await openCodes();
  const writeText = vi.fn();
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const previous = useStreamerMode.getState();
  try {
    useStreamerMode.setState({ enabled: true, hidePersonalInformation: true });
    useStreamerMode.setState({ enabled: false });
    await expect(session.copyBackupCode(codes[0])).rejects.toMatchObject({ name: "AbortError" });
    await expect(session.saveBackupCodes("used")).rejects.toMatchObject({ name: "AbortError" });
    expect(writeText).not.toHaveBeenCalled();
    expect(native.saveBackupCodes).not.toHaveBeenCalled();
  } finally { useStreamerMode.setState(previous, true); }
});

test("removing the last security key refreshes MFA state and failed renames never change the canonical key", async () => {
  configureAccountSecurityFixture(state, "last-key");
  await session.refresh();
  const [key] = await session.keys();
  await expect(session.renameKey(key.id, " ")).rejects.toThrow("between 1 and 32");
  await expect(session.renameKey(key.id, "x".repeat(33))).rejects.toThrow("between 1 and 32");
  expect((await session.keys())[0].name).toBe("Offline security key");
  await session.renameKey(key.id, "My key");
  expect((await session.keys())[0].name).toBe("My key");
  const decision = await session.removeKey(key.id);
  expect(decision.confirm?.name).toBe("My key");
  expect(native.request.mock.calls.some(([method]) => method === "DELETE")).toBe(false);
  expect((await session.removeKey(key.id, true)).keys).toEqual([]);
  expect(getCurrentUser()?.mfa_enabled).toBe(false);
});

test("cached self references cannot restore old security settings or undo an account update", () => {
  const user = { ...ME, username: "current", mfa_enabled: false, nsfw_allowed: false };
  const stale = { ...ME, username: "before", mfa_enabled: true, nsfw_allowed: true };
  const other = { id: "2", username: "someone" };
  emit("READY", { user, guilds: [], cached_messages: { "3": [{ id: "4", channel_id: "3", author: stale, mentions: [other] }] } });
  expect(getCurrentUser()).toMatchObject({ username: "current", mfa_enabled: false, nsfw_allowed: false });
  expect(useUserStore.getState().users.get(other.id)?.username).toBe("someone");
  emit("USER_UPDATE", { id: user.id, username: "updated", flags: 16 });
  emit("USER_UPDATE_PROFILE", { user: stale });
  emit("GUILD_MEMBERS_CHUNK", { guild_id: "5", members: [{ user: stale, roles: [] }] });
  emit("LOAD_MESSAGES_SUCCESS", { channelId: "3", messages: [{ id: "6", channel_id: "3", author: other, mentions: [stale] }] });
  expect(getCurrentUser()).toMatchObject({ username: "updated", flags: 16, mfa_enabled: false, nsfw_allowed: false });
  emit("PRESENCE_UPDATE", { user: { ...stale, avatar: "new-avatar" }, status: "online" });
  expect(getCurrentUser()).toMatchObject({ avatar: "new-avatar", flags: 16, mfa_enabled: false, nsfw_allowed: false });
  emit("USER_UPDATE", { id: user.id, mfa_enabled: true });
  expect(getCurrentUser()?.mfa_enabled).toBe(true);
});

test("READY provides the initial TOTP status without publishing authentication payloads on a user", () => {
  const user = { ...ME, mfa_enabled: true };
  emit("READY", { user, guilds: [], auth: { authenticator_types: [1, 2], secret: "not-a-user-field" } });
  expect(useUserStore.getState().readyTOTP).toBe(true);
  expect(JSON.stringify(getCurrentUser())).not.toContain("not-a-user-field");
  emit("READY", { user, guilds: [], auth: { authenticator_types: [1] } });
  expect(useUserStore.getState().readyTOTP).toBe(false);
  emit("READY", { user, guilds: [] });
  expect(useUserStore.getState().readyTOTP).toBeUndefined();
});

test("removing a key with another factor requires fresh evidence, not the previous settings snapshot", async () => {
  configureAccountSecurityFixture(state, "enabled");
  await session.refresh();
  const [key] = await session.keys();
  configureAccountSecurityFixture(state, "last-key");
  expect((await session.removeKey(key.id)).confirm).toEqual(key);
  expect(native.request.mock.calls.some(([method]) => method === "DELETE")).toBe(false);
  configureAccountSecurityFixture(state, "enabled");
  expect(await session.removeKey(key.id)).toEqual({ keys: [] });
  expect(getCurrentUser()).toMatchObject({ mfa_enabled: true, authenticator_types: [2] });
  expect(await session.disableAuthenticator(false)).toBe("confirm-last");
  expect(getCurrentUser()?.mfa_enabled).toBe(true);
  expect(await session.disableAuthenticator(true)).toBe("removed");
  expect(getCurrentUser()?.mfa_enabled).toBe(false);
});

test("a newer factor decision suppresses a stale security read, not fresh household restrictions", async () => {
  const pending = deferred();
  native.request.mockReturnValueOnce(pending.promise);
  const reading = session.refresh();
  emit("USER_UPDATE", { id: ME.id, mfa_enabled: false, authenticator_types: [] });
  pending.resolve({ status: 200, body: { id: ME.id, username: "old", mfa_enabled: true, authenticator_types: [2],
    restricted_schedule: { rules: [] }, age_verification_status: 2, nsfw_allowed: false, backup_codes: ["private"] } });
  await expect(reading).rejects.toThrow("security state");
  expect(getCurrentUser()).toMatchObject({ mfa_enabled: false, authenticator_types: [], age_verification_status: 2, nsfw_allowed: false,
    restricted_schedule: { rules: [] } });
  expect(getCurrentUser()).not.toHaveProperty("backup_codes");
});

test.each(["AUTHENTICATOR_CREATE", "AUTHENTICATOR_UPDATE", "AUTHENTICATOR_DELETE"])("%s invalidates an older list without trusting its replacement payload", async (event) => {
  configureAccountSecurityFixture(state, "enabled");
  const [key] = await session.keys();
  const pending = deferred();
  native.request.mockReturnValueOnce(pending.promise);
  const read = session.keys();
  configureAccountSecurityFixture(state, "disabled");
  emit(event, { ...key, name: "private event name" });
  pending.resolve({ status: 200, body: [key] });
  await expect(read).rejects.toMatchObject({ name: "AbortError" });
  expect(await session.keys()).toEqual([]);
  expect(JSON.stringify([...useUserStore.getState().users.values()])).not.toContain("private event name");
});

test.each(["AUTHENTICATOR_DELETE", "USER_UPDATE"])("%s during step-up retires delete authority and a fresh review sees the remaining factor", async (event) => {
  configureAccountSecurityFixture(state, "enabled");
  const [key] = await session.keys();
  const ticket = "key-removal";
  native.request.mockImplementationOnce(request).mockImplementationOnce(request)
    .mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket, methods: [{ type: "totp" }] } } });
  presentMFA.mockImplementationOnce(async (_, verify, signal: AbortSignal) => {
    configureAccountSecurityFixture(state, "last-key");
    emit(event, { id: ME.id, mfa_enabled: true, authenticator_types: [1] });
    expect(signal.aborted).toBe(true);
    return verify({ ticket, mfa_type: "totp", data: "123456" });
  });
  await expect(session.removeKey(key.id)).rejects.toMatchObject({ name: "AbortError" });
  expect((await session.removeKey(key.id)).confirm).toEqual(key);
  expect(native.request.mock.calls.filter(([method]) => method === "DELETE")).toHaveLength(1);
});

test("removing the other key during TOTP step-up requires a fresh last-factor review", async () => {
  configureAccountSecurityFixture(state, "enabled");
  await session.refresh();
  const ticket = "remove-totp";
  native.request.mockImplementationOnce(request).mockResolvedValueOnce({ status: 401,
    body: { code: 60003, mfa: { ticket, methods: [{ type: "totp" }] } } });
  presentMFA.mockImplementationOnce(async (_, verify, signal: AbortSignal) => {
    emit("AUTHENTICATOR_DELETE", {});
    expect(signal.aborted).toBe(true);
    return verify({ ticket, mfa_type: "totp", data: "123456" });
  });
  await expect(session.disableAuthenticator(false)).rejects.toMatchObject({ name: "AbortError" });
  native.request.mockResolvedValueOnce({ status: 200, body: [] });
  await expect(session.disableAuthenticator(false)).resolves.toBe("confirm-last");
  expect(native.request.mock.calls.filter(([method]) => method === "POST")).toHaveLength(1);
});

test.each(["email", "verification", "enrolled", "authenticator change"])("%s invalidates an unsent setup even after the profile reverts", async (reason) => {
  const { email } = await session.refresh();
  session.beginAuthenticator();
  native.request.mockClear();
  if (reason === "email") emit("USER_UPDATE", { id: ME.id, email: "new@example.invalid", verified: true });
  if (reason === "verification") emit("USER_UPDATE", { id: ME.id, verified: false });
  if (reason === "enrolled") emit("USER_UPDATE", { id: ME.id, mfa_enabled: true, authenticator_types: [2] });
  if (reason === "authenticator change") emit("AUTHENTICATOR_CREATE", {});
  emit("USER_UPDATE", { id: ME.id, email, verified: true, mfa_enabled: false, authenticator_types: [] });
  await expect(session.enableAuthenticator(ACCOUNT_SECURITY_FIXTURE.totpCode)).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request).not.toHaveBeenCalled();
});

test("a security key alone permits enrollment, a TOTP or hidden account never exposes a new QR", async () => {
  configureAccountSecurityFixture(state, "passkey-only");
  const { email } = await session.refresh();
  session.beginAuthenticator();
  emit("USER_UPDATE", { id: "another", verified: false });
  emit("USER_UPDATE", { id: ME.id, email, verified: true, avatar: "new" });
  await session.enableAuthenticator(ACCOUNT_SECURITY_FIXTURE.totpCode);
  expect(getCurrentUser()?.authenticator_types).toEqual([1, 2]);
  expect(() => session.beginAuthenticator()).toThrow("unavailable");
  const previous = useStreamerMode.getState();
  try {
    useStreamerMode.setState({ enabled: true, hidePersonalInformation: true });
    session = createAccountSecuritySession();
    await expect(session.requestBackupCodes(ACCOUNT_SECURITY_FIXTURE.password)).rejects.toMatchObject({ name: "AbortError" });
    emit("USER_UPDATE", { id: ME.id, mfa_enabled: false, authenticator_types: [] });
    expect(() => session.beginAuthenticator()).toThrow("unavailable");
  } finally { useStreamerMode.setState(previous, true); }
});

test("an address change retires enrollment during a challenge, before retry can send the secret", async () => {
  const { email } = await session.refresh();
  session.beginAuthenticator();
  const ticket = "setup";
  native.request.mockClear().mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket, methods: [{ type: "totp" }] } } });
  presentMFA.mockImplementationOnce(async (_, verify, signal: AbortSignal) => {
    emit("USER_UPDATE", { id: ME.id, email: null });
    emit("USER_UPDATE", { id: ME.id, email, verified: true });
    expect(signal.aborted).toBe(true);
    return verify({ ticket, mfa_type: "totp", data: "123456" });
  });
  await expect(session.enableAuthenticator(ACCOUNT_SECURITY_FIXTURE.totpCode)).rejects.toMatchObject({ name: "AbortError" });
  expect(presentMFA).toHaveBeenCalledOnce();
  expect(native.request).toHaveBeenCalledOnce();
});

test("a delayed profile cannot re-verify a replaced address or a verification that changed back", async () => {
  const pending = deferred();
  native.request.mockReturnValueOnce(pending.promise);
  const reading = session.refresh();
  emit("USER_UPDATE", { id: ME.id, email: "replacement@example.invalid", verified: false });
  emit("USER_UPDATE", { id: ME.id, verified: true });
  emit("USER_UPDATE", { id: ME.id, verified: false });
  pending.resolve({ status: 200, body: { ...ME, verified: true, mfa_enabled: false, username: "accepted" } });
  await reading;
  expect(getCurrentUser()).toMatchObject({ email: "replacement@example.invalid", verified: false, username: "accepted" });
  expect(() => session.beginAuthenticator()).toThrow("Verify your email");
});

test("an enrollment's gateway echo cannot discard one-time recovery codes", async () => {
  await session.refresh();
  session.beginAuthenticator();
  const activation = session.enableAuthenticator(ACCOUNT_SECURITY_FIXTURE.totpCode);
  emit("USER_UPDATE", { id: ME.id, mfa_enabled: true, authenticator_types: [2] });
  emit("AUTHENTICATOR_CREATE", {});
  const codes = await activation;
  expect(codes[0]).toEqual({ code: "00020001", consumed: false });
  expect(getCurrentUser()?.mfa_enabled).toBe(true);
});

test("a TOTP removal while fetching the last security key requires confirmation", async () => {
  configureAccountSecurityFixture(state, "enabled");
  const [key] = await session.keys();
  native.request.mockImplementationOnce(request).mockImplementationOnce((...args: Parameters<typeof request>) => {
    emit("USER_UPDATE", { id: ME.id, mfa_enabled: true, authenticator_types: [1] });
    return request(...args);
  });
  expect((await session.removeKey(key.id)).confirm).toEqual(key);
  expect(native.request.mock.calls.some(([method]) => method === "DELETE")).toBe(false);
});

test("missing, duplicate, malformed and stale factor lists never authorize deletion", async () => {
  configureAccountSecurityFixture(state, "last-key");
  const [key] = await session.keys();
  const account = { status: 200, body: { ...ME, mfa_enabled: true } };
  native.request.mockResolvedValueOnce(account);
  expect((await session.removeKey(key.id)).confirm).toEqual(key);
  native.request.mockResolvedValueOnce(account).mockResolvedValueOnce({ status: 200, body: [key, key] });
  await expect(session.removeKey(key.id)).rejects.toThrow("duplicate");
  native.request.mockResolvedValueOnce(account).mockResolvedValueOnce({ status: 200, body: [key, { ...key, id: "other", type: 2 }] });
  await expect(session.removeKey(key.id)).rejects.toThrow("valid security key");
  expect(await session.removeKey("missing")).toEqual({ keys: [key] });
  const pending = deferred();
  native.request.mockReturnValueOnce(pending.promise);
  const removing = session.removeKey(key.id, true);
  session.close();
  pending.resolve(account);
  await expect(removing).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request.mock.calls.some(([method]) => method === "DELETE")).toBe(false);
});

test("a successful mutation without a user payload refreshes instead of guessing activation", async () => {
  await session.refresh();
  session.beginAuthenticator();
  native.request.mockResolvedValueOnce({ status: 200, body: { token: "private-rotated-token", backup_codes: [] } });
  await session.enableAuthenticator(ACCOUNT_SECURITY_FIXTURE.totpCode);
  expect(getCurrentUser()?.mfa_enabled).toBe(false);
  expect(native.request).toHaveBeenLastCalledWith("GET", "/users/@me", null, undefined);
});

test("malformed or foreign canonical responses cannot publish activation or private payload fields", async () => {
  const before = getCurrentUser();
  native.request.mockResolvedValueOnce({ status: 200, body: { id: "someone-else", username: "else", mfa_enabled: true } });
  await expect(session.refresh()).rejects.toThrow("current account");
  expect(getCurrentUser()).toEqual(before);
  native.request.mockResolvedValueOnce({ status: 200, body: { ...ME, mfa_enabled: true, token: "private-token", backup_codes: ["private-code"], private_proof: "private-proof" } });
  await session.refresh();
  expect(getCurrentUser()).not.toHaveProperty("token");
  expect(getCurrentUser()).not.toHaveProperty("backup_codes");
  expect(getCurrentUser()).not.toHaveProperty("private_proof");
});

test.each([
  ["close", () => session.close()],
  ["logout", () => emit("LOGOUT", null)],
  ["account switch", () => useUserStore.setState({ currentUserId: "other" })],
  ["auth session", () => useUserStore.setState({ authSession: { hash: "next" } })],
  ["gateway session", () => useLurkingStore.setState({ sessionId: "next" })],
  ["lost verification", () => emit("USER_UPDATE", { id: ME.id, verified: false })],
  ["replacement email", () => emit("USER_UPDATE", { id: ME.id, email: "replacement@example.invalid" })],
  ["disconnect", () => emit("CONNECTION_CLOSED", null)],
] as const)("%s discards delayed MFA activation and clears proof authority", async (_, change) => {
  await session.refresh();
  session.beginAuthenticator();
  const pending = deferred();
  native.request.mockReturnValueOnce(pending.promise);
  const enable = session.enableAuthenticator(ACCOUNT_SECURITY_FIXTURE.totpCode);
  change();
  pending.resolve({ status: 200, body: { user: { ...ME, mfa_enabled: true }, backup_codes: [{ code: "deadbeef", consumed: false }] } });
  await expect(enable).rejects.toMatchObject({ name: "AbortError" });
  await expect(session.requestBackupCodes(ACCOUNT_SECURITY_FIXTURE.password)).rejects.toMatchObject({ name: "AbortError" });
});

test("closing a security dialog cancels its MFA prompt and cannot replay a backup-code request", async () => {
  configureAccountSecurityFixture(state, "enabled");
  await session.refresh();
  native.request.mockClear();
  const ticket = "backup-challenge";
  native.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket, methods: [{ type: "totp" }] } } });
  presentMFA.mockImplementationOnce(async (_, verify, signal: AbortSignal) => {
    session.close();
    expect(signal.aborted).toBe(true);
    return verify({ ticket, mfa_type: "totp", data: "123456" });
  });
  await expect(session.requestBackupCodes(ACCOUNT_SECURITY_FIXTURE.password)).rejects.toMatchObject({ name: "AbortError" });
  expect(presentMFA).toHaveBeenCalledOnce();
  expect(native.request).toHaveBeenCalledOnce();
});

test("unverified email prevents secret creation and SMS cannot infer a verified phone from local dialog closure", async () => {
  configureAccountSecurityFixture(state, "unverified");
  await session.refresh();
  expect(() => session.beginAuthenticator()).toThrow("Verify your email");
  await expect(session.enableSMS("")).rejects.toThrow("Verify a phone number");
});

test("SMS requires the reviewed number and an authenticator app, not just a security key", async () => {
  configureAccountSecurityFixture(state, "enabled");
  const { phone } = await session.refresh();
  if (!phone) throw new Error("Expected a verified fixture phone");
  native.request.mockClear();
  await expect(session.enableSMS("+12025550199")).rejects.toThrow("phone number");
  emit("USER_UPDATE", { id: ME.id, authenticator_types: [1] });
  await expect(session.enableSMS(phone)).rejects.toThrow("unavailable");
  expect(native.request).not.toHaveBeenCalled();
});

test.each(["phone", "removal", "totp", "partner", "verification"])("a %s change retires SMS step-up even if the original number returns", async (reason) => {
  configureAccountSecurityFixture(state, "enabled");
  const { phone } = await session.refresh();
  if (!phone) throw new Error("Expected a verified fixture phone");
  if (reason === "removal") await session.enableSMS(phone);
  native.request.mockClear();
  const ticket = "pending-sms";
  native.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket, methods: [{ type: "totp" }] } } });
  presentMFA.mockImplementationOnce(async (_, verify, signal: AbortSignal) => {
    if (reason === "totp") emit("USER_UPDATE", { id: ME.id, authenticator_types: [1] });
    else if (reason === "partner") emit("USER_UPDATE", { id: ME.id, flags: 2 });
    else if (reason === "verification") emit("USER_UPDATE", { id: ME.id, verified: false });
    else {
      emit("USER_UPDATE", { id: ME.id, phone: "+12025550199" });
      emit("USER_UPDATE", { id: ME.id, phone });
    }
    expect(signal.aborted).toBe(true);
    return verify({ ticket, mfa_type: "totp", data: "123456" });
  });
  const changing = reason === "removal" ? session.disableSMS(ACCOUNT_SECURITY_FIXTURE.password, phone) : session.enableSMS(phone);
  await expect(changing).rejects.toMatchObject({ name: "AbortError" });
  expect(presentMFA).toHaveBeenCalledOnce();
  expect(native.request).toHaveBeenCalledOnce();
});

test("staff policy prevents authenticator removal without sending a mutation", async () => {
  configureAccountSecurityFixture(state, "restricted");
  await session.refresh();
  native.request.mockClear();
  await expect(session.disableAuthenticator(true)).rejects.toThrow("staff");
  expect(native.request).not.toHaveBeenCalled();
  expect(getCurrentUser()?.mfa_enabled).toBe(true);
});

function subscriptionServer() {
  emit("GUILD_CREATE", { id: "100", name: "Market", owner_id: "2", features: ["ROLE_SUBSCRIPTIONS_AVAILABLE_FOR_PURCHASE"],
    roles: [{ id: "100", permissions: "1024" }, { id: "101", permissions: "8" }],
    members: [{ user_id: ME.id, roles: [] }] });
}

function setAdmin(enabled: boolean) {
  emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user: { id: ME.id }, roles: enabled ? ["101"] : [] });
}

test("administration of a server with published tiers blocks both removal reviews, not ordinary member access", async () => {
  configureAccountSecurityFixture(state, "enabled");
  await session.refresh();
  subscriptionServer();
  setAdmin(true);
  native.request.mockClear();
  await expect(session.disableAuthenticator(false)).rejects.toThrow("published subscription tiers");
  await expect(session.disableAuthenticator(true)).rejects.toThrow("published subscription tiers");
  expect(native.request).not.toHaveBeenCalled();
  setAdmin(false);
  await expect(session.disableAuthenticator(false)).resolves.toBe("removed");
});

test("a temporary promotion retires a pending key check and re-enabling removal needs a fresh action", async () => {
  configureAccountSecurityFixture(state, "enabled");
  await session.refresh();
  const keys = await session.keys();
  subscriptionServer();
  const pending = deferred();
  native.request.mockReturnValueOnce(pending.promise);
  const removing = session.disableAuthenticator(false);
  setAdmin(true);
  setAdmin(false);
  pending.resolve({ status: 200, body: keys });
  await expect(removing).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request.mock.calls.some(([method]) => method === "POST")).toBe(false);
  expect(getCurrentUser()?.authenticator_types).toContain(2);
  await expect(session.disableAuthenticator(false)).resolves.toBe("removed");
});

test.each(["staff", "verification", "role", "promotion", "published"])("a %s change during step-up stops authenticator removal", async (reason) => {
  configureAccountSecurityFixture(state, "enabled");
  await session.refresh();
  subscriptionServer();
  if (reason === "published") {
    emit("GUILD_UPDATE", { id: "100", features: [] });
    setAdmin(true);
  }
  const ticket = "pending-removal";
  native.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket, methods: [{ type: "totp" }] } } });
  presentMFA.mockImplementationOnce(async (_, verify, signal: AbortSignal) => {
    switch (reason) {
      case "staff": emit("USER_UPDATE", { id: ME.id, flags: 1 }); break;
      case "verification": emit("USER_UPDATE", { id: ME.id, verified: false }); break;
      case "role": emit("GUILD_ROLE_UPDATE", { guild_id: "100", role: { id: "100", permissions: "8" } }); break;
      case "promotion": setAdmin(true); break;
      case "published": emit("GUILD_UPDATE", { id: "100", features: ["ROLE_SUBSCRIPTIONS_AVAILABLE_FOR_PURCHASE"] }); break;
    }
    expect(signal.aborted).toBe(true);
    return verify({ ticket, mfa_type: "totp", data: "123456" });
  });
  await expect(session.disableAuthenticator(true)).rejects.toMatchObject({ name: "AbortError" });
  expect(presentMFA).toHaveBeenCalledOnce();
  expect(native.request.mock.calls.filter(([method]) => method === "POST")).toHaveLength(1);
  expect(getCurrentUser()?.authenticator_types).toContain(2);
});

test("an available browser authenticator never grants a Wails document discord.com relying-party authority", async () => {
  class Credential {
    static parseCreationOptionsFromJSON() { return {}; }
    toJSON() { return {}; }
  }
  const create = vi.fn();
  vi.stubGlobal("PublicKeyCredential", Credential);
  vi.stubGlobal("navigator", { credentials: { create } });
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("location", { origin: "wails://wailscord", hostname: "wailscord", protocol: "wails:" });
  expect(readSecurityKeyCapability()).toMatchObject({ supported: true, authorized: false, blocker: "relying-party-authority-unavailable" });
  await expect(session.registerKey("My key")).rejects.toThrow("relying-party-authority-unavailable");
  expect(create).not.toHaveBeenCalled();
  expect(native.request).not.toHaveBeenCalled();
  vi.stubGlobal("location", { origin: "https://discord.com.attacker.invalid", hostname: "discord.com.attacker.invalid", protocol: "https:" });
  expect(readSecurityKeyCapability().authorized).toBe(false);
});
