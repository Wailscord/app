import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType as C, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { ME, U } from "@/platform/mock/fixtures/users";
import { Permissions as P } from "@/utils/permissions";
import { getChannel } from "../channel";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { privatePanelSession } from "./privatePanelSession";
import { moveQuestion, onboardingCounts, onboardingRequirements, promptPatch, type PromptDraft, type ServerPrompt } from "./serverOnboardingPrompts";
import { unlockChannels } from "./serverOnboardingPromptsAccess";
import { minimumChannels, onboardingChannels, recommendations } from "./serverOnboardingPromptsChannels";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
const id = "716803198156800000", base = P.VIEW_CHANNEL | P.SEND_MESSAGES | P.CONNECT;
const locked = { id, type: 0 as const, allow: String(1n << 61n), deny: String(P.VIEW_CHANNEL | P.SEND_MESSAGES) };
const text = { guild_id: id, type: C.GUILD_TEXT };
const privateText = { ...text, id: "205", name: "staff", permission_overwrites: [locked] };
const privateVoice = { ...privateText, id: "206", type: C.GUILD_VOICE, permission_overwrites: [{ ...locked,
  deny: String(P.CONNECT), allow: String(P.VIEW_CHANNEL | P.SPEAK) }] };
const empty: PromptDraft = { mode: 0, prompts: [], default_channel_ids: [] };
const q: ServerPrompt = { id: "301", title: "Which rooms?", single_select: false, required: true, in_onboarding: true,
  options: [{ id: "401", title: "General", channel_ids: ["201"], role_ids: [] }] };
const other: ServerPrompt = { ...q, id: "302", options: [{ id: "402", title: "Chess", role_ids: ["101"] }] };
const mounted = () => true;
function guild() {
  const value = getGuild(id);
  if (!value) throw new Error("Missing test guild");
  return value;
}
function snapshot(channelId: string): Channel {
  const channel = getChannel(channelId);
  if (!channel) throw new Error("Missing test channel");
  return channel;
}
beforeEach(() => {
  service.request.mockReset().mockResolvedValue({ status: 204, body: null });
  service.requestWithOptions.mockReset();
  prompt.mockReset();
  emit("READY", { user: ME, session_id: "desktop", auth_session_id_hash: "account", guilds: [{
    id, owner_id: ME.id, name: "Chess Club", features: ["COMMUNITY"], emojis: [], rules_channel_id: "201",
    members: [{ user_id: ME.id, roles: ["102"] }], roles: [
      { id, name: "@everyone", permissions: String(base), managed: false, position: 0 },
      { id: "101", name: "Players", position: 1, permissions: "0", managed: false },
      { id: "102", name: "Managers", position: 2, permissions: String(P.MANAGE_GUILD | P.MANAGE_ROLES), managed: false },
      { id: "103", name: "Captains", position: 3, permissions: "0", managed: false },
      { id: "104", name: "Integration", position: 1, permissions: "0", managed: true },
      { id: "105", name: "Mods", position: 1, permissions: String(P.BAN_MEMBERS), managed: false },
    ], channels: [
      { ...text, id: "200", type: C.GUILD_CATEGORY }, { ...text, id: "201", parent_id: "200" },
      { ...text, id: "202", parent_id: "200", type: C.GUILD_FORUM }, { ...text, id: "203", type: C.GUILD_VOICE },
      { ...text, id: "204" }, privateText, privateVoice, { ...text, id: "207", type: C.GUILD_STAGE_VOICE },
    ],
  }] });
});
afterEach(() => emit("LOGOUT", {}));

test("a category counts its public text rooms once, while optional answers affect coverage only", () => {
  const channels = onboardingChannels(guild());
  const draft = { ...empty, mode: 1, default_channel_ids: ["200", "201", "203"], prompts: [
    { ...q, options: [q.options[0], { id: "403", title: "Practice", channel_ids: ["204"] }] },
  ] };
  expect(onboardingCounts(guild(), draft)).toEqual({ defaults: 2, fromQuestions: 0, covered: 3, total: 3 });
  expect(minimumChannels(channels, new Set(draft.default_channel_ids), draft.prompts, true).total).toBe(1);
  expect(onboardingCounts(guild(), { ...draft, prompts: [{ ...q, options: [draft.prompts[0].options[1]] }] }).fromQuestions).toBe(1);
  expect(channels.answers.has("207")).toBe(false);
  expect(recommendations(guild(), channels, ["205", "201", "202", "202", "999"]).map((ch) => ch.id)).toEqual(["202", "205"]);
  expect(onboardingRequirements(guild(), empty)).toEqual({ channels: true, prompts: true });
});

