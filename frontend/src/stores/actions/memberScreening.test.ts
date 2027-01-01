import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ME, U } from "@/platform/mock/fixtures/users";
import { emit } from "../dispatcher";
import { getMember } from "../member";
import { acknowledgeApproval, changeApplication, fetchScreening, loadApplicationGuilds, recordInviteRequest, refreshReapplication, submitScreening, useScreeningStore, validResponse, type ScreeningForm } from "./memberScreening";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const guild_id = "123456789012345678";
const member = { user_id: ME.id, pending: true, roles: [], joined_at: null };
const guilds = [{ id: guild_id, name: "Community", owner_id: U.nova.id, members: [member], verification_level: 1 }];
const request = { guild_id, user_id: ME.id, application_status: "SUBMITTED" };
const form: ScreeningForm = {
  version: "2026-03-05T00:00:00Z",
  form_fields: [
    { field_type: "TERMS", required: true, label: "Rules", values: ["Be kind"], response: true },
    { field_type: "MULTIPLE_CHOICE", required: true, label: "Language", choices: ["Go", "TypeScript"], response: 0 },
  ],
};

beforeEach(() => {
  service.request.mockReset();
  emit("READY", { user: ME, guilds });
});
afterEach(() => emit("LOGOUT", {}));

test("GET cannot preselect consent and an unanswered form cannot be submitted", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: { ...form, description: "About us" } });
  const loaded = await fetchScreening(guild_id, ME.id);
  expect(loaded.form_fields[0].response).toBeUndefined();
  await expect(submitScreening(guild_id, ME.id, loaded)).rejects.toThrow();
  expect(service.request.mock.calls).toEqual([["GET", `/guilds/${guild_id}/member-verification`, { with_guild: ["false"] }, undefined]]);
  service.request.mockResolvedValueOnce({ status: 200, body: request });
  await submitScreening(guild_id, ME.id, { ...loaded, form_fields: form.form_fields });
  expect(service.request.mock.calls[1]).toEqual(["PUT", `/guilds/${guild_id}/requests/@me`, null, form]);
  await expect(submitScreening(guild_id, ME.id, form)).rejects.toThrow();
  expect(getMember(guild_id, ME.id)?.pending).toBe(true);
});

test.each([
  { level: 0, email: null, verified: false },
  { level: 1, email: "waiting@example.invalid", verified: false },
  { level: 4, email: "confirmed@example.invalid", verified: true },
])("level $level never submits accepted rules in place of an account check", async ({ level, email, verified }) => {
  emit("READY", { user: { ...ME, email, phone: null, verified }, guilds: [{ ...guilds[0], verification_level: level }] });
  const rules = { ...form, form_fields: form.form_fields.slice(0, 1) };
  service.request.mockResolvedValueOnce({ status: 200, body: rules });
  const loaded = await fetchScreening(guild_id, ME.id);
  expect(loaded.form_fields[0].response).toBeUndefined();
  await expect(submitScreening(guild_id, ME.id, rules)).rejects.toThrow();
  expect(service.request.mock.calls.map(([method]) => method)).toEqual(["GET"]);
  emit("USER_UPDATE", { id: ME.id, phone: "+12025550141" });
  service.request.mockResolvedValueOnce({ status: 200, body: request });
  await submitScreening(guild_id, ME.id, rules);
  expect(useScreeningStore.getState().requests.get(guild_id)?.state).toBe("SUBMITTED");
  expect(getMember(guild_id, ME.id)?.pending).toBe(true);
});

test("invalid answers never count as consent or a supported required answer", () => {
  const [terms, choice] = form.form_fields;
  for (const response of [false, 1, "true"]) expect(validResponse({ ...terms, response })).toBe(false);
  for (const response of [-1, 0.1, 2, "0"]) expect(validResponse({ ...choice, response })).toBe(false);
  for (const response of ["  ", "x".repeat(151)]) expect(validResponse({ ...terms, field_type: "TEXT_INPUT", response })).toBe(false);
  expect(validResponse({ ...terms, field_type: "PARAGRAPH", response: "x".repeat(1001) })).toBe(false);
  expect(validResponse({ ...terms, field_type: "VERIFICATION" })).toBe(false);
});

test("a rejection from the gateway wins over a late approval and survives channel changes", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: { ...request, application_status: "APPROVED" } });
  const pending = submitScreening(guild_id, ME.id, form);
  emit("GUILD_JOIN_REQUEST_UPDATE", { guild_id, request: { ...request, application_status: "REJECTED", rejection_reason: "No openings" } });
  await pending;
  expect(useScreeningStore.getState().requests.get(guild_id)).toEqual({ state: "REJECTED", reason: "No openings" });
  expect(getMember(guild_id, ME.id)?.pending).toBe(true);
});

test("a new session ignores old submissions and tracks only its own READY requests", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: request });
  const pending = submitScreening(guild_id, ME.id, form);
  emit("READY", { user: U.nova, guilds, guild_join_requests: [request] });
  await expect(pending).rejects.toThrow();
  expect(useScreeningStore.getState().requests.has(guild_id)).toBe(false);
  emit("READY", { user: ME, guilds, guild_join_requests: [request] });
  await expect(submitScreening(guild_id, ME.id, form)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(1);
});

