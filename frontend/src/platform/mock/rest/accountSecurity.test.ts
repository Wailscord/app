import { expect, test, vi } from "vitest";
import { createState, type MockState } from "../state";
import { accountCredentialsUser } from "./accountCredentials";
import { ACCOUNT_SECURITY_FIXTURE, accountSecurityRoutes, clearAccountSecurityFixtureProofs, configureAccountSecurityFixture } from "./accountSecurity";
import type { Req } from "./core";

function request(state: MockState, method: string, path: string, body: Record<string, unknown> = {}) {
  for (const route of accountSecurityRoutes) {
    const match = route.pattern.exec(path);
    if (method !== route.method || !match) continue;
    const req: Req = { method, path, body, query: {}, params: match.slice(1) };
    if (route.matches && !route.matches(req, state)) continue;
    return route.handler(req, state);
  }
  throw new Error("Missing explicit security fixture route.");
}
const challenge = "/auth/verify/view-backup-codes-challenge";
const verification = "/users/@me/mfa/codes-verification";
const keys = "/users/@me/mfa/webauthn/credentials";

test("backup-code challenges are isolated per offline session and an emailed key cannot regenerate before viewing", () => {
  const first = createState();
  const second = createState();
  configureAccountSecurityFixture(first, "enabled");
  configureAccountSecurityFixture(second, "enabled");
  const sent = request(first, "POST", challenge, { password: ACCOUNT_SECURITY_FIXTURE.password }).body as { nonce: string; regenerate_nonce: string };
  expect(request(first, "POST", verification, { key: ACCOUNT_SECURITY_FIXTURE.emailKey, nonce: sent.regenerate_nonce, regenerate: true }).status).toBe(400);
  expect(request(second, "POST", verification, { key: ACCOUNT_SECURITY_FIXTURE.emailKey, nonce: sent.nonce, regenerate: false }).status).toBe(400);
  const viewed = request(first, "POST", verification, { key: ACCOUNT_SECURITY_FIXTURE.emailKey, nonce: sent.nonce, regenerate: false });
  expect(viewed.status).toBe(200);
  expect(request(first, "POST", verification, { key: ACCOUNT_SECURITY_FIXTURE.emailKey, nonce: sent.nonce, regenerate: false }).status).toBe(400);
  const regenerate = () => request(first, "POST", verification, { key: ACCOUNT_SECURITY_FIXTURE.emailKey, nonce: sent.regenerate_nonce, regenerate: true });
  const next = regenerate();
  expect(next.status).toBe(200);
  expect(next.body).not.toEqual(viewed.body);
  expect(regenerate().status).toBe(400);
  expect(JSON.stringify(first)).not.toContain(sent.nonce);
  expect(JSON.stringify(first)).not.toContain("00010001");
});

test.each([false, true])("offline recovery expires at 30 minutes for regenerate=%s", (regenerate) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const state = createState();
    configureAccountSecurityFixture(state, "enabled");
    const sent = request(state, "POST", challenge, { password: ACCOUNT_SECURITY_FIXTURE.password }).body as { nonce: string; regenerate_nonce: string };
    const view = { key: ACCOUNT_SECURITY_FIXTURE.emailKey, nonce: sent.nonce, regenerate: false };
    vi.setSystemTime(Date.now() + 30 * 60_000 - 1);
    if (regenerate) expect(request(state, "POST", verification, view).status).toBe(200);
    vi.setSystemTime(Date.now() + 1);
    expect(request(state, "POST", verification, regenerate ? { ...view, nonce: sent.regenerate_nonce, regenerate } : view).status).toBe(400);
  } finally { vi.useRealTimers(); }
});

test("resending invalidates the first nonce and invalid keys do not consume the fresh challenge", () => {
  const state = createState();
  configureAccountSecurityFixture(state, "enabled");
  const first = request(state, "POST", challenge, { password: ACCOUNT_SECURITY_FIXTURE.password }).body as { nonce: string };
  const next = request(state, "POST", challenge, { password: ACCOUNT_SECURITY_FIXTURE.password }).body as { nonce: string };
  expect(request(state, "POST", verification, { key: ACCOUNT_SECURITY_FIXTURE.emailKey, nonce: first.nonce, regenerate: false }).status).toBe(400);
  expect(request(state, "POST", verification, { key: "wrong", nonce: next.nonce, regenerate: false }).status).toBe(400);
  expect(request(state, "POST", verification, { key: ACCOUNT_SECURITY_FIXTURE.emailKey, nonce: next.nonce, regenerate: false }).status).toBe(200);
});