test("moving across the divider clears required, including into an empty post-join list", () => {
  const moved = moveQuestion([q, other], 0, 2);
  expect(moved).toEqual([other, { ...q, in_onboarding: false, required: false }]);
  if (moved === null) throw new Error("Post-join move failed");
  expect(moveQuestion(moved, 2, 1)).toEqual([other, { ...q, required: false }]);
  expect(moveQuestion([q, other, { ...q, id: "303" }, { ...q, id: "304" }, { ...q, id: "305", in_onboarding: false }], 5, 4)).toBeNull();
});

test("default order is immaterial, removals clear prompts, and private channels cannot be submitted", () => {
  const original = { ...empty, default_channel_ids: ["200", "201"], prompts: [q] };
  expect(promptPatch(guild(), original, { ...original, mode: 1, default_channel_ids: ["201", "200"], prompts: [] })).toEqual({ prompts: [] });
  for (const channel of ["205", "206"]) {
    expect(() => promptPatch(guild(), original, { ...original, default_channel_ids: [channel] })).toThrow(t("031cXt"));
  }
  expect(() => promptPatch(guild(), empty, { ...empty, prompts: [{ ...q, options: [{ ...q.options[0], channel_ids: ["205"] }] }] })).toThrow(t("031cXt"));
});

test("dropdown cutoff, emoji wire fields and cleanup are applied only to edited questions", () => {
  const options = Array.from({ length: 13 }, (_, index) => ({ id: String(500 + index), title: `Answer ${index}`,
    channel_ids: ["201", "999"], role_ids: ["999"], emoji: index ? { id: "999", name: "gone" } : { name: "\u{1f929}" } }));
  const post = { ...other, in_onboarding: false, required: false, type: 1 };
  const patch = promptPatch(guild(), { ...empty, prompts: [post] }, { ...empty, prompts: [post, { ...q, options }] });
  expect(patch.prompts?.map((p) => [p.id, p.type])).toEqual([[q.id, 1], [post.id, 1]]);
  expect(patch.prompts?.[0].options[0]).toMatchObject({ channel_ids: ["201"], role_ids: [], emoji_name: "\u{1f929}", emoji: options[0].emoji });
  expect(patch.prompts?.[0].options[1].emoji).toBeUndefined();
  expect(promptPatch(guild(), empty, { ...empty, prompts: [{ ...q, options: options.slice(1) }] }).prompts?.[0].type).toBe(0);
});

test("new assignments cannot bypass hierarchy, elevated grants, or a saved single-select question", () => {
  emit("GUILD_UPDATE", { id, owner_id: U.nova.id });
  for (const role of [id, "102", "103", "104", "105"]) {
    const edited = { ...other, options: [{ ...other.options[0], role_ids: [role] }] };
    expect(() => promptPatch(guild(), empty, { ...empty, prompts: [edited] })).toThrow(t("RW4lJz"));
  }
  const saved = { ...other, single_select: true };
  const edited = { ...q, options: [{ ...q.options[0], role_ids: ["101"] }] };
  expect(() => promptPatch(guild(), { ...empty, prompts: [saved] }, { ...empty, prompts: [saved, edited] })).toThrow(t("rKxyvd"));
});

test("unlock restores inheritance without disturbing unrelated bits or opting the channel in", async () => {
  await unlockChannels(privatePanelSession(mounted), id, [snapshot("205"), snapshot("206")], mounted);
  expect(service.request.mock.calls).toEqual([
    ["PUT", `/channels/205/permissions/${id}`, null, { type: 0, allow: locked.allow, deny: String(P.SEND_MESSAGES) }],
    ["PUT", `/channels/206/permissions/${id}`, null, { type: 0, allow: String(P.SPEAK), deny: "0" }],
  ]);
  expect(onboardingChannels(guild()).defaults.has("206")).toBe(true);
});

test("a stale selection fails before writing and changed permissions stop a pending batch", async () => {
  const session = privatePanelSession(mounted);
  const selected = [snapshot("205"), snapshot("206")];
  emit("CHANNEL_UPDATE", { id: "206", name: "renamed" });
  await expect(unlockChannels(session, id, selected, mounted)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  service.request.mockImplementationOnce(async () => {
    emit("GUILD_UPDATE", { id, features: [] });
    return { status: 204, body: null };
  });
  await expect(unlockChannels(session, id, [selected[0], snapshot("206")], mounted)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(snapshot("206").permission_overwrites).toEqual(privateVoice.permission_overwrites);
});

test("the permission update cannot replay after an overwrite changed during MFA", async () => {
  const ticket = "offline-review";
  const updated = { ...locked, deny: String(P.VIEW_CHANNEL | P.ADD_REACTIONS) };
  service.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket, methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(async (_challenge, verify) => {
    emit("CHANNEL_UPDATE", { id: "205", permission_overwrites: [updated] });
    return verify({ ticket, mfa_type: "totp", data: "offline" });
  });
  await expect(unlockChannels(privatePanelSession(mounted), id, [snapshot("205")], mounted)).rejects.toThrow();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  expect(snapshot("205").permission_overwrites).toEqual([updated]);
});
