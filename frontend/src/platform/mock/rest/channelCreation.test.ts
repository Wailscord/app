import { afterEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function open(query: string) {
  vi.useFakeTimers();
  vi.resetModules();
  vi.stubGlobal("location", new URL(`?mock&integrations=admin&${query}`, "http://localhost/"));
  const { request } = await import("../index");
  const { appCall } = await import("../app");
  const { G } = await import("../fixtures/guilds");
  const { gameCommerceApplication: app, GAME_COMMERCE_FIXTURE: ids, APPLICATION_TEST_MODE_FIXTURE: builds } = await import("../fixtures/gameCommerce");
  appCall("Boot", []);
  const create = (body: object) => request("POST", `/guilds/${G.lounge.id}/channels`, null, body);
  return { guild: G.lounge, app, ids, builds, create, get: (path: string) => request("GET", path, null, null) };
}

test("explicit empty rules still inherit a private category and a new LFG tag has a usable ID", async () => {
  const { guild, create } = await open("gameInvites");
  const rules = [{ type: 0, id: guild.id, allow: "0", deny: "1024" }];
  const parent = create({ type: ChannelType.GUILD_CATEGORY, name: "Private", permission_overwrites: rules }).body as Channel;
  const response = create({ type: ChannelType.GUILD_FORUM, name: "lfg", parent_id: parent.id, permission_overwrites: [],
    flags: 1 << 22, game_id: "77", available_tags: [{ name: "No Mic" }] });
  expect(response).toMatchObject({ status: 201, body: { parent_id: parent.id, permission_overwrites: rules, game_id: "77",
    available_tags: [{ name: "No Mic", id: expect.stringMatching(/^\d+$/), moderated: false, emoji_id: null, emoji_name: null }] } });
});

test("the opt-in store picker binds a listed SKU without enabling developer access", async () => {
  const { get, guild, app, ids, builds, create } = await open("commerce");
  expect(get(`/guilds/${guild.id}/applications`)).toMatchObject({ status: 200, body: [app] });
  expect(get(`/applications/${app.id}/skus`).body).toContainEqual(expect.objectContaining({ id: ids.skuId, application_id: app.id }));
  expect(get(`/applications/${app.id}/branches`).body).toContainEqual(expect.objectContaining({ id: builds.betaBranchId }));
  const body = { name: "Store", type: ChannelType.GUILD_STORE, sku_id: ids.skuId, branch_id: builds.betaBranchId };
  expect(create(body)).toMatchObject({ status: 201, body: { ...body, application_id: app.id } });
  expect(create({ ...body, sku_id: "404" }).status).toBe(400);
  expect(get(`/activities/${app.id}/test-mode`).status).toBe(404);
});
