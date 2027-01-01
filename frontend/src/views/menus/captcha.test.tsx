import type { ReactElement } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CaptchaProps } from "@/screens/Login/Captcha";
import "@/views/menus/captcha";
import type { CaptchaSolution, RequestOptions } from "@/platform/types";
import { ME } from "@/platform/mock/fixtures/users";
import { createAccountCredentialsSession } from "@/stores/accountCredentials";
import { joinInvite } from "@/stores/actions/guilds";
import { DiscordAPIError, sendInSession } from "@/stores/actions/messages";
import { withMFA } from "@/stores/actions/mfa";
import { sendFriendRequest, acceptFriendRequest, clearOtherRequests } from "@/stores/actions/relationships";
import { getRelationship } from "@/stores/relationship";
import { useLurkingStore } from "@/stores/lurking";
import { fetchDevices, logoutDevices } from "@/stores/actions/devices";
import { emit } from "@/stores/dispatcher";
import { getCurrentUser, getCurrentUserId, useUserStore } from "@/stores/user";

const popup = vi.hoisted(() => ({ current: null as CaptchaProps | null, close: vi.fn() }));
const verifyMFA = vi.hoisted(() => vi.fn());
const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn(), logoutDevices: vi.fn(), resolveInvite: vi.fn(), acceptInvite: vi.fn() }));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: verifyMFA }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));
vi.mock("@/views/menus/shared", () => ({
  openModal: (render: () => ReactElement<{ onClose(): void; children: ReactElement<CaptchaProps> }>) => {
    const { onClose, children } = render().props;
    popup.current = { ...children.props, onCancel: onClose };
    return popup.close;
  },
}));

const challenge = () => new DiscordAPIError(400, {
  captcha_key: ["captcha-required"], captcha_service: "offline-unavailable", captcha_sitekey: "offline-unavailable",
});
const solution: CaptchaSolution = { key: "fixture-solution", rqtoken: "fixture-request", sessionId: "fixture-session" };
async function prompt() {
  await vi.waitFor(() => expect(popup.current).not.toBeNull());
  if (!popup.current) throw new Error("Missing captcha prompt");
  return popup.current;
}
function assertAccount() {
  if (getCurrentUserId() !== ME.id) throw new DOMException("The account changed", "AbortError");
}

beforeEach(() => {
  emit("LOGOUT", null);
  useUserStore.setState({ currentUserId: ME.id, users: new Map([[ME.id, { ...ME }]]), authSession: null });
  popup.current = null;
  popup.close.mockReset();
  native.request.mockReset();
  native.requestWithOptions.mockReset();
  native.logoutDevices.mockReset();
  native.resolveInvite.mockReset();
  native.acceptInvite.mockReset();
  verifyMFA.mockReset().mockImplementation((_challenge, verify) => verify(proof));
});
afterEach(() => { popup.current?.onCancel(); emit("LOGOUT", null); });

const proof = { ticket: "fixture-ticket", mfa_type: "totp", data: "123456" };
const required = { status: 401, body: { code: 60003, mfa: { ticket: proof.ticket, methods: [{ type: proof.mfa_type }] } } };
const finishChallenge = { status: 400, mfaError: true, body: challenge().body };

test("an MFA finish challenge keeps its ticket, code and method separate from the logout challenge", async () => {
  useUserStore.setState({ authSession: { hash: "current" } });
  native.request.mockResolvedValueOnce({ status: 200, body: { user_sessions: [{ id_hash: "current" }, { id_hash: "other" }] } });
  const devices = await fetchDevices();
  native.logoutDevices.mockResolvedValueOnce({ status: 400, body: challenge().body })
    .mockResolvedValueOnce(required).mockResolvedValueOnce(finishChallenge).mockResolvedValueOnce({ status: 204 });
  const pending = logoutDevices(devices, devices.others[0]);
  const action = { ...solution, sessionId: "action" };
  (await prompt()).onSolved(action);
  popup.current = null;
  const finish = await prompt();
  expect(native.logoutDevices.mock.calls).toEqual([
    ["current", ["other"], undefined, undefined], ["current", ["other"], undefined, action], ["current", ["other"], proof, action],
  ]);
  expect(devices.others[0].hash).toBe("other");
  finish.onSolved(solution);
  await expect(pending).resolves.toMatchObject({ current: { hash: "current" }, others: [] });
  expect(native.logoutDevices).toHaveBeenLastCalledWith("current", ["other"], { ...proof, captcha: solution }, action);
  expect(verifyMFA).toHaveBeenCalledOnce();
  expect(popup.close).toHaveBeenCalledTimes(2);
});

