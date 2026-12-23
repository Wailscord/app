import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "../dispatcher";
import { privatePanelSession } from "./privatePanelSession";
import { invitedSchool, lookupStudentHub, studentHubError } from "./studentHubs";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn(), resolveInvite: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));

const path = "/guilds/automations/email-domain-lookup";
const email = "student@school.test";
const first = { id: "100000000000000011", name: "North College" };
const second = { id: "100000000000000012", name: "South College" };
const send = { email, allow_multiple_guilds: true, use_verification_code: true };
const direct = { has_matching_guild: true, guild_id: first.id };
const ok = (body: unknown) => ({ status: 200, body });
let mounted: boolean;
function lookup(address = email) {
  return lookupStudentHub(privatePanelSession(() => mounted), address);
}
function ready(id = "100000000000000001") {
  emit("READY", { user: { id, username: "current" }, auth_session_id_hash: "hash", guilds: [], session_id: "hubs" });
}

beforeEach(() => { mounted = true; ready(); });
afterEach(() => { emit("LOGOUT", null); vi.useRealTimers(); vi.resetAllMocks(); });

const invite = { code: "school-link", guild: { ...second, features: ["HUB"] }, approximate_member_count: 118 };
const landingPage = "884924873015689226";

test("the invited school is shown before any write, even if an address matches several schools", async () => {
  const panel = privatePanelSession(() => mounted);
  native.resolveInvite.mockResolvedValueOnce(ok(invite));
  const school = await invitedSchool(panel, second.id, invite.code);
  expect(school).toMatchObject({ ...second, count: 118 });
  expect(native.request).not.toHaveBeenCalled();
  native.request.mockResolvedValueOnce(ok({ has_matching_guild: true })).mockResolvedValueOnce(ok({ guild: second }));
  const step = await lookupStudentHub(panel, email, school);
  if (step.kind !== "pin") throw new Error("Missing targeted verification");
  expect(await step.verify("012345")).toBe(second.id);
  expect(native.request.mock.calls).toEqual([
    ["POST", path, null, { ...send, guild_id: second.id }],
    ["POST", `${path}/verify-code`, null, { email, guild_id: second.id, code: "012345" }],
  ]);
});

test("the directory landing page never targets a school on its own", async () => {
  const panel = privatePanelSession(() => mounted);
  native.resolveInvite.mockResolvedValueOnce(ok({ ...invite, guild: { id: landingPage } }));
  const school = await invitedSchool(panel, landingPage, invite.code);
  native.request.mockResolvedValueOnce(ok({ guilds_info: [first, second] }));
  expect(await lookupStudentHub(panel, email, school)).toMatchObject({ kind: "select" });
  expect(native.request).toHaveBeenCalledExactlyOnceWith("POST", path, null, send);
});

test.each([
  { code: "other" }, { guild: { ...first, features: ["HUB"] } }, { guild: { ...second, features: ["COMMUNITY"] } },
  { expires_at: "2000-01-01T00:00:00Z" }, { guild_id: first.id }, { target_type: 2 }, { type: 1 }, { guild_scheduled_event: { id: "1" } },
])("reject a different or unusable school before asking for an email: %o", async (overrides) => {
  native.resolveInvite.mockResolvedValueOnce(ok({ ...invite, ...overrides }));
  await expect(invitedSchool(privatePanelSession(() => mounted), second.id, invite.code)).rejects.toMatchObject({ key: "kux01N" });
  expect(native.request).not.toHaveBeenCalled();
});

test("an invite deleted during resolution cannot open the next step", async () => {
  native.resolveInvite.mockResolvedValueOnce(ok(invite));
  const pending = invitedSchool(privatePanelSession(() => mounted), second.id, invite.code);
  mounted = false;
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request).not.toHaveBeenCalled();
});

test("the email challenge cannot silently move an invitation to another school or outlive it", async () => {
  vi.useFakeTimers();
  const panel = privatePanelSession(() => mounted);
  const target = { ...second, expires: Date.now() + 2000 };
  native.request.mockResolvedValueOnce(ok(direct)).mockResolvedValueOnce(ok({ has_matching_guild: false, guilds_info: [first] }))
    .mockResolvedValueOnce(ok({ guilds_info: [first] })).mockResolvedValueOnce(ok({}));
  for (let i = 0; i < 3; i++) await expect(lookupStudentHub(panel, email, target)).rejects.toMatchObject({ key: "u/xsK9" });
  const step = await lookupStudentHub(panel, email, target);
  if (step.kind !== "pin") throw new Error("Missing targeted verification");
  vi.advanceTimersByTime(2000);
  await expect(step.resend()).rejects.toThrow();
  await expect(step.verify("012345")).rejects.toThrow();
  expect(native.request.mock.calls).toEqual(Array(4).fill(["POST", path, null, { ...send, guild_id: second.id }]));
});

test.each([direct, { has_matching_guild: true, guild: first }, { has_matching_guild: true, guilds_info: [first] }])(
  "a direct match needs no second email and keeps leading zeroes in the verification body: %o", async (body) => {
    native.request.mockResolvedValueOnce(ok(body)).mockResolvedValueOnce(ok({ guild: first }));
    const step = await lookup(` ${email} `);
    if (step.kind !== "pin") throw new Error("Expected a code prompt");
    expect(await step.verify(" 012345 ")).toBe(first.id);
    expect(native.request.mock.calls).toEqual([
      ["POST", path, null, send], ["POST", `${path}/verify-code`, null, { email, guild_id: first.id, code: "012345" }],
    ]);
  },
);

