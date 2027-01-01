import type { ReactElement } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AccountStanding, AppealSignal, Violation } from "@/discord/accountStanding";
import type { CaptchaProps } from "@/screens/Login/Captcha";
import "@/views/menus/captcha";
import { idFromTimestamp } from "@/utils/snowflake";
import { emit } from "../dispatcher";
import { useLurkingStore } from "../lurking";
import { useUserStore } from "../user";
import { appealRoute, fetchAccountStanding, requestReview } from "./accountStanding";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const popup = vi.hoisted(() => ({ current: null as CaptchaProps | null, close: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));
vi.mock("@/views/menus/shared", () => ({
  openModal: (render: () => ReactElement<{ onClose(): void; children: ReactElement<CaptchaProps> }>) => {
    const { onClose, children } = render().props;
    popup.current = { ...children.props, onCancel: onClose };
    return popup.close;
  },
}));

const day = 86_400_000;
const now = Date.now();
const id = idFromTimestamp(now - day);
const path = `/safety-hub/request-review/${id}`;
const violation: Violation = { id, description: "spam", actions: [{ action_type: 4, descriptions: ["Warning"] }] };
const response = {
  account_standing: { state: 200 }, classifications: [violation], is_appeal_eligible: true, is_dsa_eligible: true,
};
const success = { status: 204, body: null };
const challenge = { status: 400, body: { captcha_key: ["required"], captcha_service: "offline-unavailable" } };
const solution = { key: "fixture-solution", rqtoken: "fixture-request" };
function fetch(body: unknown = response) {
  native.request.mockResolvedValueOnce({ status: 200, body });
  return fetchAccountStanding();
}
async function prompt() {
  await vi.waitFor(() => expect(popup.current).not.toBeNull());
  if (!popup.current) throw new Error("Missing captcha prompt");
  return popup.current;
}

beforeEach(() => {
  useUserStore.setState({ currentUserId: "123", authSession: { hash: "session" } });
  useLurkingStore.setState({ connected: true, generation: 100 });
  native.request.mockReset();
  native.requestWithOptions.mockReset();
  popup.current = null;
  popup.close.mockReset();
});
afterEach(() => {
  popup.current?.onCancel();
  emit("LOGOUT", null);
  vi.restoreAllMocks();
});

test("GET combines both classification lists without exposing unrelated private response fields", async () => {
  const url = "https://cdn.discordapp.com/attachments/1/2/example.png?ex=123";
  const file = { id: "2", filename: "example.png", url, proxy_url: "https://example.invalid/track", private: "discard" };
  const video = { id: "3", filename: "clip.WEBM", url: "https://media.discordapp.net/attachments/1/3/clip.WEBM" };
  const first = { id: "4", type: "message", content: "Map", author: { id: "999" }, attachments: [
    file, video, { ...file, filename: "file.svg" }, { ...file, filename: "file.mp3" }, { ...file, filename: "file.png?x" },
    { ...file, url: "https://cdn.discordapp.com.evil.invalid/image.png" }, { ...file, url: "javascript:alert(1)" },
    { ...file, url: "https://user@cdn.discordapp.com/image.png" }, { ...file, url: "http://cdn.discordapp.com/image.png" },
  ] };
  const guildId = idFromTimestamp(now);
  const standing = await fetch({
    ...response, username: "private", token: "discard", account_standing: { state: 200, private: "discard" },
    classifications: [{ ...violation, flagged_content: [first, { ...first, content: "another message" }], explainer_link: "https://example.invalid/",
      actions: [{ ...violation.actions[0], private: "discard" }], appeal_status: { status: 1, user_input: "discard" } }],
    guild_classifications: [{ id: guildId, description: "server spam", actions: [], guild_metadata: { name: "Server", member_type: 2, id: "discard" },
      explainer_link: "https://discord.com/guidelines", private: "discard" }],
  });
  expect(native.request.mock.calls).toEqual([["GET", "/safety-hub/@me", null, undefined]]);
  expect(standing).toEqual({
    state: 200, is_appeal_eligible: true, is_dsa_eligible: true, appeal_eligibility: [], manual_review_decided_underage: false,
    violations: [
      { id: guildId, description: "server spam", actions: [], guild_metadata: { name: "Server", member_type: 2 }, explainer_link: "https://discord.com/guidelines" },
      { ...violation, appeal_status: { status: 1 }, flagged_content: [{ id: "4", content: "Map", attachments: [{ id: "2", filename: "example.png", url }, video] }] },
    ],
  });
  expect(useUserStore.getState().users.has("999")).toBe(false);
});

test("empty or non-message evidence cannot cause a later flagged message to surface", async () => {
  const second = { id: "456", type: "message", content: "later", attachments: [] };
  for (const first of [{ ...second, type: "profile" }, { ...second, content: "", attachments: [{ id: "7", filename: "unrelated.txt" }] }]) {
    const result = await fetch({ ...response, classifications: [{ ...violation, flagged_content: [first, second] }] });
    expect(result.violations[0].flagged_content).toBeUndefined();
  }
});

test("ambiguous or malformed standing data cannot grant submission rights or look all good", async () => {
  for (const body of [null, {}, { ...response, account_standing: { state: 201 } }, { ...response, is_appeal_eligible: "true" },
    { ...response, guild_classifications: [violation] }, { ...response, classifications: [{ ...violation, id: "../1" }] },
    { ...response, classifications: [{ ...violation, appeal_status: {} }] }, { ...response, classifications: [{ ...violation, is_coppa: 0 }] },
    { ...response, classifications: [{ ...violation, appeal_ingestion_type: "2" }] }]) {
    await expect(fetch(body)).rejects.toThrow("Invalid account standing response");
  }
});

test("appeal timing is based on the snowflake, not sanction expiry; age decisions take priority", async () => {
  const standing = await fetch();
  const boundary = { ...violation, id: idFromTimestamp(now - 182 * day), max_expiration_time: new Date(now - day).toISOString() };
  expect(appealRoute(standing, boundary, now)).toBe("appeal");
  expect(appealRoute(standing, boundary, now + 1)).toBe("expired");
  const oldCoppa = { ...boundary, is_coppa: true };
  expect(appealRoute({ ...standing, appeal_eligibility: [3] }, oldCoppa, now + 1)).toBe("appeal");
  expect(appealRoute({ ...standing, appeal_eligibility: [3] }, boundary, now + 1)).toBe("expired");
  const pending = { ...oldCoppa, appeal_status: { status: 1 } };
  expect(appealRoute(standing, pending, now + 1)).toBe("appealed");
  const global = { ...standing, appeal_eligibility: [4] };
  expect(appealRoute(global, pending, now + 1)).toBe("age");
  expect(appealRoute({ ...global, manual_review_decided_underage: true }, pending, now + 1)).toBe("underage");
});

test("speed bump eligibility never authorizes webform, age, developer, pending or expired PUTs", async () => {
  for (const extra of [{ is_coppa: true }, { is_developer_classification: true }, { appeal_ingestion_type: 0 }, { appeal_ingestion_type: 1 },
    { appeal_ingestion_type: 99 }, { appeal_status: { status: 2 } }, { id: idFromTimestamp(now - 183 * day) }]) {
    const row = { ...violation, ...extra };
    const standing = await fetch({ ...response, classifications: [row] });
    if (!("appeal_status" in extra) && row.id === id) expect(appealRoute(standing, row)).toBe("appeal");
    await expect(requestReview(standing, row.id, 0, "")).rejects.toThrow();
  }
  const external = await fetch({ ...response, is_appeal_eligible: false, appeal_eligibility: [2] });
  expect(appealRoute(external, violation)).toBe("external");
  await expect(requestReview(external, id, 0, "")).rejects.toThrow();
  expect(native.request.mock.calls.every(([method]) => method === "GET")).toBe(true);
});

test("only known snapshots, IDs and signals can submit; only DSA can include a reason", async () => {
  const restricted = await fetch({ ...response, is_dsa_eligible: false });
  await expect(requestReview(restricted, id, 3, "details")).rejects.toThrow();
  const standing = await fetch();
  await expect(requestReview({ ...standing }, id, 0, "")).rejects.toThrow();
  await expect(requestReview(standing, "123", 0, "")).rejects.toThrow();
  await expect(requestReview(standing, id, 3, "x".repeat(1025))).rejects.toThrow();
  for (const signal of [-1, 4, 1.5, NaN, "1"]) await expect(requestReview(standing, id, signal as AppealSignal, "")).rejects.toThrow();
  expect(native.request).toHaveBeenCalledTimes(2);
  const input = "x".repeat(1024);
  native.request.mockResolvedValueOnce(success);
  await requestReview(standing, id, 0, input);
  expect(native.request).toHaveBeenLastCalledWith("PUT", path, null, { signal: 0, user_input: input });
});

test("duplicate reviews are blocked across snapshots both in flight and after acceptance", async () => {
  const first = await fetch();
  const second = await fetch();
  native.request.mockResolvedValueOnce(success);
  const pending = requestReview(first, id, 1, "");
  await expect(requestReview(second, id, 1, "")).rejects.toMatchObject({ name: "InvalidStateError" });
  await pending;
  await expect(requestReview(first, id, 1, "")).rejects.toMatchObject({ name: "InvalidStateError" });
  expect(native.request.mock.calls.filter(([method]) => method === "PUT")).toEqual([["PUT", path, null, { signal: 1, user_input: "" }]]);
});

test("a rejected review exposes only the deflection code, and permits a deliberate retry", async () => {
  const standing = await fetch();
  native.request.mockResolvedValueOnce({ status: 400, body: { code: 522001, message: "private", errors: { contents: "secret" } } });
  const failure = await requestReview(standing, id, 3, "details").catch((error: unknown) => error);
  expect(failure).toMatchObject({ code: 522001, message: "HTTP 400" });
  expect(JSON.stringify(failure)).not.toMatch(/secret|private/);
  native.request.mockResolvedValueOnce(success);
  await requestReview(standing, id, 3, "details");
  expect(native.request).toHaveBeenLastCalledWith("PUT", path, null, { signal: 3, user_input: "details" });
});

test("captcha proof travels in options only and cannot replay after an account rotation", async () => {
  const standing = await fetch();
  native.request.mockResolvedValueOnce(challenge);
  native.requestWithOptions.mockResolvedValueOnce(success);
  const attempt = requestReview(standing, id, 2, "details");
  (await prompt()).onSolved(solution);
  await attempt;
  expect(native.requestWithOptions.mock.calls).toEqual([["PUT", path, null, { signal: 2, user_input: "details" }, { captcha: solution }]]);

  popup.current = null;
  native.request.mockResolvedValueOnce(challenge);
  const pending = expect(fetchAccountStanding()).rejects.toMatchObject({ name: "AbortError" });
  const dialog = await prompt();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "session" });
  dialog.onSolved(solution);
  await pending;
  expect(native.requestWithOptions).toHaveBeenCalledOnce();
});

