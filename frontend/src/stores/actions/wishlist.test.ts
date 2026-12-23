import { afterEach, expect, test, vi } from "vitest";
import { emit } from "@/stores";
import { changeWishlist, loadMyWishlist, nitroWishlistSku, observeMyWishlist, useMyWishlist, wishlistSuggestions } from "./wishlist";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, AppService: {}, proxied: (url: string) => url }));
const user = { id: "1", username: "local", discriminator: "0", avatar: null, global_name: "Local" };
const profile = (visibility = 0) => ({ user, wishlist_settings: { "30": { visibility }, "31": { visibility: 1 } } });
const list = (...ids: string[]) => ({ id: "30", user_id: user.id, wishlist_items: ids.map((sku_id) => ({ sku_id, sku_name: sku_id, sku_product_line: 7, sku: { id: sku_id } })) });
const state = useMyWishlist.getState;
const order = () => state().list?.wishlist_items.map((row) => row.sku_id);
function ready(country_code?: string) { emit("READY", { user, users: [], guilds: [], country_code }); }
function reply(body: unknown, status = 200) { request.mockResolvedValueOnce({ status, body }); }
function defer() {
  let finish!: (body: unknown) => void;
  request.mockReturnValueOnce(new Promise((resolve) => { finish = (body) => resolve({ status: 200, body }); }));
  return finish;
}
async function loaded(country_code?: string) {
  ready(country_code);
  observeMyWishlist(profile());
  reply(list("50", "51", "52"));
  await loadMyWishlist();
  request.mockClear();
}
afterEach(() => { emit("LOGOUT", null); request.mockReset(); });

test("owner profiles seed only their own first list and hearts join the same authenticated read", async () => {
  ready("SK");
  observeMyWishlist({ ...profile(1), user: { ...user, id: "2" } });
  observeMyWishlist(profile());
  const finish = defer();
  const one = loadMyWishlist(), two = loadMyWishlist();
  finish(list("50"));
  await Promise.all([one, two]);
  expect(request.mock.calls).toEqual([["GET", "/wishlists/30", { source: ["user_profile"], country_code: ["SK"] }, undefined]]);
  expect(state().settings?.visibility).toBe(0);
  expect(order()).toEqual(["50"]);
});

test("first heart creates the list without a guessed ID, region or gateway and refreshes privacy", async () => {
  ready();
  reply({ user });
  expect(await loadMyWishlist()).toBeUndefined();
  reply(list(nitroWishlistSku)); reply(profile());
  await changeWishlist(state(), { kind: "add", sku: nitroWishlistSku });
  expect(request.mock.calls[1]).toEqual(["POST", "/users/@me/wishlist/items", null, { sku_id: nitroWishlistSku }]);
  expect(request.mock.calls[2].slice(0, 2)).toEqual(["GET", "/users/1/profile"]);
  observeMyWishlist({ user });
  expect(state().settings).toMatchObject({ id: "30", visibility: 0 });
  expect(order()).toEqual([nitroWishlistSku]);
  expect(state().version).toBe(1);
});

test("the country is a body field on add and query on remove; stale snapshots cannot undo other items", async () => {
  await loaded("SK");
  const before = state();
  reply(list("53", "50", "51", "52"));
  await changeWishlist(before, { kind: "add", sku: "53" });
  await expect(changeWishlist(before, { kind: "remove", sku: "50" })).rejects.toMatchObject({ name: "AbortError" });
  reply(list("50", "51", "52"));
  await changeWishlist(state(), { kind: "remove", sku: "53" });
  expect(request.mock.calls).toEqual([
    ["POST", "/users/@me/wishlist/items", null, { country_code: "SK", sku_id: "53" }],
    ["DELETE", "/users/@me/wishlists/30/items/53", { country_code: ["SK"] }, undefined],
  ]);
  expect(state().version).toBe(2);
});

test.each([
  ["50", "52", ["51", "52", "50"], "52", null],
  ["52", "50", ["52", "50", "51"], null, "50"],
  ["52", "51", ["50", "52", "51"], "50", "51"],
] as const)("reorder %s onto %s posts its final neighbors", async (sku, target, ids, previous_sku_id, next_sku_id) => {
  await loaded("SK");
  const finish = defer();
  const pending = changeWishlist(state(), { kind: "move", sku, target });
  expect(order()).toEqual(ids);
  await expect(changeWishlist(state(), { kind: "add", sku: "53" })).rejects.toMatchObject({ name: "AbortError" });
  expect(request.mock.calls).toEqual([["PATCH", `/users/@me/wishlists/30/items/${sku}`, null, { previous_sku_id, next_sku_id, country_code: "SK" }]]);
  finish(list(...ids));
  await pending;
  expect(order()).toEqual(ids);
  expect(state().pending).toBe(false);
});

