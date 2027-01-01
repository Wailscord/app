import { savedBoardClip } from "../clips";
import { GAME_COMMERCE_FIXTURE as game } from "../fixtures/gameCommerce";
import { HUB_FIXTURE as hub, hubApplications, hubGames } from "../fixtures/guildSpace";
import { ME, U } from "../fixtures/users";
import { ownerSettings, ownerWishlistRoutes } from "./wishlist";
import { wishlistCollectibles } from "./shop";
import type { MockState } from "../state";
import { DAY, HOUR, NOW, iso, sf } from "../util";
import { fail, isRecord, ok, q1, type Route } from "./core";

const activityMode = new URLSearchParams(globalThis.location?.search).has("memberActivity") ? "app" : null;
const mode = () => new URLSearchParams(globalThis.location?.search).get("profileContent") ?? activityMode;
const listId = sf(NOW - 5 * DAY, 486);
const updated = iso(NOW - HOUR);
const read = new WeakMap<MockState, Record<string, { acked_at: string }>>();
function sections(state: MockState) {
  const acked_at = iso(mode() === "stale" ? NOW : NOW - DAY);
  return read.get(state) ?? { wishlist: { acked_at }, widgets: { acked_at } };
}

const application = { id: sf(NOW - 3 * HOUR, 462), updated_at: updated, data: { type: "application", application_id: game.applicationId } };
const favorites = { id: sf(NOW - 2 * HOUR, 463), updated_at: updated, data: { type: "favorite_games", games: [
  { game_id: game.gameId, tags: ["casual", "love_it"], comment: "Exploring the valley with friends." },
  { game_id: game.gameId, comment: "Duplicate" }, { game_id: hub.gameOne, tags: ["open_to_play"] }, { game_id: hub.gameTwo },
] } };
const current = { id: sf(NOW - HOUR, 464), updated_at: updated, data: { type: "current_games", games: [{ game_id: hub.gameTwo, comment: "Building a new farm." }] } };
const old = { id: sf(NOW - 3 * DAY, 465), updated_at: iso(NOW - 2 * DAY), data: { type: "played_games", games: [{ game_id: hub.gameOne }] } };
const clips = { id: sf(NOW - HOUR, 466), updated_at: updated, data: { type: "clips_gallery", clips: ["Final rally", "Match point"].map((title, i) => ({
  id: sf(NOW - 2 * HOUR, 480 + i), file_id: sf(NOW - 2 * HOUR, 490 + i), title,
  video_url: `https://cdn.discordapp.com/attachments/board/rally.mp4?sequence=${i}`,
  thumbnail_url: `https://cdn.discordapp.com/attachments/board/rally-${i}.png`,
})) } };
const expanded = [clips, { ...current, data: { ...current.data, games: [
  { game_id: game.gameId, tags: ["expert", "love_it", "open_to_play", "looking_for_group", "open_to_teach", "looking_to_discuss"] },
  { game_id: hub.gameOne }, { game_id: hub.gameTwo },
] } }, { ...old, data: { ...old.data, games: [
  game.gameId, hub.gameOne, hub.gameTwo, "383226320970055681", "412349175045914625", "777000000000000064",
  "356875570916753438", "1400000000000081812", "1400000000000081813",
].map((game_id) => ({ game_id })) } }];

const boards = new WeakMap<MockState, unknown[]>();
function ownerBoard(state: MockState) {
  const saved = boards.get(state);
  if (saved) return saved;
  const favorite = { ...favorites, data: { type: "favorite_games", games: favorites.data.games.slice(0, 1) } };
  switch (mode()) {
    case "owner": return [current, favorite];
    case "board": case "board-error": return [current, favorite, clips];
    case "board-playing": return [favorite, current];
    case "board-app": return [application, current];
    case "board-clips": return [clips, current];
    default: return [];
  }
}

