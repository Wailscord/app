import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Guild } from "@/discord/types";
import type { APIResponse } from "@/platform/types";
import { accountCredentialsRoutes, accountCredentialsUser, setAccountCredentialsFixture } from "@/platform/mock/rest/accountCredentials";
import { createState, type MockState } from "@/platform/mock/state";
import { ME } from "@/platform/mock/fixtures/users";
import { createAccountCredentialsSession, credentialFieldError } from "./accountCredentials";
import { DiscordAPIError } from "./actions/messages";
import { emit } from "./dispatcher";
import { useGuildStore } from "./guild";
import { getCurrentUser, useUserStore } from "./user";

const native = vi.hoisted(() => ({ request: vi.fn() }));
const presentMFA = vi.hoisted(() => vi.fn());
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: presentMFA }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));
let state: MockState;

beforeEach(() => {
  emit("LOGOUT", null);
  state = createState();
  const user = accountCredentialsUser(state);
  Object.assign(user, { email: "original@example.invalid", phone: null, verified: true, username: "original.username" });
  useUserStore.setState({ currentUserId: ME.id, users: new Map([[ME.id, { ...user }]]) });
  useGuildStore.setState({ guilds: new Map() });
  native.request.mockImplementation(async (method: string, path: string, query: Record<string, string[]> | null, body: Record<string, unknown> = {}) => {
    const req = { method, path, query: query ?? {}, body, params: [] as string[] };
    for (const route of accountCredentialsRoutes) {
      const match = route.pattern.exec(path);
      if (route.method !== method || !match || route.matches && !route.matches(req, state)) continue;
      return route.handler({ ...req, params: match.slice(1) }, state);
    }
    throw new Error(`No offline credential route for ${method} ${path}`);
  });
});
afterEach(() => { emit("LOGOUT", null); native.request.mockReset(); });

test("email changes require old-email proof and stay unverified after canonical acceptance", async () => {
  const flow = createAccountCredentialsSession(ME.id);
  await expect(flow.changeEmail("new@example.invalid", "fixture-password")).rejects.toBeInstanceOf(DiscordAPIError);
  expect(getCurrentUser()?.email).toBe("original@example.invalid");
  await flow.sendEmailCode();
  await expect(flow.verifyEmailCode("000000")).rejects.toBeInstanceOf(DiscordAPIError);
  await flow.verifyEmailCode("123456");
  await flow.changeEmail("new@example.invalid", "fixture-password");
  expect(getCurrentUser()?.email).toBe("new@example.invalid");
  expect(getCurrentUser()?.verified).toBe(false);
});

test("claiming does not pretend the newly assigned email is verified", async () => {
  Object.assign(accountCredentialsUser(state), { email: null, verified: false });
  useUserStore.setState({ users: new Map([[ME.id, { ...accountCredentialsUser(state) }]]) });
  await createAccountCredentialsSession(ME.id).claim("claimed@example.invalid", "fixture-password");
  expect(getCurrentUser()).toMatchObject({ email: "claimed@example.invalid", verified: false });
});

test("a closed credentials dialog never presents a late account verification challenge", async () => {
  const flow = createAccountCredentialsSession(ME.id);
  native.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket: "late", methods: [{ type: "totp" }] } } });
  const result = flow.changeUsername("new.username", "fixture-password");
  flow.close();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request).toHaveBeenCalledOnce();
  expect(presentMFA).not.toHaveBeenCalled();
  expect(getCurrentUser()?.username).toBe("original.username");
});

test("a cancelled dialog discards late verification proof and cannot assign a phone", async () => {
  const flow = createAccountCredentialsSession(ME.id);
  await flow.beginPhone("+12025550199");
  let finish: ((value: APIResponse) => void) | undefined;
  native.request.mockImplementationOnce(() => new Promise<APIResponse>((resolve) => { finish = resolve; }));
  const pending = flow.verifyPhone("123456");
  flow.close();
  if (!finish) throw new Error("Missing pending phone verification");
  finish({ status: 200, body: { token: "late-private-proof" } });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  await expect(flow.finishPhone("fixture-password")).rejects.toMatchObject({ name: "AbortError" });
  expect(getCurrentUser()?.phone).toBeNull();
});