test("failed edits restore the original order; responses for a different list or SKU are not accepted", async () => {
  await loaded();
  reply({ message: "error" }, 503);
  await expect(changeWishlist(state(), { kind: "move", sku: "51", target: "50" })).rejects.toThrow();
  reply({ ...list("50"), id: "33" });
  await expect(changeWishlist(state(), { kind: "remove", sku: "52" })).rejects.toThrow();
  reply(list("50", "51", "52"));
  await expect(changeWishlist(state(), { kind: "add", sku: "53" })).rejects.toThrow();
  expect(order()).toEqual(["50", "51", "52"]);
  expect(state().version).toBe(0);
});

test("visibility is not published until a matching profile confirms it; refresh failure blocks edits", async () => {
  await loaded("SK");
  reply(list("50", "51", "52"));
  const finish = defer();
  const pending = changeWishlist(state(), { kind: "visibility", visibility: 1 });
  expect(state().settings?.visibility).toBe(0);
  finish(profile(1)); await pending;
  expect(state().settings?.visibility).toBe(1);
  expect(request.mock.calls[0]).toEqual(["PATCH", "/users/@me/wishlists/30", null, { country_code: "SK", visibility: 1 }]);
  reply(list("50")); reply({ ...profile(), user: { id: "2" } });
  await expect(changeWishlist(state(), { kind: "visibility", visibility: 0 })).rejects.toThrow();
  expect(state().settings).toBeUndefined();
  await expect(changeWishlist(state(), { kind: "remove", sku: "50" })).rejects.toMatchObject({ name: "AbortError" });
  reply(profile()); reply(list("50"));
  await loadMyWishlist();
  expect(state().settings?.visibility).toBe(0);
});

test("an invalid profile or foreign list is not treated as an empty editable list", async () => {
  ready();
  reply({ user, wishlist_settings: { "30/extra": {} } });
  await expect(loadMyWishlist()).rejects.toThrow();
  reply(profile()); reply({ ...list("52"), user_id: "2" });
  await expect(loadMyWishlist()).rejects.toThrow();
  expect(state().loaded).toBe(false);
  await expect(changeWishlist(state(), { kind: "add", sku: "52" })).rejects.toThrow();
  expect(request.mock.calls.map(([method]) => method)).toEqual(["GET", "GET", "GET"]);
});

test.each(["READY", "AUTH_SESSION_CHANGE", "LOGOUT"])("%s discards late writes and queued read results", async (event) => {
  await loaded();
  const finish = defer();
  const write = changeWishlist(state(), { kind: "remove", sku: "50" });
  const reset = () => event === "READY" ? ready() : emit(event, {});
  reset(); finish(list("51", "52"));
  await expect(write).rejects.toMatchObject({ name: "AbortError" });
  expect(state().list).toBeUndefined();
  ready(); observeMyWishlist(profile());
  const done = defer();
  const read = loadMyWishlist(); reset(); done(list("52"));
  await expect(read).rejects.toMatchObject({ name: "AbortError" });
  expect(state().loaded).toBe(false);
});

test("suggestions send only scoped apps once, discard unrelated SKUs and prepend Nitro only after success", async () => {
  ready("SK");
  const sku = { id: "52", name: "Moon", application_id: "70", product_line: 7 };
  reply({ skus: [sku, { ...sku }, { ...sku, id: "53", application_id: "90" }] });
  const [result] = await Promise.all([wishlistSuggestions(["71", "70", "71"]), wishlistSuggestions(["70", "71"])]);
  expect(result.wishlist_items.map((item) => item.sku_id)).toEqual([nitroWishlistSku, "52"]);
  expect(request.mock.calls).toEqual([["GET", "/wishlist/gift-recommendations", { application_ids: ["70", "71"], user_ids: ["1"],
    localize: ["true"], max_recommendations: ["15"], country_code: ["SK"] }, undefined]]);
  reply({ message: "retry" }, 503);
  await expect(wishlistSuggestions(["70", "71"])).rejects.toThrow();
});
