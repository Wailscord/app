import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Channel } from "@/discord/types";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME, U } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { canUnlinkOrganization, loadLinkedGame, loadOrganizationChoices, supportedGameId, unlinkOrganization } from "./serverLinkedGame";
import { channelChoices, initialLinks, linkRestriction, newChannel, validLinks, type LinkableOrganization } from "./serverLinkedGamePolicy";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
const { id, ch } = G.homelab;
const experiment = murmurhash3("2026-09-linked-guilds");
const key = { application_id: "1520000000000000101", game_organization_id: "clan/a" };
const response = {
  game_organization: { ...key, guild_id: id, name: "North" },
  application: { id: key.application_id, name: "Demo" }, application_config: { display_noun: "CLAN" },
};
const org: LinkableOrganization = {
  ...key, name: "North", member: { game_organization_role_ids: ["captain"] },
  roles: [{ id: "captain", name: "Captain", can_link: true }],
  channels: [{ lobby_id: "lobby", name: "Lounge" }, { lobby_id: "chat", name: "Campfire" }],
};
const mounted = () => true;
function ready(bucket: number) {
  const snapshot = buildSnapshot(createState());
  const guilds = snapshot.guilds as { id: string }[];
  emit("READY", { ...snapshot, apex_experiments: { assignments: { 1: { [ME.id]: { assignments: [[experiment, 0, 8]] } } } },
    guilds: guilds.map((row) => row.id !== id ? row : { ...row, experiments: { assignments: [[experiment, bucket]] } }) });
  emit("GUILD_UPDATE", { id, linked_game_organization: key });
}

beforeEach(() => { service.request.mockReset(); ready(1); });
afterEach(() => emit("LOGOUT", {}));