test("phone proof alone does not assign a phone and wrong passwords leave the account unchanged", async () => {
  const flow = createAccountCredentialsSession(ME.id);
  await flow.beginPhone("+1 (202) 555-0199");
  await flow.verifyPhone("123456");
  expect(getCurrentUser()?.phone).toBeNull();
  await expect(flow.finishPhone("wrong-password")).rejects.toMatchObject({ code: 50018 });
  expect(getCurrentUser()?.phone).toBeNull();
  await expect(flow.finishPhone("fixture-password")).resolves.toBe("+12025550199");
  expect(getCurrentUser()?.phone).toBe("+12025550199");
});

test("phone assignment waits for readback and retries an interrupted read without reusing consumed proof", async () => {
  const flow = createAccountCredentialsSession(ME.id);
  await flow.beginPhone("+12025550199");
  await flow.verifyPhone("123456");
  const routeRequest = native.request.getMockImplementation();
  if (!routeRequest) throw new Error("Missing fixture transport");
  let reads = 0;
  native.request.mockImplementation(async (...args) => {
    if (args[0] === "GET" && args[1] === "/users/@me" && reads++ === 0) return { status: 503, body: { message: "Read interrupted" } };
    return routeRequest(...args);
  });
  await expect(flow.finishPhone("fixture-password")).rejects.toBeInstanceOf(DiscordAPIError);
  expect(getCurrentUser()?.phone).toBeNull();
  await expect(flow.finishPhone("fixture-password")).resolves.toBe("+12025550199");
  expect(getCurrentUser()?.phone).toBe("+12025550199");
});

test("a successful phone mutation without canonical confirmation is not reported as completed", async () => {
  setAccountCredentialsFixture(state, "unconfirmed-phone");
  const flow = createAccountCredentialsSession(ME.id);
  await flow.beginPhone("+12025550199");
  await flow.verifyPhone("123456");
  await expect(flow.finishPhone("fixture-password")).rejects.toThrow("has not confirmed");
  expect(getCurrentUser()?.phone).toBeNull();
});

test("phone-only accounts cannot remove their only recovery contact", async () => {
  const user = { ...accountCredentialsUser(state), email: null, phone: "+12025550199" };
  useUserStore.setState({ users: new Map([[ME.id, user]]) });
  await expect(createAccountCredentialsSession(ME.id).removePhone("fixture-password")).rejects.toThrow("email address is required");
  expect(getCurrentUser()?.phone).toBe("+12025550199");
});

test("removing a phone consumes the canonical cleared contact and SMS backup flag", async () => {
  const user = accountCredentialsUser(state);
  Object.assign(user, { phone: "+12025550199", flags: (user.flags ?? 0) | 16 });
  useUserStore.setState({ users: new Map([[ME.id, { ...user }]]) });
  await createAccountCredentialsSession(ME.id).removePhone("fixture-password");
  expect(getCurrentUser()?.phone).toBeNull();
  expect((getCurrentUser()?.flags ?? 0) & 16).toBe(0);
});

test("late credential updates cannot overwrite a new account session", async () => {
  const flow = createAccountCredentialsSession(ME.id);
  let finish: ((value: APIResponse) => void) | undefined;
  native.request.mockImplementationOnce(() => new Promise<APIResponse>((resolve) => { finish = resolve; }));
  const pending = flow.changeUsername("late.username", "fixture-password");
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement-session" });
  if (!finish) throw new Error("Missing pending username update");
  finish({ status: 200, body: { ...accountCredentialsUser(state), username: "late.username" } });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(getCurrentUser()?.username).toBe("original.username");
});

test("a birthday never enters the shared user cache, even when echoed by the server", async () => {
  const flow = createAccountCredentialsSession(ME.id);
  native.request.mockResolvedValueOnce({ status: 200, body: { ...accountCredentialsUser(state), age_verification_status: 2, date_of_birth: "2008-02-29" } });
  await flow.submitBirthday("2008-02-29");
  expect(native.request).toHaveBeenCalledWith("PATCH", "/users/@me", null, { date_of_birth: "2008-02-29" });
  expect(getCurrentUser()?.age_verification_status).toBe(2);
  expect(getCurrentUser()).not.toHaveProperty("date_of_birth");
  let finish!: (value: APIResponse) => void;
  native.request.mockImplementationOnce(() => new Promise<APIResponse>((resolve) => { finish = resolve; }));
  const pending = flow.submitBirthday("2000-01-01");
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement-session" });
  finish({ status: 200, body: { ...accountCredentialsUser(state), age_verification_status: 3 } });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(getCurrentUser()?.age_verification_status).toBe(2);
});

