import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Guild } from "@/discord/types";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { createState } from "@/platform/mock/state";
import { emit } from "@/stores/dispatcher";
import { getGuild } from "@/stores/guild";
import { guildSpaceEntry, loadGuildSpacePowerups, type GuildSpacePowerupEntitlement } from "@/stores/guildSpace";
import { Permissions } from "@/utils/permissions";
import { togglePowerup } from "./actions";
import { boostSKUs } from "./model";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, isMock: false, proxied: (url: string) => url }));
const guildId = G.lounge.id;
let guild: Guild;
let entitlements: GuildSpacePowerupEntitlement[];
let commit: boolean;
let failure: string | undefined;
let writes: string[];

beforeEach(() => {
  emit("READY", buildSnapshot(createState()));
  const current = getGuild(guildId);
  if (!current) throw new Error("Missing test guild");
  guild = { ...current, owner_id: ME.id, premium_tier: 0, premium_subscription_count: 3, features: [], premium_features: { features: [] } };
  emit("GUILD_UPDATE", guild);
  entitlements = []; commit = true; failure = undefined; writes = [];
  service.request.mockReset().mockImplementation(async (method: string, path: string) => {
    if (method === "GET" && path === `/guilds/${guildId}`) return { status: 200, body: guild };
    if (method === "GET" && path === "/store/published-listings/skus") return { status: 200, body: [{ summary: "Server Tag", description: "Represent your server",
      sku: { id: boostSKUs.tag, powerup_metadata: { boost_price: 3 } }, powerup_metadata: { category_type: "perk" } }] };
    if (method === "GET" && path === `/guilds/${guildId}/powerups`) return { status: 200, body: entitlements };
    if (method === "GET" && path === `/guilds/${guildId}/space`) return { status: 200, body: { guild_id: guildId, header: {}, widgets: [] } };
    if (path === `/guilds/${guildId}/skus/${boostSKUs.tag}` && (method === "POST" || method === "DELETE")) {
      writes.push(method);
      if (failure) return { status: 400, body: { code: 50035, message: failure } };
      if (commit) entitlements = method === "POST" ? [{ id: "server-issued-entitlement", sku_id: boostSKUs.tag, sku: { powerup_metadata: { boost_price: 3 } } }] : [];
      return { status: 204, body: null };
    }
    throw new Error(`Unexpected API request: ${method} ${path}`);
  });
});
afterEach(() => { emit("LOGOUT", {}); });

test("a second caller sharing an unfinished catalog load waits for the server's entitlement result", async () => {
  entitlements = [{ id: "confirmed", sku_id: boostSKUs.tag, sku: { powerup_metadata: { boost_price: 3 } } }];
  const first = loadGuildSpacePowerups(guildId);
  const second = loadGuildSpacePowerups(guildId).then(() => guildSpaceEntry(guildId).unlocked.has(boostSKUs.tag));
  await expect(second).resolves.toBe(true);
  await first;
  expect(service.request.mock.calls.filter(([, path]) => path === `/guilds/${guildId}/powerups`)).toHaveLength(1);
});

test("server-confirmed activation and deactivation refresh the real catalog, entitlements and hub", async () => {
  expect(await togglePowerup(guildId, ME.id, boostSKUs.tag, true)).toBe(true);
  expect(guildSpaceEntry(guildId).unlocked.has(boostSKUs.tag)).toBe(true);
  expect(await togglePowerup(guildId, ME.id, boostSKUs.tag, false)).toBe(true);
  expect(guildSpaceEntry(guildId).unlocked.has(boostSKUs.tag)).toBe(false);
  expect(writes).toEqual(["POST", "DELETE"]);
});

test("a successful HTTP response alone never fabricates perk activation", async () => {
  commit = false;
  expect(await togglePowerup(guildId, ME.id, boostSKUs.tag, true)).toBe(false);
  expect(guildSpaceEntry(guildId).powerupEntitlements).toEqual([]);
  expect(guildSpaceEntry(guildId).unlocked.has(boostSKUs.tag)).toBe(false);
});

test("insufficient boosts report the fresh deficit before issuing activation", async () => {
  guild.premium_subscription_count = 1;
  await expect(togglePowerup(guildId, ME.id, boostSKUs.tag, true)).rejects.toMatchObject({ count: 2 });
  expect(writes).toEqual([]);
});

test("a server cooldown error preserves the entitlement and can be shown to the user", async () => {
  entitlements = [{ id: "active", sku_id: boostSKUs.tag, sku: { powerup_metadata: { boost_price: 3 } } }];
  failure = "Cooldown still active";
  await expect(togglePowerup(guildId, ME.id, boostSKUs.tag, false)).rejects.toThrow("Cooldown still active");
  expect(guildSpaceEntry(guildId).unlocked.has(boostSKUs.tag)).toBe(true);
});

test("MANAGE_GUILD without ADMINISTRATOR cannot activate a perk", async () => {
  emit("GUILD_UPDATE", { ...guild, owner_id: "different-owner", roles: guild.roles.map((role) => ({ ...role, permissions: Permissions.MANAGE_GUILD.toString() })) });
  await expect(togglePowerup(guildId, ME.id, boostSKUs.tag, true)).rejects.toThrow();
  expect(writes).toEqual([]);
});

test("a server dependency blocks deactivation before any DELETE", async () => {
  entitlements = [{ id: "tag", sku_id: boostSKUs.tag }, { id: "badge", sku_id: boostSKUs.badgePacks[0], sku: { dependent_sku_id: boostSKUs.tag } }];
  await expect(togglePowerup(guildId, ME.id, boostSKUs.tag, false)).rejects.toThrow();
  expect(writes).toEqual([]);
});
