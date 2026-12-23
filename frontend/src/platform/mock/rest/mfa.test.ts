import { beforeEach, expect, test } from "vitest";
import { createState, type MockState } from "../state";
import { accountCredentialsMFATicketIssued, accountCredentialsRoutes, accountCredentialsUser, clearAccountCredentialsFixtureProofs, completeAccountCredentialsRemoval, setAccountCredentialsFixture } from "./accountCredentials";
import type { MFAVerification } from "../../types";
import { ACCOUNT_MFA_FIXTURE, mfaSMSRoutes } from "./mfa";
import type { Req, Route } from "./core";

let state: MockState;
beforeEach(() => { state = createState(); setAccountCredentialsFixture(state, "mfa-required"); });
const proof: MFAVerification = { ticket: ACCOUNT_MFA_FIXTURE.ticket, mfa_type: "totp", data: ACCOUNT_MFA_FIXTURE.code };
function call(method: string, path: string, body: Record<string, unknown> = {}, mfa?: MFAVerification, routes: Route[] = accountCredentialsRoutes) {
  for (const route of routes) {
    const match = route.pattern.exec(path);
    if (method !== route.method || !match) continue;
    const req: Req = { method, path, body, mfa, params: match.slice(1), query: {} };
    if (route.matches && !route.matches(req, state)) continue;
    return route.handler(req, state);
  }
  throw new Error("Missing offline route");
}

test("an issued proof permits only its original attempt and never replaces the account token", () => {
  const original = accountCredentialsUser(state).username;
  const body = { username: "native.updated", password: ACCOUNT_MFA_FIXTURE.password };
  expect(call("PATCH", "/users/@me", body).status).toBe(401);
  expect(call("PATCH", "/users/@me", body, { ...proof, data: "000000" })).toMatchObject({ status: 400, mfaError: true });
  expect(accountCredentialsUser(state).username).toBe(original);
  const updated = call("PATCH", "/users/@me", body, proof);
  expect(updated).toMatchObject({ status: 200, body: { username: "native.updated" } });
  expect(updated.body).not.toHaveProperty("token");
  expect(call("PATCH", "/users/@me", { ...body, username: "needs.another.proof" }).status).toBe(401);
  expect(accountCredentialsUser(state).username).toBe("native.updated");
});

test("unissued, foreign and cleared tickets cannot authorize an account action", () => {
  const body = { username: "not.authorized", password: ACCOUNT_MFA_FIXTURE.password };
  expect(call("PATCH", "/users/@me", body, proof)).toMatchObject({ status: 400, mfaError: true });
  call("PATCH", "/users/@me", body);
  expect(call("PATCH", "/users/@me", body, { ...proof, ticket: "foreign-ticket" })).toMatchObject({ status: 400, mfaError: true });
  clearAccountCredentialsFixtureProofs(state);
  expect(call("PATCH", "/users/@me", body, proof)).toMatchObject({ status: 400, mfaError: true });
  expect(accountCredentialsUser(state).username).not.toBe("not.authorized");
});

test("SMS requires an issued current ticket and a canonically assigned phone", () => {
  const routes = mfaSMSRoutes(accountCredentialsUser, accountCredentialsMFATicketIssued);
  expect(call("POST", "/auth/mfa/sms/send", { ticket: proof.ticket }, undefined, routes).status).toBe(400);
  call("GET", "/teams");
  expect(call("POST", "/auth/mfa/sms/send", { ticket: proof.ticket }, undefined, routes).status).toBe(400);
  accountCredentialsUser(state).phone = "+31612345678";
  accountCredentialsUser(state).flags = (accountCredentialsUser(state).flags ?? 0) | 16;
  expect(call("POST", "/auth/mfa/sms/send", { ticket: proof.ticket }, undefined, routes)).toEqual({ status: 200, body: { phone: "**** 5678" } });
});

test("local removal completion consumes only a canonical server confirmation", () => {
  const user = accountCredentialsUser(state);
  expect(() => completeAccountCredentialsRemoval(state, user.id, "delete")).toThrow("not confirmed");
  const body = { password: ACCOUNT_MFA_FIXTURE.password };
  call("POST", "/users/@me/delete", body);
  expect(call("POST", "/users/@me/delete", body, proof).status).toBe(204);
  expect(() => completeAccountCredentialsRemoval(state, "different-account", "delete")).toThrow("not confirmed");
  expect(() => completeAccountCredentialsRemoval(state, user.id, "disable")).toThrow("not confirmed");
  completeAccountCredentialsRemoval(state, user.id, "delete");
  expect(() => completeAccountCredentialsRemoval(state, user.id, "delete")).toThrow("not confirmed");
  expect(accountCredentialsMFATicketIssued(state, proof.ticket)).toBe(false);
});