test("a CAPTCHA after proof success stays with the action and never resubmits the proof", async () => {
  const action = { status: 400, body: challenge().body };
  const operation = vi.fn().mockResolvedValueOnce(required).mockResolvedValueOnce(action);
  await expect(withMFA(operation)).resolves.toBe(action);
  expect(popup.current).toBeNull();
  expect(operation).toHaveBeenCalledTimes(2);
});

test.each(["cancel", "close", "session", "reconnect"])("%s while the MFA challenge is open discards late results", async (reason) => {
  const controller = new AbortController();
  const operation = vi.fn().mockResolvedValueOnce(required).mockResolvedValueOnce(finishChallenge);
  const rejected = expect(withMFA(operation, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  const dialog = await prompt();
  switch (reason) {
    case "cancel": dialog.onCancel(); break;
    case "close": controller.abort(); break;
    case "session": useUserStore.setState({ authSession: { hash: "new" } }); break;
    case "reconnect": useLurkingStore.setState(({ generation }) => ({ generation: generation + 1 })); break;
  }
  await rejected;
  dialog.onSolved(solution);
  expect(operation).toHaveBeenCalledTimes(2);
  expect(popup.close).toHaveBeenCalledOnce();
});

test("a repeated finish challenge stops without looping or forwarding its answer to the next verification", async () => {
  const operation = vi.fn().mockResolvedValueOnce(required).mockResolvedValueOnce(finishChallenge)
    .mockResolvedValueOnce(finishChallenge).mockResolvedValueOnce({ status: 204 });
  verifyMFA.mockImplementationOnce(async (_challenge, verify) => {
    await expect(verify(proof)).rejects.toThrow("HTTP 400");
    return verify({ ...proof, data: "654321" });
  });
  const pending = withMFA(operation);
  (await prompt()).onSolved(solution);
  await expect(pending).resolves.toEqual({ status: 204 });
  expect(operation).toHaveBeenCalledTimes(4);
  expect(operation).toHaveBeenLastCalledWith({ ...proof, data: "654321" });
});

test.each(["cancel", "close", "session", "reconnect"])("Add Friend: %s retires a challenge without resending the note", async (reason) => {
  useLurkingStore.setState({ connected: true });
  const controller = new AbortController();
  native.requestWithOptions.mockResolvedValue({ status: 400, body: challenge().body });
  const action = sendFriendRequest("Alice#0007", "Add Friend", "We met at the park", controller.signal);
  const rejected = expect(action).rejects.toMatchObject({ name: "AbortError" });
  const dialog = await prompt();
  if (reason === "cancel") dialog.onCancel();
  if (reason === "close") controller.abort();
  if (reason === "session") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "new" });
  if (reason === "reconnect") emit("CONNECTION_CLOSED", {});
  await rejected;
  expect(popup.close).toHaveBeenCalledOnce();
  expect(native.requestWithOptions).toHaveBeenCalledExactlyOnceWith("POST", "/users/@me/relationships", null,
    { username: "Alice", discriminator: 7, note: "We met at the park" }, { context: { location: "Add Friend" } });
});

test.each(["accept", "clear"])("%s never applies a delayed challenge to a different request", async (kind) => {
  useLurkingStore.setState({ connected: true });
  for (const id of ["31", "32"]) emit("RELATIONSHIP_ADD", { id, type: 3, is_spam_request: true });
  const send = kind === "accept" ? native.requestWithOptions : native.request;
  send.mockResolvedValueOnce({ status: 400, body: challenge().body });
  const first = getRelationship("31"), second = getRelationship("32");
  if (!first || !second) throw new Error("Missing requests");
  const action = kind === "accept" ? acceptFriendRequest(first, "Friends") : clearOtherRequests([first, second], new AbortController().signal);
  const rejected = expect(action).rejects.toMatchObject({ name: "AbortError" });
  const dialog = await prompt();
  emit("RELATIONSHIP_ADD", { id: "31", type: 3, is_spam_request: true });
  dialog.onSolved(solution);
  await rejected;
  expect(send).toHaveBeenCalledOnce();
  expect(getRelationship("31")).not.toBe(first);
  expect(getRelationship("32")).toBe(second);
});

