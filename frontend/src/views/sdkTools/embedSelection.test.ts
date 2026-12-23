import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { ME } from "@/platform/mock/fixtures/users";
import { gameServerShareURL } from "@/markdown/gameServers";
import { emit } from "@/stores";
import { loadApplication } from "@/stores/applications";
import { activateSDKTools, closeSDKTools, toggleSDKTools } from "@/stores/sdkTools";
import { resetApplicationTestMode } from "@/stores/testMode";
import { Permissions } from "@/utils/permissions";
import { forwardDestinations } from "@/views/chat/message/forwarding";
import { loadStorefront, useCommerceStore } from "@/views/gameProfile/commerce/store";
import { EmbedSelection, productShare } from "./embedSelection";
import { sendEmbed } from "./sendEmbed";

const service = vi.hoisted(() => ({ sendMessage: vi.fn(), request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url,
  AppService: { setLocation: vi.fn(), notify: vi.fn(), setBadge: vi.fn() } }));

const app = "1400000000000081000";
const application = { id: app, name: "Game", flags: 1 << 10 };
const friend = { id: "10", username: "nova", global_name: "Avery", discriminator: "0", avatar: null };
const channel: Channel = { id: "101", name: "general", type: ChannelType.GUILD_TEXT, guild_id: "100" };
const dm: Channel = { id: "200", type: ChannelType.DM, recipients: [friend] };
const items = Array.from({ length: 7 }, (_, index) => ({ id: String(1000 + index), application_id: app, name: `Item ${index}`, flags: 4 }));
const storefront = {
  id: "999", application_id: app, pages: [{ sku_ids: [items[0].id], sections: [{ sku_ids: items.slice(1).map((sku) => sku.id) }] }],
  assets: [], store_listings: items.map((sku, index) => ({ id: String(2000 + index), sku, published: index !== 1 })),
};
let builder: EmbedSelection;

beforeEach(async () => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
  service.request.mockReset().mockImplementation(async (_method: string, path: string) => {
    if (path.endsWith("/test-mode")) return { status: 204 };
    if (path === `/applications/${app}/public`) return { status: 200, body: application };
    if (path === "/applications/public") return { status: 200, body: [application] };
    if (path.endsWith("/entitlements")) return { status: 200, body: [] };
    if (path.endsWith("/application-storefront")) return { status: 200, body: storefront };
    throw new Error(`Unexpected request: ${path}`);
  });
  service.sendMessage.mockReset().mockImplementation(async (id, body) => ({ status: 200, body: { ...body, id: "123", channel_id: id, type: 0,
    timestamp: "2026-01-01T00:00:00Z", author: ME, mentions: [], attachments: [], embeds: [], mention_roles: [] } }));
  emit("READY", { user: ME, session_id: "embed", users: [friend], private_channels: [dm], guilds: [{ id: "100", name: "Guild", channels: [channel],
    roles: [{ id: "100", permissions: String(Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES | Permissions.EMBED_LINKS) }] }] });
  await activateSDKTools(app, false);
  await loadStorefront(app);
  builder = new EmbedSelection(storefront);
});
afterEach(() => { builder?.close(); emit("LOGOUT", null); vi.unstubAllGlobals(); });

function selected() {
  const draft = builder.draft;
  assert(draft);
  return draft.selected;
}
function shareItems() {
  builder.choice(items[1])?.toggle();
  builder.choice(items[0])?.toggle();
  builder.share(selected());
  const share = builder.draft?.share;
  assert(share);
  return share;
}
function destination(id: string) {
  const row = forwardDestinations(null).find((item) => item.id === id);
  assert(row);
  return row;
}

test("six items across sections disable only unselected cards and preserve the new order after deselection", () => {
  for (const sku of items) builder.choice(sku)?.toggle();
  expect(selected()).toEqual(items.slice(0, 6));
  expect(builder.choice(items[6])?.disabled).toBe(true);
  expect(builder.choice(items[1])?.disabled).toBe(false);
  const stale = selected();
  builder.choice(items[1])?.toggle();
  expect(builder.link(stale)).toBeUndefined();
  builder.choice(items[6])?.toggle();
  expect(builder.link(selected())).toBe(`https://discord.com/shop?tab=game-shops&applicationId=${app}&skuIds=1000%2C1002%2C1003%2C1004%2C1005%2C1006`);
  expect(selected()).toHaveLength(6);
});

test("a replaced builder cannot select, copy, or clear a newer builder's items", () => {
  const old = builder;
  const click = old.choice(items[1]);
  old.choice(items[0])?.toggle();
  const previous = selected();
  builder = new EmbedSelection(storefront);
  builder.choice(items[2])?.toggle();
  click?.toggle();
  old.close();
  expect(old.link(previous)).toBeUndefined();
  expect(selected()).toEqual([items[2]]);
  expect(builder.choice({ ...items[2] })).toBeNull();
  expect(builder.choice({ ...items[2], application_id: "500" })).toBeNull();
});

test("a server share sends only the selected destination's link and stops when owner access changes", async () => {
  const server = { game_id: app, name: "New World", ip: "192.0.2.1", port: "12345" };
  const url = gameServerShareURL(server);
  const share = { gameName: application.name, server, url, current: () => !service.sendMessage.mock.calls.length };
  expect(await sendEmbed(share, [destination(channel.id), destination(dm.id)], "", () => false)).toBe(false);
  expect(service.sendMessage).toHaveBeenCalledOnce();
  expect(service.sendMessage).toHaveBeenCalledWith(channel.id, expect.objectContaining({ content: url, location: "game_server_shop" }));
});