test("phone onboarding and security controls read one canonical account, without serializing backup codes", () => {
  const state = createState();
  configureAccountSecurityFixture(state, "enabled");
  const user = accountCredentialsUser(state);
  user.phone = null;
  expect(request(state, "POST", "/users/@me/mfa/sms/enable").status).toBe(400);
  user.phone = "+12025550142";
  expect(request(state, "POST", "/users/@me/mfa/sms/enable").status).toBe(200);
  expect((user.flags ?? 0) & 16).toBe(16);
  expect(request(state, "POST", "/users/@me/mfa/sms/disable", { password: "wrong" }).status).toBe(400);
  expect((user.flags ?? 0) & 16).toBe(16);
  expect(request(state, "POST", "/users/@me/mfa/sms/disable", { password: ACCOUNT_SECURITY_FIXTURE.password }).status).toBe(200);
  expect((user.flags ?? 0) & 16).toBe(0);
  expect(user).not.toHaveProperty("backup_codes");
});

test("security-key responses cannot mutate fixture state and deleting the last key removes canonical MFA", () => {
  const state = createState();
  configureAccountSecurityFixture(state, "last-key");
  const before = request(state, "GET", keys).body as { id: string; name: string }[];
  before[0].name = "tampered";
  expect(request(state, "GET", keys).body).toMatchObject([{ name: "Offline security key" }]);
  expect(request(state, "PATCH", `${keys}/${before[0].id}`, { name: " " }).status).toBe(400);
  expect(request(state, "DELETE", `${keys}/${before[0].id}`).status).toBe(204);
  expect(accountCredentialsUser(state).mfa_enabled).toBe(false);
  expect(request(state, "DELETE", `${keys}/${before[0].id}`).status).toBe(404);
});

test("a replacement authentication session revokes emailed proofs while preserving canonical MFA and keys", () => {
  const state = createState();
  configureAccountSecurityFixture(state, "enabled");
  const sent = request(state, "POST", challenge, { password: ACCOUNT_SECURITY_FIXTURE.password }).body as { nonce: string; regenerate_nonce: string };
  expect(request(state, "POST", verification, { key: ACCOUNT_SECURITY_FIXTURE.emailKey, nonce: sent.nonce, regenerate: false }).status).toBe(200);
  clearAccountSecurityFixtureProofs(state);
  expect(request(state, "POST", verification, { key: ACCOUNT_SECURITY_FIXTURE.emailKey, nonce: sent.regenerate_nonce, regenerate: true }).status).toBe(400);
  expect(accountCredentialsUser(state).mfa_enabled).toBe(true);
  expect(request(state, "GET", keys).body).toMatchObject([{ id: ACCOUNT_SECURITY_FIXTURE.keyId }]);
});

test("offline WebAuthn registration cannot fabricate relying-party authority", () => {
  const state = createState();
  configureAccountSecurityFixture(state, "disabled");
  expect(request(state, "POST", keys).status).toBe(501);
  expect(request(state, "POST", keys, { name: "fake", ticket: "fake", credential: "fake" }).status).toBe(501);
  expect(accountCredentialsUser(state).mfa_enabled).toBe(false);
});

test("validation failures and explicit outage fixtures never publish apparent activation", () => {
  const state = createState();
  configureAccountSecurityFixture(state, "unverified");
  expect(request(state, "POST", "/users/@me/mfa/totp/enable", { secret: "A".repeat(32), code: ACCOUNT_SECURITY_FIXTURE.totpCode }).status).toBe(400);
  expect(accountCredentialsUser(state).mfa_enabled).toBe(false);
  configureAccountSecurityFixture(state, "error");
  expect(request(state, "GET", keys).status).toBe(503);
  expect(request(state, "POST", "/users/@me/mfa/totp/enable", { secret: "A".repeat(32), code: ACCOUNT_SECURITY_FIXTURE.totpCode }).status).toBe(503);
});
