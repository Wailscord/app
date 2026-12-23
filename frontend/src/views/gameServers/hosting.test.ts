import { afterEach, assert, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { HOSTING, hostedProduct, personalServers } from "@/platform/mock/fixtures/hosting";
import { hubGames } from "@/platform/mock/fixtures/guildSpace";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import * as mock from "@/platform/mock/state";
import { fetchSubscriptions } from "@/stores/actions/billing";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { cacheGameRecords } from "@/stores/actions/statusGames";
import { emit } from "@/stores/dispatcher";
import { refreshOwnedGameServers, useOwnedGameServers } from "@/stores/ownedGameServers";
import { hostingCatalog, hostingGames, hostingRegions, shopDiscount } from "./catalog";
import { hostingMembers, hostingRates } from "./memberships";
import { hostingOrder, validServerName } from "./order";
import { hostingMemberships, ownerShare, providerPanel } from "./owner";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: {}, NativeEvents: {}, isMock: true, proxied: (s: string) => s }));
afterEach(() => {
  emit("LOGOUT", null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const from = (product: typeof hostedProduct, application_id = HOSTING.applicationId) => hostingGames({ collections: [{ application_id, products: [product] }] });

test("the starting price and Nitro reduction belong to the same eligible subscription, not a group, different currency or adjacent plan", () => {
  const product = structuredClone(hostedProduct);
  const [small, big] = product.skus;
  big.prices[4].country_prices.prices[0].amount = 100;
  product.skus.unshift({ ...big, type: 6, id: "9" });
  const [game] = from(product);
  expect(game.cheapest).toMatchObject({ id: HOSTING.small, amount: 999, nitro: 799, players: "8", memory: "4", unit: "GB", cpu: "2" });
  expect(game.plans.map((row) => row.id)).toEqual([HOSTING.small, HOSTING.big]);
  small.prices[4].country_prices.prices[0].currency = "eur";
  expect(from(product)[0].cheapest.nitro).toBeUndefined();
  expect(from(product, "1")).toEqual([]);
  small.application_id = "1";
  expect(from(product)[0].cheapest.id).toBe(HOSTING.big);
  big.prices[0].country_prices.prices[0].amount = 0.1;
  expect(from(product)).toEqual([]);
});

test("ambiguous plan ids and currency groups cannot form an order", () => {
  const product = structuredClone(hostedProduct);
  product.skus[1].prices[0].country_prices.prices[0].currency = "EUR";
  expect(() => from(product)).toThrow("Ambiguous");
  product.skus[1] = product.skus[0];
  expect(() => from(product)).toThrow("Ambiguous");
});

test("explicit shop perks override the Nitro tier; unsafe masks and other perks confer no discount", () => {
  const withPerks = (word: number | string) => ({ ...ME, premium_type: 0, perks: { active_perks_bitmask: [word] } });
  expect(shopDiscount({ ...ME, premium_type: 2, perks: undefined })).toBe(true);
  expect(shopDiscount({ ...withPerks(0), premium_type: 2 })).toBe(false);
  expect(shopDiscount(withPerks(1 << 18))).toBe(true);
  expect(shopDiscount(withPerks(String(1 << 24)))).toBe(true);
  for (const word of [1 << 23, "oops", -1, 2 ** 54]) expect(shopDiscount(withPerks(word))).toBe(false);
});

test("only supported secure provider links and public fields leave an owned server", () => {
  const [server] = personalServers("owned");
  const panel = "https://discord.shockbyte.com/server/1";
  expect(providerPanel({ ...server, provider_url: panel })).toBe(panel);
  for (const provider_url of ["http://discord.shockbyte.com", "https://other.invalid/?shockbyte.com", "https://notshockbyte.com",
    "https://user@discord.shockbyte.com", "https://discord.shockbyte.com:8080", "javascript:alert(1)"]) {
    expect(providerPanel({ ...server, provider_url })).toBeUndefined();
  }
  expect(ownerShare({ ...server, provider_type: "unrecognized" })).toBeUndefined();
  expect(ownerShare({ ...server, ip: "host;echo" })).toBeUndefined();
  expect(ownerShare({ ...server, provider_url: panel })).toEqual({ game_id: HOSTING.gameId, name: server.name, plan_name: server.plan_name,
    region_name: server.region_name, provider: "shockbyte", sku_id: HOSTING.small, ip: server.ip, port: server.port });
});

test("server name boundaries and forbidden characters", () => {
  expect(validServerName("S".repeat(32))).toBe(true);
  for (const text of ["S".repeat(33), "  ", "x/", "a\\b", "x\r\ny", "x\u202e"]) expect(validServerName(text)).toBe(false);
});

function start(mode?: string) {
  vi.stubGlobal("location", { search: mode ? `?mock&hosting=${mode}` : "?mock" });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
  const state = mock.createState();
  vi.spyOn(mock, "mockState").mockReturnValue(state);
  service.request.mockReset().mockImplementation(request);
  emit("READY", buildSnapshot(state));
  cacheGameRecords(hubGames);
  return state.hosting;
}

test("unassigned storefront and location reads are denied before transport", async () => {
  start();
  service.request.mockClear();
  await expect(hostingCatalog("en-US")).rejects.toMatchObject({ name: "AbortError" });
  await expect(hostingRegions()).rejects.toMatchObject({ name: "AbortError" });
  expect(service.request).not.toHaveBeenCalled();
});

test("a scheduled downgrade shows the renewal plan's price while keeping the current server and capacity", async () => {
  start("scheduled");
  const session = privatePanelSession(() => true);
  const { hosting } = await fetchSubscriptions(session);
  const members = await hostingMembers(session, hosting);
  expect(members[0].server).toMatchObject({ sku_id: HOSTING.big, max_players_count: 24 });
  const prices = (discount: boolean) => hostingRates(session, members, discount, "en-US", new AbortController().signal);
  expect((await prices(true)).get(hosting[0].id)).toBe(799);
  expect((await prices(false)).get(hosting[0].id)).toBe(999);
  members[0].target.renewalId = "999";
  expect((await prices(true)).has(hosting[0].id)).toBe(false);
});

test("a private billing read cannot grant the Shop, use a stale cached link or pair multiple servers with one plan", async () => {
  const state = start("owned");
  await refreshOwnedGameServers();
  const session = privatePanelSession(() => true);
  const { hosting } = await fetchSubscriptions(session);
  const [server] = state.servers;
  const inventory = (...game_servers: unknown[]) => service.request.mockResolvedValueOnce({ status: 200, body: { game_servers, max_game_servers: 5 } });
  inventory({ ...server, subscription_id: undefined });
  expect(await hostingMembers(session, hosting)).toEqual([]);
  inventory(server, { ...server, id: "44" });
  await expect(hostingMembers(session, hosting)).rejects.toThrow();
  inventory({ ...server, user_id: "45" });
  await expect(hostingMembers(session, hosting)).rejects.toThrow();
  emit("LOGOUT", null);
  vi.stubGlobal("location", { search: "?mock" });
  emit("READY", buildSnapshot(mock.createState()));
  inventory(server);
  const [member] = await hostingMembers(privatePanelSession(() => true), hosting);
  expect(member.server.id).toBe(server.id);
  await expect(refreshOwnedGameServers()).rejects.toMatchObject({ name: "AbortError" });
  expect(useOwnedGameServers.getState().servers).toEqual([]);
});

test.each(["blocked", "denied", "sold-out", "price", "limit", "auth", "closed", "reordered", "second"])("revalidate a new order: %s", async (reason) => {
  const hosting = start("second");
  await refreshOwnedGameServers();
  const [game] = await hostingCatalog("en-US");
  let open = true;
  const order = hostingOrder(game, game.plans[0], "Islet", reason === "sold-out" ? reason : HOSTING.region, undefined, () => open);
  expect(order.amount).toBe(799);
  if (reason === "second") {
    await order.revalidate();
    expect(order.canSubmit()).toBe(true);
    return;
  }
  if (reason === "auth") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
  if (reason === "closed") open = false;
  if (reason === "limit") hosting.maxServers = 0;
  if (reason === "blocked" || reason === "denied") hosting.mode = reason;
  if (reason === "price" || reason === "reordered") {
    const product = structuredClone(hostedProduct);
    if (reason === "price") product.skus[0].prices[4].country_prices.prices[0].amount++;
    else product.skus.reverse();
    service.request.mockResolvedValueOnce({ status: 200, body: { collections: [{ application_id: HOSTING.applicationId, products: [product] }] } });
  }
  await expect(order.revalidate()).rejects.toThrow();
  expect(service.request.mock.calls.every(([method]) => method === "GET")).toBe(true);
});

test("an upgrade survives a fresh read but not a replacement subscription or owner loss", async () => {
  const state = start("owned");
  await refreshOwnedGameServers();
  const [game] = await hostingCatalog("en-US"), [owner] = useOwnedGameServers.getState().servers;
  const members = await hostingMemberships(() => true);
  assert(owner.subscription_id);
  expect(members.get(owner.subscription_id)?.pending).toBe(false);
  const order = hostingOrder(game, game.plans[1], owner.name, owner.region_id, owner, () => true);
  expect(order.active).toMatchObject({ upgrade: true, subscriptionId: owner.subscription_id });
  await order.revalidate();
  expect(order.canSubmit()).toBe(true);
  state.servers[0].subscription_id = "42";
  await expect(order.revalidate()).rejects.toThrow();
  expect(order.canSubmit()).toBe(false);
  emit("GAME_SERVER_DELETE", { game_server_id: owner.id });
  expect(order.canSubmit()).toBe(false);
});
