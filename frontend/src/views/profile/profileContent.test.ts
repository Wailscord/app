import { afterEach, expect, test, vi } from "vitest";
import { emit, upsertUser } from "@/stores";
import { murmurhash3 } from "@/utils/murmurhash";
import { idFromTimestamp } from "@/utils/snowflake";
import { loadProfile } from "./profileStore";
import { acceptProfileContent, acknowledgeProfileSection, canViewWishlist, fetchProfileWishlist, getProfileContent, profileWidgets, unreadWidgets } from "./profileContent";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { request }, AppService: {}, proxied: (url: string) => url }));
const user = { id: "2", username: "nova", discriminator: "0", avatar: null, global_name: "Nova" };
const ack = Date.parse("2026-07-12T00:00:00Z");
const at = (delta: number) => new Date(ack + delta).toISOString();
const marker = (delta: number) => ({ acked_at: at(delta) });
const widget = { id: idFromTimestamp(ack + 1), updated_at: at(1), data: { type: "application", application_id: "8" } };
const profile = {
  user, widgets: [widget], wishlist_settings: { "30": { visibility: 1, updated_at: at(2) } },
  profile_read_state: { sections: { widgets: marker(0), wishlist: marker(0) } },
};
const row = { sku_id: "50", sku_name: "A", sku_product_line: 1, added_at: at(2), sku: { id: "50" } };
const list = { id: "30", user_id: user.id, wishlist_items: [row] };
const content = () => getProfileContent(user.id);
const fetchList = () => fetchProfileWishlist(user.id);
const readBoard = () => acknowledgeProfileSection(user.id, "widgets");
const readList = () => acknowledgeProfileSection(user.id, "wishlist");
function ready(bucket = 1, flags = 0, patch = {}) {
  const assignments = ["2026-12-profile-widget-read-state", "2026-10-profile-read-state"].map((name) => [murmurhash3(name), bucket, flags]);
  emit("READY", { user: { id: "1", username: "local" }, users: [user], guilds: [], relationships: [{ id: user.id, type: 1, user }],
    country_code: "SK", apex_experiments: { assignments: { 1: { "1": { assignments } } } }, ...patch });
  upsertUser(user);
}
function reply(body: unknown, status = 200) { request.mockResolvedValueOnce({ status, body }); }
function later() {
  let finish!: (body: unknown) => void;
  request.mockReturnValueOnce(new Promise((resolve) => { finish = (body) => resolve({ status: 200, body }); }));
  return finish;
}
afterEach(() => { emit("LOGOUT", null); request.mockReset(); });

test("Board filters invalid IDs and unsupported widgets, keeps the first game and saved clips", () => {
  const game = { game_id: "10", tags: ["casual"], comment: "first" };
  const clip = { id: "20", file_id: "21" };
  expect(profileWidgets([null, { ...widget, id: "1/notes" }, { ...widget, data: { type: "bio" } },
    { ...widget, data: { type: "favorite_games", games: [game, { ...game, comment: "second" }, { game_id: "invalid" }] } },
    { id: "22", data: { type: "clips_gallery", clips: [clip, { id: "23" }, { file_id: "24" }] } },
  ])).toEqual([{ ...widget, data: { type: "favorite_games", games: [game] } }, { id: "22", data: { type: "clips_gallery", clips: [clip] } }]);
});

test("the New marker follows the snowflake, but an edit to a previously seen widget still needs an ACK", async () => {
  ready();
  const old = { ...widget, id: idFromTimestamp(ack) };
  acceptProfileContent({ ...profile, widgets: [old] });
  const widgets = profileWidgets([old, { ...widget, updated_at: at(-1) }]);
  expect(unreadWidgets(widgets, ack).map((w) => w.id)).toEqual([widget.id]);
  expect(unreadWidgets(widgets, undefined)).toEqual([]);
  const done = later();
  const one = readBoard(), two = readBoard();
  expect(request.mock.calls).toEqual([["PUT", "/users/@me/profile-read-states/2", null, { sections: ["widgets"] }]]);
  done({ sections: { widgets: marker(1) } });
  await Promise.all([one, two]);
  await readBoard();
  expect(request).toHaveBeenCalledTimes(1);
  expect(content()?.read).toEqual({ widgets: ack + 1, wishlist: ack });
});

test("modal and sidebar share a country-scoped fetch, not the current user's wishlist", async () => {
  ready();
  reply(profile);
  await loadProfile(user.id, null, false, "popout");
  const done = later();
  const one = fetchList(), two = fetchList();
  await readList();
  expect(request.mock.calls.slice(1)).toEqual([["GET", "/wishlists/30", { source: ["user_profile"], country_code: ["SK"] }, undefined]]);
  done(list);
  await Promise.all([one, two]);
  expect(content()?.wishlist?.value).toEqual(list);
  reply({ sections: { wishlist: marker(4), widgets: marker(-1) } });
  await readList();
  expect(request).toHaveBeenLastCalledWith("PUT", "/users/@me/profile-read-states/2", null, { sections: ["wishlist"] });
  emit("USER_PROFILE_UPDATE", { user });
  expect(content()).toBeUndefined();
  acceptProfileContent(profile);
  expect(content()?.read).toEqual({ widgets: ack, wishlist: ack + 4 });
});

test.each([[0, 0, 1], [1, 0, 1], [1, 8, 0], [-1, 0, 0], [2, 0, 0]])("assignment %i flags %i permits %i Board writes", async (bucket, flags, calls) => {
  ready(bucket, flags);
  acceptProfileContent(profile);
  reply({ sections: { widgets: marker(3) } });
  await readBoard();
  expect(request).toHaveBeenCalledTimes(calls);
});