test("account credentials replay the original change only with the solved challenge headers", async () => {
  native.request.mockResolvedValue({ status: 400, body: challenge().body });
  native.requestWithOptions.mockImplementation(async (method: string, path: string, _query: unknown, body: Record<string, unknown>, options: RequestOptions) => {
    if (method !== "PATCH" || path !== "/users/@me" || body.password !== "fixture-password" || options.captcha?.key !== solution.key) {
      return { status: 400, body: challenge().body };
    }
    return { status: 200, body: { ...ME, username: body.username } };
  });
  const pending = createAccountCredentialsSession(ME.id).changeUsername("accepted.username", "fixture-password");
  const dialog = await prompt();
  expect(getCurrentUser()?.username).toBe(ME.username);
  dialog.onSolved(solution);
  await pending;
  expect(getCurrentUser()?.username).toBe("accepted.username");
  expect(getCurrentUser()).not.toHaveProperty("captcha");
  expect(popup.close).toHaveBeenCalledOnce();
});

test("cancelling a captcha never replays the protected operation", async () => {
  const request = vi.fn(async () => ({ status: 400, body: challenge().body }));
  const pending = sendInSession(request, assertAccount);
  const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  (await prompt()).onCancel();
  await rejected;
  expect(request).toHaveBeenCalledOnce();
});

test("account replacement dismisses a pending captcha and ignores its late solution", async () => {
  const request = vi.fn(async () => ({ status: 400, body: challenge().body }));
  const pending = sendInSession(request, assertAccount);
  const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  const dialog = await prompt();
  useUserStore.setState({ currentUserId: "replacement-account" });
  await rejected;
  dialog.onSolved(solution);
  expect(request).toHaveBeenCalledOnce();
  expect(popup.close).toHaveBeenCalledOnce();
});

test("same-account auth-session replacement closes the old credential captcha before replay", async () => {
  native.request.mockResolvedValue({ status: 400, body: challenge().body });
  const session = createAccountCredentialsSession(ME.id);
  const pending = session.changeUsername("discarded.username", "fixture-password");
  const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  const dialog = await prompt();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement-session" });
  await rejected;
  dialog.onSolved(solution);
  expect(native.requestWithOptions).not.toHaveBeenCalled();
  expect(popup.close).toHaveBeenCalledOnce();
});

test("retiring a username lookup dismisses only its prompt, leaving the actual change usable", async () => {
  native.request.mockResolvedValueOnce({ status: 400, body: challenge().body })
    .mockResolvedValueOnce({ status: 200, body: { ...ME, username: "current.name" } });
  const session = createAccountCredentialsSession(ME.id);
  const lookup = new AbortController();
  const rejected = expect(session.checkUsername("old.name", lookup.signal)).rejects.toMatchObject({ name: "AbortError" });
  const stale = await prompt();
  lookup.abort();
  expect(popup.close).toHaveBeenCalledOnce();
  await rejected;
  await session.changeUsername("current.name", "fixture-password");
  stale.onSolved(solution);
  expect(native.requestWithOptions).not.toHaveBeenCalled();
  expect(getCurrentUser()?.username).toBe("current.name");
});

test("closing the credential owner immediately dismisses the captcha and ignores late solutions", async () => {
  native.request.mockResolvedValue({ status: 400, body: challenge().body });
  const session = createAccountCredentialsSession(ME.id);
  const pending = session.changeUsername("discarded.username", "fixture-password");
  const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  const dialog = await prompt();
  session.close();
  expect(popup.close).toHaveBeenCalledOnce();
  await rejected;
  dialog.onSolved(solution);
  expect(native.requestWithOptions).not.toHaveBeenCalled();
  expect(getCurrentUser()?.username).toBe(ME.username);
});

test("non-challenge server errors do not open a captcha widget", async () => {
  const error = new DiscordAPIError(503, challenge().body);
  await expect(sendInSession(async () => ({ status: error.status, body: error.body }), assertAccount)).rejects.toEqual(error);
  expect(popup.current).toBeNull();
});

test("a server that asks again gets another answer, and only the invite acceptance is repeated", async () => {
  const invite = { code: "orbit", guild: { id: "42", name: "Study", icon: null } };
  native.resolveInvite.mockResolvedValue({ status: 200, body: invite });
  native.acceptInvite.mockResolvedValueOnce({ status: 400, body: challenge().body })
    .mockResolvedValueOnce({ status: 400, body: challenge().body }).mockResolvedValueOnce({ status: 200, body: invite });
  const pending = joinInvite("orbit", "42");
  (await prompt()).onSolved(solution);
  popup.current = null;
  const second = { ...solution, key: "second-solution" };
  (await prompt()).onSolved(second);
  await expect(pending).resolves.toMatchObject({ code: "orbit" });
  expect(native.resolveInvite).toHaveBeenCalledOnce();
  expect(native.acceptInvite.mock.calls.map((call) => call[2])).toEqual([undefined, solution, second]);
});