test.each([null, {}, { has_matching_guild: true }, { has_matching_guild: true, guilds_info: [first, second] },
  { ...direct, guild: second }, { ...direct, guild_id: "884924873015689226" }, { guilds_info: [{ id: "../guild" }] },
  { guilds_info: [{ name: "Unknown" }, first] }])("an unidentifiable school cannot trigger a follow-up: %o", async (body) => {
  native.request.mockResolvedValueOnce(ok(body));
  await expect(lookup()).rejects.toThrow();
  expect(native.request).toHaveBeenCalledTimes(1);
});

test("only a sole candidate is automatically targeted; a denied second send does not produce a code prompt", async () => {
  const sole = ok({ has_matching_guild: false, guilds_info: [first] });
  native.request.mockResolvedValueOnce(sole).mockResolvedValueOnce(ok({})).mockResolvedValueOnce(sole)
    .mockResolvedValueOnce({ status: 403, body: { message: email } });
  expect(await lookup()).toMatchObject({ kind: "pin" });
  expect(native.request.mock.calls).toEqual([["POST", path, null, send], ["POST", path, null, { ...send, guild_id: first.id }]]);
  await expect(lookup()).rejects.toMatchObject({ status: 403, message: "HTTP 403" });
});

test("a selection only requests that school and resends are explicit, throttled and never queued", async () => {
  vi.useFakeTimers();
  native.request.mockResolvedValueOnce(ok({ has_matching_guild: false, guilds_info: [first, second] })).mockResolvedValue(ok({}));
  const step = await lookup();
  if (step.kind !== "select") throw new Error("Expected a school choice");
  expect(native.request).toHaveBeenCalledTimes(1);
  const pin = await step.schools[1].select();
  await expect(pin.resend()).rejects.toThrow();
  vi.advanceTimersByTime(1000);
  await pin.resend();
  await expect(pin.resend()).rejects.toThrow();
  vi.advanceTimersByTime(1000);
  const target = ["POST", path, null, { ...send, guild_id: second.id }];
  expect(native.request.mock.calls.slice(1)).toEqual([target, target]);
});

test("invalid input stays local and only explicit submission adds a missing school to the waitlist", async () => {
  for (const address of ["", "user@school", "not an email", "x@@school.test"]) await expect(lookup(address)).rejects.toThrow();
  native.request.mockResolvedValueOnce(ok({ has_matching_guild: false, guilds_info: [] })).mockResolvedValueOnce({ status: 204 });
  const step = await lookup();
  if (step.kind !== "waitlist") throw new Error("Expected the waitlist");
  await expect(step.signup("  ")).rejects.toThrow();
  expect(native.request).toHaveBeenCalledTimes(1);
  expect(await step.signup("  West College ")).toBe("West College");
  expect(native.request).toHaveBeenLastCalledWith("POST", "/hub-waitlist/signup", null, { email, school: "West College" });
});

test("verification needs the exact guild, not a bare success or a server-echoed message", async () => {
  native.request.mockResolvedValueOnce(ok(direct));
  const step = await lookup();
  if (step.kind !== "pin") throw new Error("Expected a code prompt");
  await expect(step.verify("  ")).rejects.toThrow();
  expect(native.request).toHaveBeenCalledTimes(1);
  for (const result of [null, { guild_id: first.id }, { guild: {} }, { guild: second }]) {
    native.request.mockResolvedValueOnce(ok(result));
    await expect(step.verify("012345")).rejects.toThrow();
  }
  native.request.mockResolvedValueOnce({ status: 400, body: { message: `${email}: 012345`, email, code: 50035 } });
  const failure = await step.verify("012345").catch((error: unknown) => error);
  expect(failure).toMatchObject({ status: 400, message: "HTTP 400", body: { code: 50035 } });
  expect(studentHubError(failure, "verify")).not.toMatch(/school.test|012345/);
});

test.each(["close", "account", "reauth", "disconnect"])("a late code response on %s cannot navigate or authorize another send", async (cause) => {
  native.request.mockResolvedValueOnce(ok(direct)).mockImplementationOnce(async () => {
    if (cause === "close") mounted = false;
    if (cause === "account") ready("100000000000000002");
    if (cause === "reauth") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "hash" });
    if (cause === "disconnect") emit("CONNECTION_CLOSED", null);
    return ok({ guild: first });
  });
  const step = await lookup();
  if (step.kind !== "pin") throw new Error("Expected a code prompt");
  await expect(step.verify("012345")).rejects.toMatchObject({ name: "AbortError" });
  await expect(step.resend()).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request).toHaveBeenCalledTimes(2);
});

test("replacing a login while finding a sole match prevents the targeted send", async () => {
  native.request.mockImplementationOnce(async () => {
    ready();
    return ok({ has_matching_guild: false, guilds_info: [first] });
  });
  await expect(lookup()).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request).toHaveBeenCalledTimes(1);
});
