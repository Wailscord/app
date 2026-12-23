import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME, U } from "@/platform/mock/fixtures/users";
import { Permissions as P } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { loadOnboardingEditor, onboardingEditorSession, saveOnboardingEditor, updateOnboarding, type OnboardingDraft } from "./serverOnboarding";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
const id = "716803198156800000", path = `/guilds/${id}/onboarding`;
const ok = (body: unknown) => ({ status: 200, body });
const prompt = { id: "301", type: 0, title: "Which language?", single_select: true, required: true, in_onboarding: true,
  options: [{ id: "302", title: "English", role_ids: [], channel_ids: ["101"] }] };
const published = { guild_id: id, default_channel_ids: ["101"], enabled: true, prompts: [prompt], responses: ["302"] };
const guide = { guild_id: id, enabled: false, new_member_actions: [], resource_channels: [], welcome_message: null };
const mounted = () => true;
function ready(mask = P.MANAGE_GUILD | P.MANAGE_ROLES) {
  emit("READY", { user: ME, session_id: "desktop", auth_session_id_hash: "account", guilds: [{
    id, owner_id: U.nova.id, name: "Garden", icon: null, channels: [{ id: "101", type: 0, guild_id: id, name: "welcome" }],
    emojis: [], features: ["COMMUNITY"], roles: [{ id, name: "@everyone", permissions: String(P.VIEW_CHANNEL | mask), position: 0 }],
    members: [{ user_id: ME.id, roles: [] }],
  }] });
}
function editor(data: unknown = published) {
  service.request.mockResolvedValueOnce(ok(data)).mockResolvedValueOnce(ok(guide));
  const session = onboardingEditorSession(id, mounted);
  return loadOnboardingEditor(id, session).then((value) => ({ session, value }));
}
beforeEach(() => { service.request.mockReset(); ready(); });
afterEach(() => emit("LOGOUT", {}));

test("refuses partial grants, wrong guilds, ambiguous question IDs and stale authorizations", async () => {
  for (const mask of [P.MANAGE_GUILD, P.MANAGE_ROLES]) {
    ready(mask);
    await expect(loadOnboardingEditor(id, onboardingEditorSession(id, mounted))).rejects.toThrow();
  }
  expect(service.request).not.toHaveBeenCalled();
  ready();
  await expect(editor({ ...published, guild_id: "100" })).rejects.toThrow();
  await expect(editor({ ...published, prompts: [prompt, prompt] })).rejects.toThrow();
  await expect(editor({ ...published, prompts: [{ ...prompt, title: "" }] })).rejects.toThrow();
  await expect(editor({ ...published, prompts: [{ ...prompt, options: [{ id: "302", title: "" }] }] })).rejects.toThrow();
  const { session } = await editor();
  service.request.mockClear();
  ready();
  await expect(updateOnboarding(id, session, { mode: 1 })).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("mode, activation and prompt changes never re-submit personal answers or unrelated settings", async () => {
  const { session, value } = await editor();
  expect(value).not.toHaveProperty("responses");
  service.request.mockClear().mockResolvedValue(ok(null));
  await updateOnboarding(id, session, { mode: 1 });
  await updateOnboarding(id, session, { enabled: false });
  await saveOnboardingEditor(session, value, { ...value, prompts: [] }, vi.fn());
  expect(service.request.mock.calls).toEqual([
    ["PUT", path, null, { mode: 1 }], ["PUT", path, null, { enabled: false }], ["PUT", path, null, { prompts: [] }],
  ]);
});

test("failed guide saves do not repeat already accepted role changes on retry", async () => {
  const { session, value } = await editor();
  let original = value;
  const draft = { ...value, prompts: [], guide: { ...value.guide } };
  function accept(patch: Partial<OnboardingDraft>) { original = { ...original, ...patch }; }
  service.request.mockClear().mockResolvedValueOnce(ok(null)).mockResolvedValueOnce({ status: 500, body: {} }).mockResolvedValueOnce(ok(guide));
  await expect(saveOnboardingEditor(session, original, draft, accept)).rejects.toThrow();
  expect(original.prompts).toEqual([]);
  await saveOnboardingEditor(session, original, draft, accept);
  expect(service.request.mock.calls.map((call) => call[1])).toEqual([path, `/guilds/${id}/new-member-welcome`, `/guilds/${id}/new-member-welcome`]);
});
