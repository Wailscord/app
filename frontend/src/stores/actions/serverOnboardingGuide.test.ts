import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { Permissions as P } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { privatePanelSession } from "./privatePanelSession";
import { guideReady, guideStarted, loadGuideDraft, saveGuideDraft, setGuideEnabled, type GuideDraft } from "./serverOnboardingGuide";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, proxied: (url: string) => url }));
const id = "501";
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+XgEcNQAAAABJRU5ErkJggg==";
const draft: GuideDraft = {
  guild_id: id, enabled: true, welcome_message: { author_ids: ["9"], message: "Welcome [@username]!" },
  new_member_actions: [{ channel_id: "10", action_type: 1, title: "Introduce yourself", description: "" }],
  resource_channels: [{ channel_id: "11", title: "Rules", description: "Read these first." }],
};
function guild() {
  const guild = getGuild(id);
  assert(guild);
  return guild;
}
const panel = () => privatePanelSession(() => true);
const deny = (permission: bigint) => [{ id, type: 0, allow: "0", deny: String(permission) }];
beforeEach(() => {
  emit("READY", {
    user: { id: "9", username: "Tester", discriminator: "0", avatar: null }, auth_session_id_hash: "hash", session_id: "gateway",
    users: [{ id: "8", username: "Member", discriminator: "0", avatar: null }],
    guilds: [{ id, name: "Garden", owner_id: "9", features: ["COMMUNITY", "BANNER"], joined_at: "2026-01-01",
      roles: [{ id, position: 0, permissions: String(P.VIEW_CHANNEL | P.SEND_MESSAGES | P.SEND_MESSAGES_IN_THREADS) }],
      members: [{ user_id: "9", roles: [] }, { user_id: "8", roles: [] }], channels: [
        { id: "10", type: ChannelType.GUILD_TEXT },
        { id: "11", type: ChannelType.GUILD_TEXT, permission_overwrites: deny(P.SEND_MESSAGES) },
        { id: "12", type: ChannelType.GUILD_FORUM, permission_overwrites: deny(P.SEND_MESSAGES) },
        { id: "13", type: ChannelType.GUILD_TEXT, permission_overwrites: deny(P.VIEW_CHANNEL) },
        { id: "14", type: ChannelType.GUILD_VOICE },
      ],
    }],
  });
});
afterEach(() => { request.mockReset(); emit("LOGOUT", null); });

test("a missing guide starts empty; access failures and another guild's response are not empty guides", async () => {
  request.mockResolvedValueOnce({ status: 404, body: {} }).mockResolvedValueOnce({ status: 403, body: {} })
    .mockResolvedValueOnce({ status: 200, body: { ...draft, guild_id: "123" } });
  const empty = await loadGuideDraft(guild(), panel());
  expect(guideStarted(empty)).toBe(false);
  expect(guideReady(empty)).toBe(true);
  expect(setGuideEnabled(empty, true).enabled).toBe(false);
  await expect(loadGuideDraft(guild(), panel())).rejects.toMatchObject({ status: 403 });
  await expect(loadGuideDraft(guild(), panel())).rejects.toThrow();
});

test("tasks use @everyone, not the owner's permissions; forum replies count, private and duplicate targets do not", () => {
  const task = draft.new_member_actions[0];
  const accepted = (channel_id: string, action_type: 0 | 1) => guideReady({ ...draft, new_member_actions: [{ ...task, channel_id, action_type }] });
  expect(accepted("11", 0)).toBe(true);
  expect(accepted("11", 1)).toBe(false);
  expect(accepted("12", 1)).toBe(true);
  for (const id of ["13", "14", "15"]) expect(accepted(id, 0)).toBe(false);
  expect(guideReady({ ...draft, new_member_actions: [task, { ...task, title: "Different title" }] })).toBe(false);
  expect(guideReady({ ...draft, resource_channels: [{ ...draft.resource_channels[0], channel_id: "10" }] })).toBe(false);
});

test("invalid author, short sign, stale emoji or a foreign draft cannot publish", async () => {
  for (const invalid of [
    { ...draft, welcome_message: { ...draft.welcome_message, author_ids: ["8"] } },
    { ...draft, welcome_message: { author_ids: ["9"], message: "Hello!" } },
    { ...draft, new_member_actions: [{ ...draft.new_member_actions[0], emoji: { id: "82", name: "missing" } }] },
    { ...draft, guild_id: "999" },
  ]) await expect(saveGuideDraft(guild(), invalid, panel())).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

test("pending thumbnails never leak into the settings body and both icon hashes survive the save", async () => {
  const action = draft.new_member_actions[0], resource = draft.resource_channels[0];
  const next = setGuideEnabled({ ...draft, new_member_actions: [{ ...action, pendingIcon: png }],
    resource_channels: [{ ...resource, pendingIcon: png }] }, false);
  request.mockResolvedValueOnce({ status: 200, body: { ...draft, enabled: false } })
    .mockResolvedValueOnce({ status: 200, body: { ...action, icon: "image1" } })
    .mockResolvedValueOnce({ status: 200, body: { ...resource, icon: "image2" } });
  const saved = await saveGuideDraft(guild(), next, panel());
  expect(JSON.stringify(request.mock.calls[0][3])).not.toContain(png);
  expect(request.mock.calls.slice(1)).toEqual([
    ["PATCH", "/guilds/501/new-member-actions/10", null, { icon: png }],
    ["PUT", "/guilds/501/resource-channels/11", null, { icon: png }],
  ]);
  expect(saved).toMatchObject({ enabled: false, new_member_actions: [{ icon: "image1" }], resource_channels: [{ icon: "image2" }] });
  expect(next.new_member_actions[0].pendingIcon).toBe(png);
});

test("a permission change during PUT prevents later image writes, even for an administrator", async () => {
  request.mockImplementationOnce(() => {
    emit("CHANNEL_UPDATE", { guild_id: id, id: "11", type: ChannelType.GUILD_TEXT, permission_overwrites: [] });
    return { status: 200, body: draft };
  });
  await expect(saveGuideDraft(guild(), { ...draft, resource_channels: [{ ...draft.resource_channels[0], pendingIcon: png }] }, panel())).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
});