test("a username receipt cannot restore revoked factors, adult access or a cleared schedule even after a value reverts", async () => {
  const flow = createAccountCredentialsSession(ME.id);
  emit("USER_UPDATE", { id: ME.id, age_verification_status: 2, nsfw_allowed: false, mfa_enabled: false });
  native.request.mockImplementationOnce(async () => {
    emit("USER_UPDATE", { id: ME.id, age_verification_status: 3, mfa_enabled: true });
    emit("USER_UPDATE", { id: ME.id, age_verification_status: 2, mfa_enabled: false, authenticator_types: [], restricted_schedule: null });
    return { status: 200, body: { id: ME.id, username: "accepted", mfa_enabled: true, authenticator_types: [2],
      age_verification_status: 3, nsfw_allowed: true, restricted_schedule: { rules: [] } } };
  });
  await flow.changeUsername("accepted", "fixture-password");
  expect(getCurrentUser()).toMatchObject({ username: "accepted", age_verification_status: 2, nsfw_allowed: false,
    mfa_enabled: false, authenticator_types: [], restricted_schedule: null });
  flow.close();
});

test("a delayed username change cannot restore contact details or verify a replacement address", async () => {
  const flow = createAccountCredentialsSession(ME.id);
  native.request.mockImplementationOnce(async () => {
    emit("USER_UPDATE", { id: ME.id, email: "new@example.invalid", phone: "+12025550144" });
    return { status: 200, body: { ...accountCredentialsUser(state), username: "accepted" } };
  });
  const reply = await flow.changeUsername("accepted", "fixture-password");
  expect(reply).not.toHaveProperty("email");
  expect(reply).not.toHaveProperty("verified");
  expect(reply).not.toHaveProperty("phone");
  expect(getCurrentUser()).toMatchObject({ email: "new@example.invalid", verified: false, phone: "+12025550144", username: "accepted" });
  flow.close();
});

test("a matching email confirmation survives a gateway echo without overwriting newer verification", async () => {
  const flow = createAccountCredentialsSession(ME.id);
  const email = "confirmed@example.invalid";
  native.request.mockImplementationOnce(async () => {
    emit("USER_UPDATE", { id: ME.id, email, verified: true });
    return { status: 200, body: { ...accountCredentialsUser(state), email, verified: false } };
  });
  await expect(flow.changeEmail(email, "fixture-password")).resolves.toMatchObject({ email });
  expect(getCurrentUser()).toMatchObject({ email, verified: true });
  flow.close();
});

test("rotated authorization is never placed in the public current-user cache", async () => {
  native.request.mockResolvedValueOnce({ status: 200, body: { ...accountCredentialsUser(state), username: "accepted.username", token: "native-only-rotated-token" } });
  await createAccountCredentialsSession(ME.id).changeUsername("accepted.username", "fixture-password");
  expect(getCurrentUser()?.username).toBe("accepted.username");
  expect(getCurrentUser()).not.toHaveProperty("token");
});

test("owned developer teams precede owned-server blockers and rejected deletion never confirms removal", async () => {
  const guild: Guild = { id: "owned-guild", name: "Owned server", icon: null, features: [], owner_id: ME.id, joined_at: "2026-01-01", roles: [], emojis: [] };
  useGuildStore.setState({ guilds: new Map([[guild.id, guild]]) });
  setAccountCredentialsFixture(state, "owned-teams");
  const flow = createAccountCredentialsSession(ME.id);
  expect(await flow.removalBlocker()).toBe("teams");
  setAccountCredentialsFixture(state, "success");
  expect(await flow.removalBlocker()).toBe("guilds");
  setAccountCredentialsFixture(state, "invalid-password");
  await expect(flow.removeAccount("delete", "wrong-password")).rejects.toMatchObject({ code: 50018 });
  expect(getCurrentUser()?.id).toBe(ME.id);
});

test("malformed canonical user payloads cannot complete an edit", async () => {
  setAccountCredentialsFixture(state, "malformed-user");
  await expect(createAccountCredentialsSession(ME.id).changeUsername("other.username", "fixture-password")).rejects.toThrow("did not return the current account");
  expect(getCurrentUser()?.username).toBe("original.username");
});

test("field errors preserve native password and verification feedback", () => {
  const error = new DiscordAPIError(400, { code: 50035, errors: { email_token: { _errors: [{ code: "INVALID", message: "Email proof expired" }] } } });
  expect(credentialFieldError(error, "email_token")).toBe("Email proof expired");
});