test("the rollout alone never offers a staff game or permits a private membership lookup", async () => {
  expect(supportedGameId()).toBeUndefined();
  await expect(loadOrganizationChoices(id, key.application_id, mounted)).rejects.toThrow();
  ready(0);
  await expect(loadLinkedGame(id, key, mounted)).rejects.toThrow();
  await expect(unlinkOrganization(id, key, mounted)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("a linked organization is bound to the guild and application, including after a gateway update", async () => {
  service.request.mockResolvedValue({ status: 200, body: response });
  await expect(loadLinkedGame(id, key, mounted)).resolves.toMatchObject({ game_organization: { name: "North" } });
  expect(service.request).toHaveBeenLastCalledWith("GET", `/guilds/${id}/game-organizations`, null, undefined);
  service.request.mockResolvedValueOnce({ status: 200, body: { ...response, application: { id: "12" } } });
  await expect(loadLinkedGame(id, key, mounted)).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 200, body: { ...response, game_organization: { ...response.game_organization, guild_id: G.cafe.id } } });
  await expect(loadLinkedGame(id, key, mounted)).rejects.toThrow();
  const late = loadLinkedGame(id, key, mounted);
  emit("GUILD_UPDATE", { id, linked_game_organization: { ...key, game_organization_id: "clan/b" } });
  await expect(late).rejects.toMatchObject({ name: "AbortError" });
  await expect(unlinkOrganization(id, key, mounted)).rejects.toThrow();
  expect(service.request.mock.calls.some(([method]) => method === "DELETE")).toBe(false);
});

test("closed panels and replacement account sessions discard private responses", async () => {
  service.request.mockResolvedValue({ status: 200, body: response });
  let open = true;
  const read = loadLinkedGame(id, key, () => open);
  open = false;
  await expect(read).rejects.toMatchObject({ name: "AbortError" });
  const another = loadLinkedGame(id, key, mounted);
  emit("AUTH_SESSION_CHANGE", {});
  await expect(another).rejects.toMatchObject({ name: "AbortError" });
});

test("unlink requires ownership or a matching admin role with the explicit null tag", async () => {
  expect(canUnlinkOrganization(id, key)).toBe(true);
  emit("GUILD_UPDATE", { id, owner_id: U.kai.id });
  const role = { id: "810000000000000002", permissions: String(Permissions.ADMINISTRATOR) };
  const tags = { game_organization_id: key.game_organization_id, game_organization_application_id: key.application_id };
  emit("GUILD_MEMBER_UPDATE", { guild_id: id, user: { id: ME.id }, roles: [role.id] });
  for (const fields of [tags, { ...tags, game_organization_can_link: false }, { ...tags, game_organization_can_link: null, game_organization_application_id: "1" }]) {
    emit("GUILD_ROLE_UPDATE", { guild_id: id, role: { ...role, tags: fields } });
    await expect(unlinkOrganization(id, key, mounted)).rejects.toThrow();
  }
  expect(service.request).not.toHaveBeenCalled();
  emit("GUILD_ROLE_UPDATE", { guild_id: id, role: { ...role, tags: { ...tags, game_organization_can_link: null } } });
  expect(canUnlinkOrganization(id, key)).toBe(true);
  service.request.mockResolvedValueOnce({ status: 403, body: { code: 50013, message: "private response" } });
  await expect(unlinkOrganization(id, key, mounted)).rejects.toMatchObject({ status: 403, code: 50013, message: "HTTP 403" });
  expect(service.request).toHaveBeenCalledWith("DELETE", "/game-organizations/clan%2Fa", { application_id: [key.application_id] }, undefined);
  expect(getGuild(id)?.linked_game_organization).toEqual(key);
  emit("GUILD_ROLE_UPDATE", { guild_id: id, role: { ...role, permissions: String(Permissions.MANAGE_GUILD), tags: { ...tags, game_organization_can_link: null } } });
  await expect(unlinkOrganization(id, key, mounted)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(1);
});

test("a gateway unlink may arrive before the DELETE completes without losing a replacement link", async () => {
  service.request.mockResolvedValueOnce({ status: 204, body: null });
  const removing = unlinkOrganization(id, key, mounted);
  const replacement = { ...key, game_organization_id: "clan/b" };
  emit("GUILD_UPDATE", { id, linked_game_organization: null });
  emit("GUILD_UPDATE", { id, linked_game_organization: replacement });
  await removing;
  expect(getGuild(id)?.linked_game_organization).toEqual(replacement);
});

test("membership, blocks and an existing link produce the renderer's ordered ineligibility reasons", () => {
  const nonAdmin = { ...org, member: { game_organization_role_ids: ["scout"] } };
  expect(linkRestriction(org)).toBeUndefined();
  expect(linkRestriction(nonAdmin)).toBe("kIqT8Y");
  expect(linkRestriction({ ...nonAdmin, user_is_blocked_from_link: true })).toBe("0kSKEH");
  expect(linkRestriction({ ...nonAdmin, user_is_blocked_from_link: true, guild_id: id })).toBe("fxZSL6");
});

test("lobby choices preselect only their own link, reserve channels once and enforce the guild limit", () => {
  const lobby = { application_id: key.application_id, lobby_id: "lobby" };
  const channels: Channel[] = [{ id: ch.general, type: 0, linked_lobby: lobby }, { id: ch.hardware, type: 0 }];
  const links = initialLinks(org, channels);
  expect(links.get("lobby")).toEqual({ type: 1, existing_channel_id: ch.general });
  expect(validLinks(org, links, channels, 499)).toBe(false);
  links.set("chat", newChannel(" --Camp   Fire!"));
  expect(links.get("chat")).toEqual({ type: 2, new_channel_name: "camp-fire" });
  expect(validLinks(org, links, channels, 499)).toBe(true);
  expect(validLinks(org, links, channels, 500)).toBe(false);
  expect(channelChoices("lobby", links, channels, 499).canCreate).toBe(false);
  links.set("chat", { type: 1, existing_channel_id: ch.hardware });
  expect(validLinks(org, links, channels, 500)).toBe(true);
  expect(channelChoices("lobby", links, channels, 500).existing.map((row) => row.id)).toEqual([ch.general]);
  links.set("lobby", { type: 1, existing_channel_id: ch.hardware });
  expect(validLinks(org, links, channels, 499)).toBe(false);
  links.set("chat", { type: 1, existing_channel_id: ch.general });
  expect(validLinks(org, links, channels, 499)).toBe(false);
});