test("missing state never triggers an ACK, but missing section markers allow the first wishlist ACK only", async () => {
  ready();
  acceptProfileContent({ ...profile, profile_read_state: undefined });
  reply(list);
  await fetchList();
  await readList(); await readBoard();
  expect(request).toHaveBeenCalledTimes(1);
  acceptProfileContent({ ...profile, profile_read_state: { sections: { widgets: { acked_at: "bad" } } } });
  reply({ sections: { wishlist: marker(3) } });
  await readBoard(); await readList();
  expect(request).toHaveBeenCalledTimes(2);
  expect(content()?.read).toEqual({ wishlist: ack + 3 });
});

test("a failed read does not mark widgets seen or retry until another visit", async () => {
  ready(); acceptProfileContent(profile);
  reply({ code: 0, message: "unavailable" }, 503);
  await expect(readBoard()).rejects.toThrow();
  expect(content()?.read?.widgets).toBe(ack);
  reply({ sections: { widgets: marker(3) } });
  await readBoard();
  expect(content()?.read?.widgets).toBe(ack + 3);
});

test("private, self, bot, ignored and blocked profiles expose no Board or wishlist", async () => {
  ready();
  acceptProfileContent({ ...profile, private: true });
  expect(content()).toBeUndefined();
  acceptProfileContent({ ...profile, user: { ...user, bot: true } });
  expect(content()).toBeUndefined();
  acceptProfileContent({ ...profile, user: { ...user, id: "1" } });
  expect(getProfileContent("1")).toBeUndefined();
  acceptProfileContent(profile);
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: user.id });
  expect(content()).toBeUndefined();
  acceptProfileContent(profile);
  expect(content()).toBeUndefined();
  emit("RELATIONSHIP_UNIGNORE_USER_SUCCESS", { userId: user.id });
  emit("RELATIONSHIP_ADD", { id: user.id, type: 2 });
  acceptProfileContent(profile);
  await fetchList(); await readList(); await readBoard();
  expect(request).not.toHaveBeenCalled();
});

test("only the first public wishlist is eligible and a private list does not suppress Board", async () => {
  ready();
  acceptProfileContent({ ...profile, wishlist_settings: { "30": { visibility: 0 }, "31": { visibility: 1 } } });
  await fetchList(); await readList();
  expect(content()?.widgets).toEqual([widget]);
  expect(content()?.wishlist).toBeUndefined();
  expect(request).not.toHaveBeenCalled();
});

test("DM privacy, teen status and per-application friendship changes control list eligibility", () => {
  const teen = { ...user, nsfw_allowed: false };
  const game = { id: user.id, application_id: "80", type: 1 };
  ready(1, 0, { relationships: [], game_relationships: [game] });
  expect(canViewWishlist(user)).toBe(true);
  expect(canViewWishlist(teen)).toBe(false);
  emit("GAME_RELATIONSHIP_ADD", { ...game, application_id: "81" });
  emit("GAME_RELATIONSHIP_REMOVE", game);
  expect(canViewWishlist(user)).toBe(true);
  emit("GAME_RELATIONSHIP_ADD", { ...game, application_id: "81", type: 4 });
  expect(canViewWishlist(user)).toBe(false);
  const guilds = [{ id: "10", members: [{ user, user_id: user.id, roles: [] }] }];
  ready(1, 0, { guilds, relationships: [] });
  expect(canViewWishlist(user)).toBe(true);
  expect(canViewWishlist(teen)).toBe(false);
  ready(1, 0, { guilds, relationships: [], game_relationships: [game], user_settings: { privacy: {
    restrictedGuildIds: ["10"], allowGameFriendDmsInDiscord: { value: false },
  } } });
  expect(canViewWishlist(user)).toBe(false);
  emit("RELATIONSHIP_ADD", { id: user.id, type: 1 });
  expect(canViewWishlist(teen)).toBe(true);
});

test.each([{ user_id: "8" }, { id: "31" }, { wishlist_items: [{ ...row, sku: { id: "51" } }] }, { wishlist_items: null }])("rejects unrelated wishlist data and allows a later fetch: %j", async (patch) => {
  ready(); acceptProfileContent(profile);
  reply({ ...list, ...patch });
  await fetchList(); await readList();
  expect(content()?.wishlist?.value).toBeUndefined();
  expect(request).toHaveBeenCalledTimes(1);
  reply(list); await fetchList();
  expect(content()?.wishlist?.value).toEqual(list);
});

test("a later settings revision supersedes a pending GET and cannot ACK stale items", async () => {
  ready(); acceptProfileContent(profile);
  const finish = later(), old = fetchList();
  acceptProfileContent({ ...profile, wishlist_settings: { "30": { visibility: 1, updated_at: at(6) } } });
  finish(list); await old; await readList();
  expect(content()?.wishlist?.value).toBeUndefined();
  expect(request).toHaveBeenCalledTimes(1);
});

test.each(["READY", "AUTH_SESSION_CHANGE", "LOGOUT"])("late GET and PUT replies cannot cross %s", async (event) => {
  ready(); acceptProfileContent(profile);
  const get = later(), loading = fetchList();
  const put = later(), saving = readBoard().catch(() => undefined);
  if (event !== "READY") emit(event, {});
  ready(); acceptProfileContent(profile);
  get(list); put({ sections: { widgets: marker(9) } });
  await Promise.all([loading, saving]);
  expect(content()?.read?.widgets).toBe(ack);
  expect(content()?.wishlist?.value).toBeUndefined();
});