function saveClips(state: MockState, rows: unknown) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 4) return;
  const previous = new Map<string, Record<string, unknown>>();
  for (const widget of ownerBoard(state)) {
    if (!isRecord(widget) || !isRecord(widget.data) || widget.data.type !== "clips_gallery" || !Array.isArray(widget.data.clips)) continue;
    for (const item of widget.data.clips) if (isRecord(item) && typeof item.id === "string") previous.set(item.id, item);
  }
  const ids = new Set<string>(), localIds = new Set<string>();
  const result = [];
  for (const item of rows) {
    if (!isRecord(item) || "video_url" in item || "thumbnail_url" in item) return;
    const { game_id, local_clip_id, title } = item;
    if (title != null && (typeof title !== "string" || title.length > 200)) return;
    if (local_clip_id != null) {
      if (typeof local_clip_id !== "string" || localIds.has(local_clip_id)) return;
      localIds.add(local_clip_id);
    }
    if ("upload_filename" in item) {
      if (typeof item.upload_filename !== "string" || "id" in item || "file_id" in item) return;
      const uploaded = savedBoardClip(item.upload_filename);
      if (!uploaded || uploaded.applicationId !== game_id || uploaded.localId !== local_clip_id || ids.has(uploaded.id)) return;
      ids.add(uploaded.id);
      result.push({ id: uploaded.id, file_id: uploaded.file_id, game_id, local_clip_id, title, video_url: uploaded.url });
    } else {
      if (typeof item.id !== "string" || ids.has(item.id)) return;
      const saved = previous.get(item.id);
      if (!saved || saved.file_id !== item.file_id || saved.game_id !== game_id || saved.local_clip_id !== local_clip_id) return;
      ids.add(item.id);
      result.push({ ...saved, title });
    }
  }
  return result;
}

function updateBoard(state: MockState, rows: unknown) {
  if (mode() === "board-error") return fail(503, 0, "Board unavailable");
  if (!Array.isArray(rows) || rows.length > 10) return fail(400, 50035, "Invalid Board");
  const widgets = [];
  let gallery = false;
  for (const row of rows) {
    if (!isRecord(row) || !isRecord(row.data)) return fail(400, 50035, "Invalid widget");
    let data = row.data;
    if (data.type === "clips_gallery") {
      const clips = !gallery && saveClips(state, data.clips);
      if (!clips) return fail(400, 50035, "Invalid clips gallery");
      gallery = true;
      data = { type: "clips_gallery", clips };
    }
    widgets.push({ id: row.id ?? sf(Date.now(), widgets.length + 500), updated_at: iso(Date.now()), data });
  }
  boards.set(state, widgets);
  return ok({ widgets });
}

export function mockProfileContent(id: string, state: MockState) {
  const variant = mode();
  if (id === ME.id) return { wishlist_settings: ownerSettings(state), widgets: ownerBoard(state) };
  if (!variant || id !== U.nova.id) return;
  const widgets = variant === "wishlist" ? [] : variant === "one" ? [favorites] : variant === "app" ? [application] :
    variant === "expanded" ? expanded : [old, application, favorites, current];
  const hasList = !["one", "many", "app"].includes(variant);
  return {
    private: variant === "private", widgets,
    profile_read_state: variant === "no-ack" ? undefined : { sections: sections(state) },
    wishlist_settings: hasList ? { [listId]: { visibility: variant === "hidden" ? 0 : 1, updated_at: updated } } : {},
  };
}

function wishlist(state: MockState) {
  const nitro = { id: "521847234246082599", application_id: "521842831262875670", type: 5, name: "Nitro", product_line: 1 };
  const products = state.gameCommerce.listings.map(({ sku }) => ({ sku_id: sku.id, sku_name: sku.name, sku_product_line: 14,
    added_at: sku.id === game.skuId ? updated : iso(NOW - 2 * DAY), sku: { ...sku, product_line: 14 }, is_owned: false }));
  const extras = mode() === "full" ? wishlistCollectibles.filter((sku) => !state.shop.purchases.has(sku.id)).map((sku) => ({
    sku_id: sku.id, sku_name: sku.name, sku_product_line: 7, sku, added_at: updated, is_owned: false,
  })) : [];
  const owned = Array.from(state.shop.purchases.values(), ({ sku_id, items, name }) => ({
    sku_id, sku_name: name, sku_product_line: 7, collectibles_item: items?.[0], added_at: updated, is_owned: true,
    sku: { id: sku_id, application_id: "1096190356233670716", name, product_line: 7, type: 2 },
  }));
  return {
    id: listId, user_id: U.nova.id, applications: hubApplications.filter((app) => app.id === game.applicationId),
    wishlist_items: mode() === "empty" ? [] : [
      { sku_id: nitro.id, sku_name: nitro.name, sku_product_line: 1, sku: nitro, added_at: updated, is_owned: false, shop_unpublished_at: iso(NOW + 7 * DAY) },
      ...products, ...extras, ...owned,
    ],
  };
}

