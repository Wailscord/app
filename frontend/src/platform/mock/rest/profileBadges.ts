import emojiAssets from "@/markdown/emoji/assets.json";
import type { DirectoryBadge } from "@/views/profile/badges/directory";
import { ME } from "../fixtures/users";
import type { MockState } from "../state";
import { fail, noContent, notFound, ok, type Route } from "./core";

const options = new URLSearchParams(globalThis.location?.search);
const mode = options.get("badges");
const catalogs = new WeakMap<MockState, DirectoryBadge[]>();
const icon = (key: keyof typeof emojiAssets) => `https://cdn.discordapp.com/assets/${emojiAssets[key]}.svg`;

function catalog(state: MockState) {
  const existing = catalogs.get(state);
  if (existing) return existing;
  const badges: DirectoryBadge[] = !mode || mode === "empty" ? [] : [
    { badge_id: 1, name: "Nitro", owned: true, is_earnable: true, description: "Subscribe to Nitro.",
      simple_icon_url: icon("1f680"), current_tier: "Silver", next_tier: "Gold", obtained_at: "2026-06-15T12:00:00Z",
      tier_obtained_at: { Silver: "2026-09-15T12:00:00Z" }, progress: [{ current: 6, floor: 3, threshold: 12, progress_helper_text: "6 months until Gold" }],
      tiers: [
        { key: "Bronze", owned: true, milestone_text: "1 month", simple_icon_url: icon("1f949") },
        { key: "Silver", owned: true, milestone_text: "3 months", simple_icon_url: icon("1f948") },
        { key: "Gold", owned: false, milestone_text: "12 months", simple_icon_url: icon("1f947") },
      ] },
    { badge_id: 17, name: "Gifting", description: "Earn this badge by gifting Nitro to friends.", owned: true, is_earnable: true,
      simple_icon_url: icon("1f381"), current_tier: "Silver", next_tier: "Gold", previous_acked_tier: "Bronze", has_updates: true,
      obtained_at: "2026-10-12T12:00:00Z", info_label: "7 gifts", progress: [{ current: 7, floor: 5, threshold: 10, progress_helper_text: "3 gifts until Gold" }],
      tiers: [
        { key: "Bronze", name: "Bronze", owned: true, simple_icon_url: icon("1f380"), requirements: [{ threshold: 1 }], milestone_text: "1 gift" },
        { key: "Silver", name: "Silver", owned: true, simple_icon_url: icon("1f381"), requirements: [{ threshold: 5 }], milestone_text: "5 gifts", rarity: 2 },
        { key: "Gold", name: "Gold", owned: false, simple_icon_url: icon("1f3c6"), requirements: [{ threshold: 10 }], milestone_text: "10 gifts" },
        { key: "Diamond", name: "Diamond", owned: false, simple_icon_url: icon("1f48e"), requirements: [{ threshold: 25 }], milestone_text: "25 gifts" },
      ] },
    { badge_id: 14, name: "Completed a Quest", description: "Earn this badge by completing your first quest.", owned: true,
      has_updates: true, is_earnable: true, tiers: [], simple_icon_url: icon("1f3af"), obtained_at: "2026-12-19T13:14:00Z" },
    { badge_id: 11, name: "Early Supporter", owned: true, hidden: true, is_earnable: false, description: "Early Supporter",
      simple_icon_url: icon("1f31f"), tiers: [], rarity: 3 },
    { badge_id: 20, name: "Game Time", owned: true, is_earnable: true, simple_icon_url: icon("1f3ae"), description: "Play games on Discord.",
      current_tier: 1, next_tier: 2, progress: [{ current: 3, progress_helper_text: "2 hours left" }], tiers: [
        { key: 1, name: "Bronze", owned: true, simple_icon_url: icon("1f949"), milestone_text: "1 hour" },
        { key: 2, name: "Silver", owned: false, simple_icon_url: icon("1f948"), milestone_text: "5 hours", requirements: [{ threshold: 5 }] },
      ] },
    { badge_id: 12, name: "Server Booster", owned: false, is_earnable: true, description: "Boost a server.", tiers: [], simple_icon_url: icon("1f48e") },
    { badge_id: 16, name: "Orbs", owned: false, is_earnable: true, description: "Orbs Shop", tiers: [], simple_icon_url: icon("1f52e") },
  ];
  if (new URLSearchParams(globalThis.location?.search).has("void")) badges.push({ badge_id: 23, name: "The Void", owned: false, is_earnable: true, simple_icon_url: icon("1f573"),
    description: "Throw Orbs into The Void.", next_tier: 1, tiers: ([[1, "1f311"], [25, "1f312"], [100, "1f313"], [250, "1f314"], [1000, "1f315"]] as const).map(([threshold, moon], i) => ({ key: i + 1, name: `Void ${["I", "II", "III", "IV", "V"][i]}`, owned: false,
      simple_icon_url: icon(moon), milestone_text: `${threshold} Orbs`, requirements: [{ threshold }] })) });
  catalogs.set(state, badges);
  return badges;
}

