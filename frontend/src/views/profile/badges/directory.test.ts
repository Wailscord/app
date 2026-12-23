import { expect, test } from "vitest";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { acknowledgeBadge, badgeArt, badgeChanges, badgeLayout, canReorder, fetchBadges, moveBadge, progressMeter, toggleBadge,
  type DirectoryBadge } from "./directory";

const badge: DirectoryBadge = {
  badge_id: 17, name: "Gifting", owned: true, has_updates: true, current_tier: 1, next_tier: 2,
  tiers: [{ key: 1, owned: true }, { key: 2, owned: false, requirements: [{ threshold: 25 }] }],
  progress: [{ current: 7, floor: 5, threshold: 10 }],
};

function panel(read: () => unknown): PrivatePanelSession {
  return { account: "1", assertCurrent() {}, async request<T>(method: string) {
    if (method === "GET") return read() as T;
    if (method !== "POST") throw new Error("Unexpected request");
    return undefined as T;
  } };
}

test("a partial or ambiguous catalog cannot become the replacement profile layout", async () => {
  for (const id of [-1, 0, 24, 17, 1.5, "1/acknowledge"]) {
    await expect(fetchBadges(panel(() => ({ badges: [badge, { ...badge, badge_id: id }] })))).rejects.toThrow();
  }
  const stale = panel(() => ({ badges: [badge] }));
  stale.assertCurrent = () => { throw new DOMException("Closed", "AbortError"); };
  await expect(fetchBadges(stale)).rejects.toMatchObject({ name: "AbortError" });
});

test("ACK success survives a failed or mismatched detail refresh without replacing the selected badge", async () => {
  for (const read of [() => { throw new Error("Unavailable"); }, () => ({ ...badge, badge_id: 1, name: "Nitro" })]) {
    const result = await acknowledgeBadge(panel(read), badge);
    expect(result).toMatchObject({ name: "Gifting", has_updates: false, badge_id: 17 });
  }
  const stale = panel(() => { stale.assertCurrent = () => { throw new DOMException("Closed", "AbortError"); }; return badge; });
  await expect(acknowledgeBadge(stale, badge)).rejects.toMatchObject({ name: "AbortError" });
});

test("real progress thresholds override tier requirements, and game progress requires consent", () => {
  expect(progressMeter(badge, false)).toMatchObject({ percent: 40 });
  const game = { ...badge, badge_id: 20, progress: [{ current: 10 }] };
  expect(progressMeter(game, false)).toBe("consent");
  expect(progressMeter(game, true)).toMatchObject({ percent: 40 });
  expect(progressMeter({ ...game, owned: false }, true)).toBeUndefined();
  expect(progressMeter({ ...game, next_tier: null }, true)).toBeUndefined();
});

test("a fixed staff badge never enters settings and undoing a hide sends no replacement list", () => {
  const layout = badgeLayout([22, 1, 17, 14, 11].map((badge_id) => ({ ...badge, badge_id, hidden: badge_id === 11 })));
  const moved = moveBadge(layout, 2, 0);
  const hidden = toggleBadge(moved, 17, true, layout);
  expect(badgeChanges(layout, hidden, true)).toEqual({ display_order: [14, 1], hidden_badges: [11, 17] });
  expect(badgeChanges(layout, toggleBadge(hidden, 17, true, layout), true)).toEqual({ display_order: [14, 1, 17] });
  const free = toggleBadge(layout, 17, false, layout);
  expect(badgeChanges(layout, free, false)).toEqual({ hidden_badges: [11, 17] });
  expect(badgeChanges(layout, toggleBadge(free, 17, false, layout), false)).toEqual({});
});

test("an explicit perk bitmask overrides premium tier in both directions", () => {
  const user = { id: "1", username: "self", global_name: null, avatar: null, discriminator: "0", premium_type: 2 };
  expect(canReorder({ ...user, perks: { active_perks_bitmask: ["0"] } })).toBe(false);
  expect(canReorder({ ...user, premium_type: 0, perks: { active_perks_bitmask: ["9223372036854776064"] } })).toBe(true);
  expect(canReorder({ ...user, perks: { active_perks_bitmask: ["bad"] } })).toBe(false);
});

test("tier artwork rejects private attachment links, queries and non-CDN hosts before falling back", () => {
  const url = `https://cdn.discordapp.com/badge-icons/${"a".repeat(32)}.png`;
  expect(badgeArt(`${url}?id=1`, "https://cdn.discordapp.com/attachments/1/2/file.png", url.replace("cdn.", "media."), url)).toBe(url);
});
