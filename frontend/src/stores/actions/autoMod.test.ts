import { beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { Permissions } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { deleteAutoModRule, fetchAutoModRules, saveAutoModRule } from "./autoMod";
import { Action, Trigger, type RuleInput } from "./autoModRules";

const send = vi.hoisted(() => vi.fn<typeof request>());
vi.mock("@/platform/native", () => ({ DiscordService: { request: send } }));

const lab = G.homelab;
const input: RuleInput = {
  name: "Mention filter", event_type: 1, trigger_type: Trigger.Mention, enabled: true,
  trigger_metadata: { mention_total_limit: 5, mention_raid_protection_enabled: true },
  actions: [{ type: Action.Block }, { type: Action.Alert, metadata: { channel_id: lab.ch.alerts } },
    { type: Action.Timeout, metadata: { duration_seconds: 300 } }],
  exempt_roles: [lab.role.Staff], exempt_channels: [lab.ch.hardware],
};

beforeEach(() => {
  send.mockReset().mockImplementation(request);
  emit("READY", { user: ME, guilds: [lab, G.lounge].map((guild) => ({
    ...guild.properties, channels: guild.channels, roles: guild.roles, members: guild.members, joined_at: guild.joinedAt,
  })) });
});

test("a stale toggle cannot replace newer actions or exemptions", async () => {
  const created = await saveAutoModRule(lab.id, input);
  try {
    await saveAutoModRule(lab.id, { ...created, actions: [{ type: Action.Block, metadata: { custom_message: "Avoid pings" } }], exempt_roles: [] }, created);
    const disabled = await saveAutoModRule(lab.id, { ...created, enabled: false }, created);
    expect(disabled).toMatchObject({ enabled: false, actions: [{ type: 1, metadata: { custom_message: "Avoid pings" } }], exempt_roles: [], exempt_channels: [lab.ch.hardware] });
    expect(await fetchAutoModRules(lab.id)).toContainEqual(disabled);
  } finally {
    await deleteAutoModRule(lab.id, created);
  }
  expect((await fetchAutoModRules(lab.id)).some((rule) => rule.id === created.id)).toBe(false);
});

test("renames keep unrecognized actions and metadata out of the patch", async () => {
  const rule = { ...input, id: "10", guild_id: lab.id, creator_id: ME.id, position: 17,
    actions: [...input.actions, { type: 98, metadata: { extra: 1 } }], trigger_metadata: { ...input.trigger_metadata, future: true } };
  send.mockReturnValueOnce({ status: 200, body: [rule] }).mockReturnValueOnce({ status: 200, body: { ...rule, name: "Pings" } });
  const [original] = await fetchAutoModRules(lab.id);
  await saveAutoModRule(lab.id, { ...original, name: " Pings " }, original);
  expect(send.mock.lastCall?.[3]).toEqual({ name: "Pings" });
});

test.each<Partial<RuleInput>>([
  { trigger_metadata: { mention_total_limit: 51 } },
  { trigger_metadata: { mention_total_limit: 1.5 } },
  { trigger_type: Trigger.Keyword, trigger_metadata: { regex_patterns: ["a".repeat(261)] } },
  { trigger_type: Trigger.Keyword, trigger_metadata: { keyword_filter: ["x"], allow_list: Array.from({ length: 101 }, (_, i) => `y${i}`) } },
  { trigger_type: Trigger.Profile, event_type: 2, trigger_metadata: { keyword_filter: ["example"] }, actions: [{ type: Action.Block }] },
  { trigger_type: Trigger.Preset, trigger_metadata: { presets: [] }, actions: [{ type: Action.Block }] },
  { trigger_type: Trigger.Spam, trigger_metadata: {} },
  { actions: [] },
  { actions: [{ type: Action.Timeout, metadata: { duration_seconds: 2419201 } }] },
  { actions: [{ type: Action.Alert, metadata: { channel_id: G.lounge.ch.general } }] },
  { exempt_roles: [G.lounge.role.Admin] },
  { exempt_channels: [G.lounge.ch.general] },
])("invalid rule is rejected before posting: %j", async (patch) => {
  await expect(saveAutoModRule(lab.id, { ...input, ...patch })).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});

test("a regex-only member profile rule uses the join event and quarantine, without a channel exemption", async () => {
  const rule = await saveAutoModRule(lab.id, { ...input, event_type: 2, trigger_type: Trigger.Profile,
    trigger_metadata: { regex_patterns: ["^word{1,3}$"] }, actions: [{ type: Action.Quarantine }], exempt_channels: [] });
  try {
    expect(await fetchAutoModRules(lab.id)).toContainEqual(expect.objectContaining({ id: rule.id, event_type: 2, trigger_type: 6,
      trigger_metadata: { regex_patterns: ["^word{1,3}$"] }, actions: [{ type: 4 }] }));
  } finally {
    await deleteAutoModRule(lab.id, rule);
  }
});

test("Manage Server does not grant permission to configure timeouts", async () => {
  emit("GUILD_UPDATE", { id: lab.id, owner_id: "77", roles: lab.roles.map((role) => ({
    ...role, permissions: String(Permissions.MANAGE_GUILD | Permissions.VIEW_CHANNEL),
  })) });
  await expect(saveAutoModRule(lab.id, input)).rejects.toThrow(/timeout members/i);
  expect(send).not.toHaveBeenCalled();
});

test("a previous session's list cannot appear after switching accounts", async () => {
  const load = fetchAutoModRules(lab.id);
  emit("READY", { user: { ...ME, id: "123" }, guilds: [] });
  await expect(load).rejects.toMatchObject({ name: "AbortError" });
});

test("denies missing management rights and rejects a different server's response", async () => {
  await expect(fetchAutoModRules(G.lounge.id)).rejects.toThrow(/permission/i);
  expect(send).not.toHaveBeenCalled();
  send.mockReturnValueOnce({ status: 200, body: [{ ...input, guild_id: G.lounge.id, id: "12", creator_id: ME.id }] });
  await expect(fetchAutoModRules(lab.id)).rejects.toThrow(/results/i);
});
