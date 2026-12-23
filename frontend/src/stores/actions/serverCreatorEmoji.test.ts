import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import type { Emoji, Role } from "@/discord/types";
import type { RoleListing } from "@/views/roleSubscriptions/data";
import { emit } from "../dispatcher";
import { getEmojis, getGuild } from "../guild";
import { privatePanelSession } from "./privatePanelSession";
import { fetchSubscriberEmojis, saveSubscriberEmoji, subscriberEmojis } from "./serverCreatorEmoji";
import { emojiAlias } from "./guildEmoji";
import { subscriberEmojiChoices } from "./serverCreatorEmojiPolicy";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));

const id = "716803198156800000";
const image = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
const first: Role = { id: "10", name: "Patron", managed: true, color: 0, permissions: "0", position: 1,
  hoist: false, mentionable: false, tags: { subscription_listing_id: "20" } };
const second = { ...first, id: "11", name: "Studio", tags: { subscription_listing_id: "21" } };
const tier: RoleListing = { id: "20", application_id: "50", role_id: first.id, name: first.name, description: "",
  published: false, subscription_plans: [], role_benefits: { benefits: [] } };
const archived = { ...tier, id: "21", role_id: second.id, name: second.name, archived: true, soft_deleted: true };
const groups = [{ id: "30", subscription_listings: [archived, tier] }];
const emoji: Emoji = { id: "40", name: "wave", roles: [first.id] };
const ordinary = { id: "41", name: "hand", roles: [id] };

beforeEach(() => {
  emit("READY", { user: { id: "1", nsfw_allowed: true }, session_id: "desktop", auth_session_id_hash: "account",
    guilds: [{ id, owner_id: "1", name: "Studio", features: ["ROLE_SUBSCRIPTIONS_ENABLED"], emojis: [ordinary, emoji],
      roles: [{ id, permissions: "0" }, first, second], members: [{ user_id: "1", roles: [], joined_at: "2026-01-01" }] }],
  });
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  emit("LOGOUT", {});
});

test("draft and archived tiers remain selectable in active-first order but a replaced role never qualifies", () => {
  expect(subscriberEmojiChoices([first, second], groups)).toEqual([tier, archived]);
  expect(subscriberEmojiChoices([{ ...first, tags: second.tags }, second], groups)).toEqual([archived]);
  expect(subscriberEmojiChoices([first, second], [])).toEqual([]);
  expect(emojiAlias(" a-! ")).toBe("a_");
  expect(emojiAlias("$.?")).toBe("__");
});

test("one shared slot per premium emoji, including unavailable and multi-tier emoji; full servers can still edit", async () => {
  const session = privatePanelSession(() => true);
  const premium = Array.from({ length: 25 }, (_, index) => ({ id: String(100 + index), name: `wave${index}`,
    roles: [first.id, second.id], animated: index % 2 === 0, available: index !== 0 }));
  emit("GUILD_EMOJIS_UPDATE", { guild_id: id, emojis: [ordinary, ...premium] });
  const guild = getGuild(id);
  assert(guild);
  expect(subscriberEmojis(guild)).toEqual(premium);
  await expect(saveSubscriberEmoji(session, id, groups, { name: "more", image, roles: [first.id] })).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  const edited = { ...premium[0], roles: [second.id] };
  service.request.mockResolvedValueOnce({ status: 200, body: edited });
  await saveSubscriberEmoji(session, id, groups, { emoji: premium[0], roles: edited.roles });
  expect(getEmojis(id)[1]).toEqual(edited);
});