const value = (key: string, numeric = false) => ({ value_type: "data", presentation_type: numeric ? "number" : "text", value: key });
const surfaces = {
  activity_accessory: { layout: "activity_accessory_stat", components: { stat: { fields: {
    text: value("wins", true), label: { value_type: "custom_string", presentation_type: "text", value: "Wins" },
  } } } },
  mini_profile: { layout: "mini_profile_contained_stat", components: { stat: { fields: {
    text: value("wins", true), label: { value_type: "custom_string", presentation_type: "text", value: "Wins" },
  } } } },
  widget_top: { layout: "widget_top_contained", components: { title: { fields: { text: value("username") } } } },
  widget_bottom: { layout: "widget_bottom_stats", components: { stat_1: { fields: {
    value: value("wins", true), label: { value_type: "custom_string", presentation_type: "text", value: "Wins" },
  } } } },
};

const featuredApp = {
  ...hubApplications.find((app) => app.id === game.applicationId), id: game.applicationId,
  parent_id: game.parentId, connection_entrypoint_url: "https://example.invalid/moonvale/link",
};
const config = {
  application_id: game.applicationId, config_id: "1",
  surfaces: { ...surfaces, add_widget_preview: { layout: "add_widget_preview_contained", components: {
    contained_image: { fields: { image: { value_type: "application_asset", presentation_type: "image", value: "cover" } } },
  } } },
  resolved_assets: [{ key: "cover", asset_id: "1400000000000081822", metadata: { width: 256 } }],
};

export const profileContentRoutes: Route[] = [
  ...ownerWishlistRoutes,
  { method: "PUT", pattern: /^\/users\/@me\/widgets$/, handler: (r, s) => updateBoard(s, r.body.widgets) },
  { method: "GET", pattern: /^\/users\/@me\/widgets\/suggested-games$/, handler: () => ok({
    suggested_games: [hub.gameOne, hub.gameTwo, game.gameId], suggested_wishlist_games: [game.gameId, hub.gameOne, hub.gameTwo],
  }) },
  { method: "GET", pattern: /^\/games\/autocomplete$/, handler: (r) => {
    const term = q1(r, "q")?.trim().toLowerCase();
    if (!term || q1(r, "filter_group") !== "default") return fail(400, 50035, "Missing query");
    return ok(hubGames.filter((item) => item.name.toLowerCase().includes(term)).map(({ id, name, media }) =>
      ({ id, name, icon: media?.icon, platform_availability: ["desktop"] })));
  } },
  { method: "GET", pattern: /^\/widget-configs\/featured$/, handler: () => ok({
    applications: [featuredApp], configs: { [game.applicationId]: [config] },
  }) },
  { method: "GET", pattern: /^\/widget-configs\/developer$/, handler: () => ok({ applications: [], configs: {} }) },
  { method: "GET", pattern: /^\/users\/@me\/activities\/statistics\/applications$/, handler: () => ok([
    { application_id: game.gameId, last_played_at: updated, total_duration: 3600 },
  ]) },
  { method: "GET", pattern: /^\/wishlists\/(\d+)$/, matches: (r) => !!mode() && r.params[0] === listId, handler: (r, s) => {
    if (q1(r, "source") !== "user_profile") return fail(400, 50035, "Missing source");
    return mode() === "error" ? fail(503, 0, "Wishlist unavailable") : ok(wishlist(s));
  } },
  { method: "PUT", pattern: /^\/users\/@me\/profile-read-states\/(\d+)$/, matches: (r) => !!mode() && r.params[0] === U.nova.id, handler: (r, s) => {
    const keys = r.body.sections;
    if (!Array.isArray(keys) || keys.length !== 1 || !["widgets", "wishlist"].includes(keys[0])) return fail(400, 50035, "Invalid section");
    if (mode() === "ack-error") return fail(503, 0, "Profile read state unavailable");
    const marker = { [keys[0]]: { acked_at: iso(Date.now()) } };
    read.set(s, { ...sections(s), ...marker });
    return ok({ sections: marker });
  } },
  { method: "GET", pattern: /^\/users\/(\d+)\/application-identities$/, matches: (r) => r.params[0] === ME.id || (!!mode() && r.params[0] === U.nova.id), handler: (r) => {
    if (q1(r, "with_profiles") !== "true") return fail(400, 50035, "Missing profiles");
    const username = r.params[0] === ME.id ? ME.username : "nova";
    return ok({ identities: [{ application_id: game.applicationId, profile: { username, data: { primary: { wins: 12 } } } }] });
  } },
  { method: "POST", pattern: /^\/applications\/(\d+)\/widget\/refresh$/, matches: (r) => r.params[0] === game.applicationId, handler: () => ok(null, 202) },
  { method: "GET", pattern: /^\/applications\/(\d+)\/widget-configs$/, matches: (r) => r.params[0] === game.applicationId,
    handler: () => ok([config]) },
];
