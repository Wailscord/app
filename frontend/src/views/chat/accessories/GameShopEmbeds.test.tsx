import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import type { GameShopLink } from "@/markdown/gameShopLinks";
import { gameCommerceMockState, GAME_COMMERCE_FIXTURE as ids } from "@/platform/mock/fixtures/gameCommerce";
import { orbsMockState } from "@/platform/mock/fixtures/orbs";
import { emit, getMessage, useChannelStore, useGuildStore, useUserStore } from "@/stores";
import { useLurkingStore } from "@/stores/lurking";
import { useMessageStore } from "@/stores/message";
import { shopPreviewKey, useShopPreviews } from "./shopPreviews";
import { useCommerceStore } from "@/views/gameProfile/commerce/store";
import { checkGameEligibility } from "@/views/gameProfile/commerce/eligibility";
import { GameShopEmbeds } from "./GameShopEmbeds";

const state = vi.hoisted(() => ({ visible: true, experiment: 1, flags: 1 << 10, testMode: false, config: vi.fn(), shop: vi.fn() }));
vi.mock("@/platform/native", () => ({ proxied: (url: string) => url, DiscordService: { request: async () => ({ status: 200, body: { interaction_id: "105" } }) } }));
vi.mock("@/stores", async (load) => {
  const stores = await load<typeof import("@/stores")>();
  return { ...stores, useUserSetting: (setting: unknown) => setting === stores.renderEmbeds ? state.visible : "ON_CLICK" };
});
vi.mock("@/stores/experiments", async (load) => ({ ...await load<typeof import("@/stores/experiments")>(), useExperimentBucket: () => state.experiment }));
vi.mock("@/stores/applications", async (load) => ({ ...await load<typeof import("@/stores/applications")>(),
  useApplications: () => ({ id: ids.applicationId, name: "Moonvale", flags: state.flags }) }));
vi.mock("@/stores/testMode", async (load) => ({ ...await load<typeof import("@/stores/testMode")>(), isApplicationInTestMode: () => state.testMode }));
vi.mock("@/views/gameProfile/commerce/store", async (load) => ({ ...await load<typeof import("@/views/gameProfile/commerce/store")>(),
  useStorefrontConfig: state.config, useGameStorefront: state.shop }));

const single = { applicationId: ids.applicationId, skuIds: [ids.skuId] };
const grid = { guildId: "123", skuIds: [ids.bundleId, ids.skuId] };
const channel = { id: "101", type: ChannelType.GUILD_TEXT, guild_id: "456" };
function render(link: GameShopLink, spoiler = false) {
  const message = getMessage(channel.id, "201");
  assert(message);
  for (const store of [useChannelStore, useGuildStore, useUserStore, useLurkingStore, useMessageStore, useShopPreviews]) {
    Object.assign(store.getInitialState(), store.getState());
  }
  return renderToStaticMarkup(<GameShopEmbeds message={message} links={[link]} channel={channel} spoiler={spoiler} edited={null} />);
}
afterEach(() => emit("LOGOUT", null));

beforeEach(() => {
  state.visible = true; state.experiment = 1; state.flags = 1 << 10; state.testMode = false;
  emit("READY", { user: { id: "10" }, auth_session_id_hash: "account", session_id: "gateway",
    guilds: [{ id: channel.guild_id, owner_id: "10", channels: [channel] }],
    cached_messages: { [channel.id]: [{ id: "201", type: 0, author: { id: "15" }, channel_id: channel.id, content: "Shared item", attachments: [], embeds: [] }] },
  });
  const { storefront, listings } = gameCommerceMockState(orbsMockState());
  const cache = useCommerceStore.getState();
  cache.listings.clear(); cache.entitlements.clear();
  for (const listing of listings) cache.listings.set(listing.sku.id, listing);
  state.config.mockReset().mockReturnValue({ state: "success", value: { storefronts: [{ application_id: ids.applicationId, guild_id: grid.guildId }] } });
  state.shop.mockReset().mockReturnValue({ resource: { state: "success", value: storefront }, account: "10", testMode: false });
});

test("spoilers, suppressed previews and a disabled grid never load their catalog", () => {
  expect(render(single, true)).not.toContain("Moonvale");
  state.experiment = 0;
  expect(render(grid)).toBe("");
  state.visible = false;
  expect(render(single)).toBe("");
  expect(state.config).not.toHaveBeenCalled();
  expect(state.shop).not.toHaveBeenCalled();
});

test("a standalone listing renders with no interactive catalog or ownership read", () => {
  state.shop.mockReturnValue({ account: "10", testMode: false });
  const listing = useCommerceStore.getState().listings.get(ids.skuId);
  assert(listing);
  const entries = useShopPreviews.getState().entries;
  entries.set(shopPreviewKey(single, ids.applicationId), { listing, fetchedAt: Date.now() });
  useCommerceStore.getState().listings.clear();
  const html = render(single);
  expect(html).toContain("Moonvale Lantern");
  expect(html).toContain("Buy for $4.99");
  expect(state.shop).toHaveBeenCalledWith(ids.applicationId, "cached");
  emit("RELATIONSHIP_ADD", { id: "15", type: 2, user: { id: "15" } });
  expect(render(single)).toBe("");
});

test("scope comes from trusted storefront metadata, never a message or the destination guild", () => {
  expect(render({ ...grid, guildId: channel.guild_id })).toBe("");
  expect(render({ ...single, applicationId: "987" })).toBe("");
  expect(state.shop).not.toHaveBeenCalled();
  const html = render(grid);
  expect(html).toContain("Shop All");
  expect(html).toMatch(/Moonvale Camp.*Moonvale Lantern/s);
  expect(html).not.toContain("Send a gift");
});

test("a foreign, private, missing or unlisted product cannot become a buy button", () => {
  const { listings } = useCommerceStore.getState();
  const item = listings.get(ids.skuId);
  if (!item) throw new Error("Missing fixture SKU");
  listings.set("222", { ...item, sku: { ...item.sku, id: "222" } });
  expect(render({ ...single, skuIds: ["222"] })).toBe("");
  listings.set(ids.skuId, { ...item, published: false });
  expect(render(single)).toBe("");
  listings.set(ids.skuId, { ...item, sku: { ...item.sku, application_id: "987" } });
  expect(render(single)).toBe("");
  expect(render(grid)).not.toContain("Moonvale Lantern");
  listings.delete(ids.bundleId);
  expect(render(grid)).toBe("");
});

test("single cards require Social SDK access and retain details when checkout is unavailable", async () => {
  state.flags = 0;
  expect(render(single)).toBe("");
  state.flags = 1 << 10;
  const cache = useCommerceStore.getState();
  expect(render(single)).toContain("Buy for $4.99");
  expect(render(single)).toContain("Send a gift");
  await checkGameEligibility(ids.applicationId, ids.skuId);
  emit("SOCIAL_LAYER_SKU_PURCHASE_ELIGIBILITY_RESPONSE", { application_id: ids.applicationId, sku_id: ids.skuId, recipient_id: "10", interaction_id: "105", eligible: false });
  expect(render(single)).not.toContain("Buy for $4.99");
  expect(render(single)).toContain("View details");
  const item = cache.listings.get(ids.skuId);
  if (!item) throw new Error("Missing fixture SKU");
  item.sku.flags = 0;
  expect(render(single)).toContain("Unavailable");
  expect(render(single)).not.toContain("Send a gift");
  state.testMode = true;
  expect(render(single)).toContain("Send a gift");
});