test("no empty, duplicate, foreign or repurposed role assignments and no ordinary emoji deletion", async () => {
  const session = privatePanelSession(() => true);
  for (const roles of [[], [first.id, first.id], [id], [first.id, "99"]]) {
    await expect(saveSubscriberEmoji(session, id, groups, { emoji, roles })).rejects.toThrow();
  }
  await expect(saveSubscriberEmoji(session, id, groups, { emoji: ordinary, remove: true })).rejects.toThrow();
  emit("GUILD_ROLE_UPDATE", { guild_id: id, role: { ...second, tags: { subscription_listing_id: "99" } } });
  await expect(saveSubscriberEmoji(session, id, groups, { name: "new", image, roles: [second.id] })).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("a last-tier delete cannot be replayed after another tier gains access during verification", async () => {
  const ticket = "offline-prompt";
  service.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket, methods: [{ type: "totp" }] } } });
  const updated = { ...emoji, roles: [first.id, second.id] };
  prompt.mockImplementationOnce(async (_challenge, verify) => {
    emit("GUILD_EMOJIS_UPDATE", { guild_id: id, emojis: [ordinary, updated] });
    return verify({ ticket, mfa_type: "totp", data: "offline" });
  });
  await expect(saveSubscriberEmoji(privatePanelSession(() => true), id, groups, { emoji, remove: true })).rejects.toThrow();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  expect(getEmojis(id)).toEqual([ordinary, updated]);
});

test("late REST responses do not restore a deleted emoji, overwrite a concurrent rename or cross sessions", async () => {
  const session = privatePanelSession(() => true);
  const roles = [second.id];
  service.request.mockResolvedValueOnce({ status: 200, body: { ...emoji, roles } });
  const write = saveSubscriberEmoji(session, id, groups, { emoji, roles });
  const renamed = { ...emoji, name: "garden" };
  emit("GUILD_EMOJIS_UPDATE", { guild_id: id, emojis: [ordinary, renamed] });
  await write;
  expect(service.request).toHaveBeenCalledWith("PATCH", `/guilds/${id}/emojis/${emoji.id}`, null, { roles });
  expect(getEmojis(id)).toEqual([ordinary, { ...renamed, roles }]);
  service.request.mockResolvedValueOnce({ status: 200, body: [emoji] });
  const read = fetchSubscriberEmojis(session, id);
  emit("GUILD_EMOJIS_UPDATE", { guild_id: id, emojis: [ordinary] });
  await read;
  expect(getEmojis(id)).toEqual([ordinary]);
  service.request.mockResolvedValueOnce({ status: 201, body: { ...emoji, roles } });
  const upload = saveSubscriberEmoji(session, id, groups, { name: "wave", image, roles });
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
  await expect(upload).rejects.toMatchObject({ name: "AbortError" });
  expect(getEmojis(id)).toEqual([ordinary]);
});

test("offline role-only edits preserve the name and cannot bypass a read-only restriction", async () => {
  vi.resetModules();
  vi.stubGlobal("location", new URL("http://localhost/?mock&integrations=admin&seller=1"));
  const { request } = await import("@/platform/mock");
  const { appCall } = await import("@/platform/mock/app");
  const { G } = await import("@/platform/mock/fixtures/guilds");
  const { mockState } = await import("@/platform/mock/state");
  appCall("Boot", []);
  const guild = G.lounge;
  const catalog = mockState().roleSubscriptions.catalogs.get(guild.id);
  assert(catalog);
  const path = `/guilds/${guild.id}/emojis`;
  const roles = [guild.role.Supporter];
  const created = request("POST", path, null, { name: "wave", image, roles });
  expect(created).toMatchObject({ status: 201, body: { name: "wave", roles } });
  const item = `${path}/${guild.emojis.at(-1)?.id}`;
  const next = [guild.role.Contributors];
  expect(request("PATCH", item, null, { roles: next })).toMatchObject({ status: 200, body: { name: "wave", roles: next } });
  expect(request("PATCH", item, null, { roles: [] }).status).toBe(400);
  catalog.restrictions.push("SETTINGS_READ_ONLY");
  expect(request("PATCH", item, null, { roles }).status).toBe(403);
  expect(request("DELETE", item, null, null).status).toBe(403);
  expect(guild.emojis.at(-1)).toMatchObject({ name: "wave", roles: next });
  catalog.restrictions.pop();
  expect(request("DELETE", item, null, null).status).toBe(204);
});