test("ordinary panel access permits the live catalog but never an unpublished listing", async () => {
  resetApplicationTestMode();
  emit("USER_UPDATE", { ...ME, flags: 1 });
  await loadApplication(app);
  await loadStorefront(app);
  builder = new EmbedSelection(storefront);
  useCommerceStore.getState().listings.set(items[1].id, storefront.store_listings[1]);
  expect(builder.choice(items[1])).toBeNull();
  builder.choice(items[0])?.toggle();
  expect(builder.link(selected())).toBe(`https://discord.com/shop?tab=game-shops&applicationId=${app}&skuIds=1000`);
});

test("collectible shares filter guilds before sending, then recheck the selected private channel", async () => {
  const share = { product: { sku_id: "77", name: "Moon", type: 0 }, name: "Moon", label: "Avatar Decoration",
    url: "https://discord.com/shop#itemSkuId=77", current: () => true };
  const privateRows = forwardDestinations(null, true);
  expect(privateRows.map((entry) => entry.id)).toEqual([dm.id]);
  const room = destination(channel.id);
  expect(await sendEmbed(share, [...privateRows, room], "Not for guilds", () => false)).toBe(false);
  expect(await sendEmbed(share, [{ ...room, channel: { ...dm, id: channel.id } }], "Changed", () => false)).toBe(false);
  expect(service.sendMessage).not.toHaveBeenCalled();
  expect(await sendEmbed(share, privateRows, "Amber", () => false)).toBe(true);
  expect(service.sendMessage).toHaveBeenCalledExactlyOnceWith(dm.id, expect.objectContaining({
    content: `${share.url}\n\nAmber`, location: "collectibles_shop", message_reference: undefined,
  }));
});

test("single product forwarding uses the public shop, not the SDK panel or preview URL", async () => {
  await loadApplication(app);
  closeSDKTools();
  const share = productShare(storefront, items[0]);
  assert(share);
  expect(share.url).toBe(`https://discord.com/shop?tab=game-shops&applicationId=${app}&skuId=1000`);
  expect(await sendEmbed(share, [destination(dm.id)], "item", () => false)).toBe(true);
  expect(service.sendMessage).toHaveBeenCalledWith(dm.id, expect.objectContaining({ content: `${share.url}\n\nitem` }));
});

test.each(["listing", "gateway", "test mode"])("a public product share expires on %s changes", async (change) => {
  await loadApplication(app);
  const state = useCommerceStore.getState();
  state.config = { state: "success", value: { storefronts: [{ application_id: app, guild_id: "100" }] } };
  const share = productShare(storefront, items[0]);
  assert(share);
  expect(share.url).toBe("https://discord.com/game-shop/100/1000");
  const target = destination(dm.id);
  if (change === "listing") state.listings.delete(items[0].id);
  if (change === "gateway") emit("CONNECTION_CLOSED", null);
  if (change === "test mode") resetApplicationTestMode();
  expect(await sendEmbed(share, [target], "", () => false)).toBe(false);
  expect(service.sendMessage).not.toHaveBeenCalled();
});

test("sharing suspends multiselect and sends only the escaped link, blank line and optional text", async () => {
  const share = shareItems();
  expect(selected()).toEqual([]);
  expect(builder.choice(items[0])).toBeNull();
  expect(await sendEmbed(share, [destination(dm.id)], "hello", () => false)).toBe(true);
  expect(service.sendMessage).toHaveBeenCalledExactlyOnceWith(dm.id, expect.objectContaining({
    content: `https://discord.com/shop?tab=game-shops&applicationId=${app}&skuIds=1001%2C1000\n\nhello`,
    location: "social_layer_storefront", message_reference: undefined,
  }));
});

test.each(["cancel", "authorization", "panel", "catalog", "gateway", "blocked", "wrong recipient"])("a late new DM after %s cannot deliver an embed", async (reason) => {
  emit("CHANNEL_DELETE", dm);
  emit("RELATIONSHIP_ADD", { type: 1, id: friend.id, user: friend });
  const target = destination(friend.id);
  const share = shareItems();
  let cancelled = false;
  service.request.mockImplementationOnce(async () => {
    if (reason === "cancel") cancelled = true;
    if (reason === "authorization") resetApplicationTestMode();
    if (reason === "panel") { closeSDKTools(); toggleSDKTools(app); }
    if (reason === "catalog") useCommerceStore.getState().generation++;
    if (reason === "gateway") emit("CONNECTION_CLOSED", null);
    if (reason === "blocked") emit("RELATIONSHIP_ADD", { type: 2, id: friend.id, user: friend });
    return { status: 200, body: reason === "wrong recipient" ? { ...dm, recipients: [ME] } : dm };
  });
  expect(await sendEmbed(share, [target], "", () => cancelled)).toBe(false);
  expect(service.sendMessage).not.toHaveBeenCalled();
});

test.each([Permissions.EMBED_LINKS, Permissions.SEND_MESSAGES])("rechecks channel permission %s after selection", async (permission) => {
  const share = shareItems();
  const target = destination(channel.id);
  emit("CHANNEL_UPDATE", { ...channel, permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: String(permission) }] });
  expect(await sendEmbed(share, [target], "", () => false)).toBe(false);
  expect(service.sendMessage).not.toHaveBeenCalled();
});
