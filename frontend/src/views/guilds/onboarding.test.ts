import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME } from "@/platform/mock/fixtures/users";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { emit } from "@/stores/dispatcher";
import { completedOnboarding, onboardingProgress, onboardingRequired, saveOnboardingProgress, skipEmptyOnboarding } from "@/stores/guildOnboarding";
import { finishWelcome, newcomerPrompts, restoreProgress } from "./onboarding";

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
  ready();
});
function ready() {
  emit("READY", { user: ME, session_id: "desktop", auth_session_id_hash: "session", guilds: [{ id,
    features: ["COMMUNITY", "GUILD_ONBOARDING", "MEMBER_VERIFICATION_GATE_ENABLED"],
    members: [{ user_id: ME.id, flags: 8, roles: [], joined_at: "2025-01-01T00:00:00Z" }] }] });
}
afterEach(() => emit("LOGOUT", {}));

const methods = () => service.request.mock.calls.map(([method]) => method);

test("first join posts only displayed answers once, and an HTTP response never grants completion", async () => {
  const submit = () => finishWelcome(session(), welcome, answers, null);
  await Promise.all([submit(), submit()]);
  await submit();
  expect(service.request.mock.calls).toEqual([["POST", `/guilds/${id}/onboarding-responses`, null, {
    onboarding_responses: ["12"], onboarding_prompts_seen: { 10: expect.any(Number) },
    onboarding_responses_seen: { 11: expect.any(Number), 12: expect.any(Number) },
  }]]);
  expect(onboardingRequired(id)).toBe(true);
  update({ flags: 10 });
  expect(completedOnboarding(id)).toBe(true);
  await expect(submit()).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(1);
});

test.each([[], ["12", "21"], ["11", "12"]].map((options) => ({ options })))("invalid selection $options never agrees to rules", async ({ options }) => {
  update({ pending: true });
  await expect(finishWelcome(session(), welcome, new Set(options), rules)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("rules are accepted before the answers, and a failed submission can be sent again", async () => {
  update({ pending: true });
  const submit = () => finishWelcome(session(), welcome, answers, rules);
  service.request.mockResolvedValueOnce({ status: 403, body: {} });
  await expect(submit()).rejects.toThrow();
  expect(methods()).toEqual(["PUT"]);
  service.request.mockResolvedValueOnce({ status: 204, body: null }).mockResolvedValueOnce({ status: 500, body: {} });
  await expect(submit()).rejects.toThrow();
  expect(service.request.mock.calls[1]).toEqual(["PUT", `/guilds/${id}/requests/@me`, null,
    { version: "v1", form_fields: [{ ...rules.form_fields[0], response: true }] }]);
  update({ pending: false });
  await submit();
  expect(methods()).toEqual(["PUT", "PUT", "POST", "POST"]);
});

test.each(["leave", "logout", "close", "completed"])("nothing is sent after %s", async (event) => {
  const current = session();
  if (event === "close") controller.abort();
  if (event === "logout") emit("LOGOUT", {});
  if (event === "leave") emit("GUILD_DELETE", { id });
  if (event === "completed") update({ flags: 10 });
  await expect(finishWelcome(current, welcome, answers, null)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("step and answers survive a reconnect, and end with the membership, the account or completion", () => {
  const progress = { step: 1, answers: ["12"] };
  saveOnboardingProgress(id, progress);
  ready();
  expect(onboardingProgress(id)).toEqual(progress);
  emit("GUILD_DELETE", { id });
  expect(onboardingProgress(id).step).toBe("cover");
  ready();
  saveOnboardingProgress(id, progress);
  update({ flags: 10 });
  expect(onboardingProgress(id).step).toBe("cover");
  ready();
  saveOnboardingProgress(id, progress);
  emit("LOGOUT", {});
  expect(onboardingProgress(id).step).toBe("cover");
});

test("returning never repeats answered questions or skips a required one", () => {
  const second = { ...question, id: "40", required: false, options: [{ id: "41", title: "News" }] };
  const both = { prompts: [question, second], connections: [] };
  expect(restoreProgress({ step: "rules", answers: ["12"] }, both, true)).toEqual({ step: "rules", answers: ["12"] });
  expect(restoreProgress({ step: 1, answers: ["12"] }, both, true)).toEqual({ step: 1, answers: ["12"] });
  expect(restoreProgress({ step: "rules", answers: ["99", "41"] }, both, true)).toEqual({ step: 0, answers: ["41"] });
  expect(restoreProgress({ step: "rules", answers: [] }, { prompts: [], connections: [] }, true).step).toBe("rules");
});

test("only disabled onboarding is skipped", () => {
  expect(newcomerPrompts(id, { ...data, enabled: false }).enabled).toBe(false);
  skipEmptyOnboarding(id);
  expect(onboardingRequired(id)).toBe(false);
});