const profileIDs = new Map([[1, "premium_tenure_3_month_v2"], [11, "early_supporter"], [14, "quest_completed"], [17, "gifting"], [20, "game_time"]]);
export function mockVisibleBadges(state: MockState) {
  return catalog(state).filter((badge) => badge.owned && !badge.hidden).map((badge) => {
    const id = profileIDs.get(badge.badge_id);
    if (!id) throw new Error("Missing mock profile badge id");
    const hash = badge.simple_icon_url?.split("/").at(-1)?.split(".")[0];
    if (!hash) throw new Error("Missing mock profile badge art");
    return { id, description: badge.name, icon: hash };
  });
}

export const profileBadgeRoutes: Route[] = [
  { method: "GET", pattern: /^\/users\/(\d+)\/badges$/, handler: ({ params: [id] }, state) => mode === "error" ? fail(503, 0, "Unavailable") :
    ok({ badges: id === ME.id ? catalog(state) : catalog(state).filter((badge) => badge.owned).map((badge) => ({ ...badge, hidden: false, has_updates: false })) }) },
  { method: "GET", pattern: /^\/users\/@me\/badges$/, handler: (_, state) =>
    mode === "error" ? fail(503, 0, "Unavailable") : ok({ badges: catalog(state) }) },
  { method: "GET", pattern: /^\/users\/@me\/badges\/(\d+)$/,
    matches: ({ params }) => params[0] !== "17" || options.get("gifts") !== "extras",
    handler: ({ params }, state) => {
      const badge = catalog(state).find((entry) => String(entry.badge_id) === params[0]);
      return badge ? ok(badge) : notFound("Badge");
    } },
  { method: "POST", pattern: /^\/users\/@me\/badges\/(\d+)\/acknowledge$/, handler: ({ params }, state) => {
    if (mode === "ack-error") return fail(503, 0, "Unavailable");
    const badges = catalog(state);
    const index = badges.findIndex((entry) => String(entry.badge_id) === params[0]);
    if (index < 0) return notFound("Badge");
    badges[index] = { ...badges[index], has_updates: false, previous_acked_tier: null };
    return noContent();
  } },
  { method: "PATCH", pattern: /^\/users\/@me\/badges\/settings$/, handler: ({ body }, state) => {
    if (mode === "save-error") return fail(503, 0, "Unavailable");
    const badges = catalog(state);
    const owned = badges.filter((badge) => badge.owned && badge.badge_id !== 22);
    const hidden = body.hidden_badges ?? owned.filter((badge) => badge.hidden).map((badge) => badge.badge_id);
    const invalid = () => fail(400, 50035, "Invalid badge settings");
    if (!Array.isArray(hidden) || hidden.length !== new Set(hidden).size ||
      hidden.some((id) => !owned.some((badge) => badge.badge_id === id) || id === 1)) return invalid();
    const visible = owned.filter((badge) => !hidden.includes(badge.badge_id)).map((badge) => badge.badge_id);
    const order = body.display_order ?? visible;
    if (!Array.isArray(order) || order.length !== visible.length || order.length !== new Set(order).size ||
      order.some((id) => !visible.includes(id))) return invalid();
    const ids = [...order, ...hidden];
    const sorted = owned.sort((a, b) => ids.indexOf(a.badge_id) - ids.indexOf(b.badge_id))
      .map((badge) => ({ ...badge, hidden: hidden.includes(badge.badge_id) }));
    catalogs.set(state, [...sorted, ...badges.filter((badge) => !badge.owned)]);
    return noContent();
  } },
];