const rejected = { ...request, join_request_id: "31", application_status: "REJECTED" };
const outside = { id: guild_id, name: "Study", icon: null, features: ["MEMBER_VERIFICATION_MANUAL_APPROVAL"] };

test("reapplying as a pending member removes only the old application", async () => {
  emit("GUILD_JOIN_REQUEST_CREATE", { guild_id, request: rejected });
  const { requests } = useScreeningStore.getState();
  const old = requests.get(guild_id);
  assert(old);
  service.request.mockResolvedValueOnce({ status: 500, body: { message: "Failed" } });
  await expect(changeApplication(guild_id, ME.id, old, "reapply")).rejects.toThrow("Failed");
  expect(requests.get(guild_id)).toBe(old);
  service.request.mockResolvedValueOnce({ status: 204, body: null });
  const pending = changeApplication(guild_id, ME.id, old, "reapply");
  await expect(changeApplication(guild_id, ME.id, old, "withdraw")).rejects.toThrow();
  expect(await pending).toBe(true);
  expect(service.request.mock.calls.map(([method]) => method)).toEqual(["DELETE", "DELETE"]);
  expect(requests.has(guild_id)).toBe(false);
  expect(getMember(guild_id, ME.id)?.pending).toBe(true);
});

test("reapplying outside a server requires open applications and keeps late events from replacing the new form", async () => {
  emit("READY", { user: ME, guilds: [], guild_join_requests: [rejected] });
  const { requests } = useScreeningStore.getState();
  const old = requests.get(guild_id);
  assert(old);
  await expect(changeApplication(guild_id, ME.id, old, "reapply")).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 200, body: [outside] });
  await loadApplicationGuilds();
  const next = { ...request, join_request_id: "32", application_status: "STARTED" };
  service.request.mockResolvedValueOnce({ status: 200, body: next });
  expect(await changeApplication(guild_id, ME.id, old, "reapply")).toBe(true);
  expect(service.request.mock.calls[1]).toEqual(["POST", `/guilds/${guild_id}/requests/@me`, null, undefined]);
  emit("GUILD_JOIN_REQUEST_DELETE", { guild_id, user_id: ME.id, id: "31" });
  emit("GUILD_JOIN_REQUEST_UPDATE", { guild_id, request: rejected });
  emit("GUILD_JOIN_REQUEST_DELETE", { guild_id, user_id: U.nova.id, id: "32" });
  expect(requests.get(guild_id)).toMatchObject({ state: "STARTED", id: "32" });
  await expect(changeApplication(guild_id, ME.id, old, "withdraw")).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 200, body: { ...form, guild: outside } });
  const loaded = await fetchScreening(guild_id, ME.id);
  expect(loaded.form_fields[0].response).toBeUndefined();
  service.request.mockResolvedValueOnce({ status: 200, body: { ...next, application_status: "APPROVED" } });
  await submitScreening(guild_id, ME.id, form);
  const approved = requests.get(guild_id);
  assert(approved);
  expect(approved.state).toBe("APPROVED");
  expect(getMember(guild_id, ME.id)).toBeUndefined();
  await acknowledgeApproval(guild_id, approved);
  expect(requests.get(guild_id)).toBe(approved);
});

test("the verification form can revoke a stale invite's reapply option", async () => {
  emit("READY", { user: ME, guilds: [] });
  recordInviteRequest(outside, "study", rejected);
  const state = useScreeningStore.getState();
  const old = state.requests.get(guild_id);
  assert(old);
  service.request.mockResolvedValueOnce({ status: 200, body: { guild: { ...outside, features: [] } } });
  await refreshReapplication(guild_id, old);
  expect(service.request.mock.calls[0][2]).toEqual({ with_guild: ["true"], invite_code: ["study"] });
  await expect(changeApplication(guild_id, ME.id, old, "reapply")).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(1);
  service.request.mockResolvedValueOnce({ status: 200, body: { guild: outside } });
  const pending = refreshReapplication(guild_id, old);
  emit("GUILD_JOIN_REQUEST_CREATE", { guild_id, request: { ...rejected, join_request_id: "32" } });
  await expect(pending).rejects.toThrow();
  expect(state.guilds.get(guild_id)?.features).toEqual([]);
});

