import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { emit } from "@/stores/dispatcher";
import { completedOnboarding, onboardingRequired, skipEmptyOnboarding } from "@/stores/guildOnboarding";
import { getMember } from "@/stores/member";
import { finishWelcome, newcomerPrompts } from "./onboarding";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));
const id = "123456789012345678";
const question = { id: "10", type: 0, required: true, single_select: true, in_onboarding: true, title: "Which language?",
  options: [{ id: "11", title: "English" }, { id: "12", title: "Spanish" }] };
const data = { guild_id: id, enabled: true, responses: ["11", "21"], prompts: [question,
  { ...question, id: "20", in_onboarding: false, options: [{ id: "21", title: "Profile" }] },
  { ...question, id: "30", disabled: true, options: [{ id: "31", title: "Staff" }] }] };
const welcome = newcomerPrompts(id, data);
const answers = new Set(["12"]);
const rules = { version: "v1", form_fields: [{ field_type: "TERMS", required: true, label: "Rules", values: ["Be kind"] }] };
const update = (patch: object) => emit("GUILD_MEMBER_UPDATE", { guild_id: id, user: { id: ME.id }, ...patch });
let controller: AbortController;
function session() { return privatePanelSession(() => !controller.signal.aborted); }

beforeEach(() => {
  controller = new AbortController();
  service.request.mockReset().mockResolvedValue({ status: 200, body: data });
  emit("READY", { user: ME, session_id: "desktop", auth_session_id_hash: "session", guilds: [{ id,
    features: ["COMMUNITY", "GUILD_ONBOARDING", "MEMBER_VERIFICATION_GATE_ENABLED"],
    members: [{ user_id: ME.id, flags: 8, roles: [], joined_at: "2025-01-01T00:00:00Z" }] }] });
});
afterEach(() => emit("LOGOUT", {}));

test("first join posts only displayed answers once, and an HTTP response never grants completion", async () => {
  const submit = () => finishWelcome(session(), welcome, answers, undefined, controller.signal);
  await Promise.all([submit(), submit()]);
  await submit();
  expect(service.request.mock.calls.map(([method]) => method)).toEqual(["GET", "POST"]);
  expect(service.request.mock.calls[1]).toEqual(["POST", `/guilds/${id}/onboarding-responses`, null, {
    onboarding_responses: ["12"], onboarding_prompts_seen: { 10: expect.any(Number) },
    onboarding_responses_seen: { 11: expect.any(Number), 12: expect.any(Number) },
  }]);
  expect(getMember(id, ME.id)?.flags).toBe(8);
  expect(onboardingRequired(id)).toBe(true);
  update({ flags: 10 });
  expect(completedOnboarding(id)).toBe(true);
  await expect(submit()).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(2);
});

test.each([[], ["12", "21"], ["11", "12"]].map((options) => ({ options })))("invalid selection $options never agrees to rules", async ({ options }) => {
  update({ pending: true });
  await expect(finishWelcome(session(), welcome, new Set(options), rules, controller.signal)).rejects.toThrow();
  expect(service.request.mock.calls.map(([method]) => method)).toEqual(["GET"]);
});

test("changed roles, changed rules or failed consent require a fresh review before any completion", async () => {
  update({ pending: true });
  const submit = () => finishWelcome(session(), welcome, answers, rules, controller.signal);
  service.request.mockResolvedValueOnce({ status: 200, body: { ...data, prompts: [{ ...question, options: question.options.map((o) => ({ ...o, role_ids: ["44"] })) }] } });
  await expect(submit()).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 200, body: data }).mockResolvedValueOnce({ status: 200, body: { ...rules, version: "v2" } });
  await expect(submit()).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 200, body: data }).mockResolvedValueOnce({ status: 200, body: rules }).mockResolvedValueOnce({ status: 403, body: {} });
  await expect(submit()).rejects.toThrow();
  expect(service.request.mock.calls.map(([method]) => method)).toEqual(["GET", "GET", "GET", "GET", "GET", "PUT"]);
  expect(getMember(id, ME.id)?.pending).toBe(true);
});

test("the final consent checks both versions and waits for membership before POST", async () => {
  update({ pending: true });
  service.request.mockResolvedValueOnce({ status: 200, body: data }).mockResolvedValueOnce({ status: 200, body: rules })
    .mockResolvedValueOnce({ status: 204, body: null });
  const pending = finishWelcome(session(), welcome, answers, rules, controller.signal);
  await vi.waitFor(() => expect(service.request).toHaveBeenCalledTimes(3));
  expect(service.request.mock.calls[2]).toEqual(["PUT", `/guilds/${id}/requests/@me`, null,
    { version: "v1", form_fields: [{ ...rules.form_fields[0], response: true }] }]);
  expect(getMember(id, ME.id)?.pending).toBe(true);
  update({ pending: false });
  await pending;
  expect(service.request.mock.calls.map(([method]) => method)).toEqual(["GET", "GET", "PUT", "GET", "POST"]);
});

test.each(["leave", "logout", "close", "completed"])("recheck aborts after %s", async (event) => {
  const pending = finishWelcome(session(), welcome, answers, undefined, controller.signal);
  if (event === "close") controller.abort();
  if (event === "logout") emit("LOGOUT", {});
  if (event === "leave") emit("GUILD_DELETE", { id });
  if (event === "completed") update({ flags: 10 });
  await expect(pending).rejects.toThrow();
  expect(service.request.mock.calls.map(([method]) => method)).toEqual(["GET"]);
});

test("empty onboarding cannot unlock a member gated by Discord since the 2023 cutoff", () => {
  expect(skipEmptyOnboarding(id)).toBe(false);
  expect(onboardingRequired(id)).toBe(true);
  update({ joined_at: "2021-01-01T00:00:00Z" });
  expect(skipEmptyOnboarding(id)).toBe(true);
  expect(onboardingRequired(id)).toBe(false);
});