test("an appeal that expires while solving a challenge cannot be replayed", async () => {
  const standing = await fetch();
  native.request.mockResolvedValueOnce(challenge);
  const rejected = expect(requestReview(standing, id, 2, "")).rejects.toThrow();
  const dialog = await prompt();
  vi.spyOn(Date, "now").mockReturnValue(now + 182 * day);
  dialog.onSolved(solution);
  await rejected;
  expect(native.requestWithOptions).not.toHaveBeenCalled();
});

test.each(["account", "auth", "gateway"])("a changed %s revokes old responses, snapshots and submissions", async (change) => {
  const standing: AccountStanding = await fetch();
  const stale = fetch();
  native.request.mockResolvedValueOnce(success);
  const review = requestReview(standing, id, 2, "");
  if (change === "account") useUserStore.setState({ currentUserId: "234" });
  if (change === "auth") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "session" });
  if (change === "gateway") { emit("CONNECTION_CLOSED", null); emit("CONNECTION_OPEN", null); }
  await expect(stale).rejects.toMatchObject({ name: "AbortError" });
  await expect(review).rejects.toMatchObject({ name: "AbortError" });
  await expect(requestReview(standing, id, 2, "")).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request).toHaveBeenCalledTimes(3);
});

test("no request is made outside an authenticated session", async () => {
  emit("AUTH_SESSION_CHANGE", {});
  await expect(fetchAccountStanding()).rejects.toMatchObject({ name: "AbortError" });
  emit("LOGOUT", null);
  await expect(fetchAccountStanding()).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request).not.toHaveBeenCalled();
});