test("approval is acknowledged only after membership, even when it arrives before the member update", async () => {
  const approval = { ...rejected, application_status: "APPROVED" };
  emit("GUILD_JOIN_REQUEST_UPDATE", { guild_id, request: approval });
  const { requests } = useScreeningStore.getState();
  const approved = requests.get(guild_id);
  assert(approved);
  await acknowledgeApproval(guild_id, approved);
  await expect(changeApplication(guild_id, ME.id, approved, "withdraw")).rejects.toThrow();
  expect(getMember(guild_id, ME.id)?.pending).toBe(true);
  expect(service.request).not.toHaveBeenCalled();
  emit("GUILD_MEMBER_UPDATE", { ...member, guild_id, pending: false });
  expect(requests.get(guild_id)).toBe(approved);
  service.request.mockResolvedValueOnce({ status: 204, body: null });
  await acknowledgeApproval(guild_id, approved);
  await acknowledgeApproval(guild_id, approved);
  expect(service.request.mock.calls).toEqual([["POST", `/guilds/${guild_id}/requests/31/ack`, null, undefined]]);
  expect(requests.has(guild_id)).toBe(false);
  emit("GUILD_JOIN_REQUEST_UPDATE", { guild_id, request: { ...approval, last_seen: "2026-03-05T00:00:00Z" } });
  expect(requests.has(guild_id)).toBe(false);
});

test("an echoed start keeps the form open and a late submission for an older request cannot close it", async () => {
  const started = { ...request, join_request_id: "41", application_status: "STARTED" };
  emit("READY", { user: ME, guilds: [], guild_join_requests: [started] });
  service.request.mockResolvedValueOnce({ status: 200, body: { ...form, guild: outside } });
  const loading = fetchScreening(guild_id, ME.id);
  emit("GUILD_JOIN_REQUEST_UPDATE", { guild_id, request: started });
  expect((await loading).version).toBe(form.version);
  service.request.mockResolvedValueOnce({ status: 200, body: { ...request, join_request_id: "40" } });
  await expect(submitScreening(guild_id, ME.id, form)).rejects.toThrow();
  expect(useScreeningStore.getState().requests.get(guild_id)).toMatchObject({ state: "STARTED", id: "41" });
  service.request.mockResolvedValueOnce({ status: 200, body: { ...request, join_request_id: "41" } });
  const pending = submitScreening(guild_id, ME.id, form);
  emit("GUILD_JOIN_REQUEST_UPDATE", { guild_id, request: started });
  await pending;
  expect(useScreeningStore.getState().requests.get(guild_id)).toMatchObject({ state: "SUBMITTED", id: "41" });
});

test("a submission echoed before the HTTP response shows one pending notice until the decision", async () => {
  emit("READY", { user: ME, guilds: [] });
  recordInviteRequest(outside, "study", { ...request, join_request_id: "41", application_status: "STARTED" });
  const submitted = { ...request, join_request_id: "41" };
  service.request.mockResolvedValueOnce({ status: 200, body: submitted });
  const pending = submitScreening(guild_id, ME.id, form);
  emit("GUILD_JOIN_REQUEST_UPDATE", { guild_id, request: submitted });
  await pending;
  expect(useScreeningStore.getState().coachmark).toBe(guild_id);
  emit("GUILD_JOIN_REQUEST_UPDATE", { guild_id, request: { ...rejected, join_request_id: "41" } });
  expect(useScreeningStore.getState().coachmark).toBeNull();
});

test("a stale application list cannot supply another account's server or reopen closed applications", async () => {
  emit("READY", { user: ME, guilds: [], guild_join_requests: [rejected] });
  service.request.mockResolvedValueOnce({ status: 200, body: [outside] });
  const pending = loadApplicationGuilds();
  emit("READY", { user: U.nova, guilds: [], guild_join_requests: [{ ...rejected, user_id: U.nova.id }] });
  await pending;
  const current = useScreeningStore.getState();
  expect(current.guilds.has(guild_id)).toBe(false);
  service.request.mockResolvedValueOnce({ status: 200, body: [{ ...outside, features: [] }] });
  await loadApplicationGuilds();
  const old = current.requests.get(guild_id);
  assert(old);
  await expect(changeApplication(guild_id, U.nova.id, old, "reapply")).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 204, body: null });
  const withdrawal = changeApplication(guild_id, U.nova.id, old, "withdraw");
  emit("GUILD_JOIN_REQUEST_CREATE", { guild_id, request: { ...request, join_request_id: "33", user_id: U.nova.id } });
  expect(await withdrawal).toBe(false);
  expect(current.requests.get(guild_id)?.state).toBe("SUBMITTED");
});

test("permission errors, another applicant and an empty response never clear pending membership", async () => {
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  await expect(submitScreening(guild_id, ME.id, form)).rejects.toThrow("Denied");
  service.request.mockResolvedValueOnce({ status: 200, body: { ...request, user_id: U.nova.id } });
  await expect(submitScreening(guild_id, ME.id, form)).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 204, body: null });
  await submitScreening(guild_id, ME.id, form);
  expect(getMember(guild_id, ME.id)?.pending).toBe(true);
  emit("GUILD_MEMBER_UPDATE", { ...member, guild_id, pending: false });
  await expect(submitScreening(guild_id, ME.id, form)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(3);
});

test("an application with questions doesn't wait for a verified email", async () => {
  emit("READY", { user: { ...ME, email: "waiting@example.invalid", phone: null, verified: false }, guilds });
  service.request.mockResolvedValueOnce({ status: 200, body: request });
  await submitScreening(guild_id, ME.id, form);
  expect(useScreeningStore.getState().requests.get(guild_id)?.state).toBe("SUBMITTED");
});
