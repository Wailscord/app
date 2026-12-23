import { afterEach, expect, test, vi } from "vitest";
import { api } from "@/stores/actions/messages";
import { emit } from "@/stores/dispatcher";
import { loadUserBadges, profileBadgeId } from "./catalog";

vi.mock("@/stores/actions/messages", () => ({ api: vi.fn() }));
afterEach(() => { emit("LOGOUT", null); vi.mocked(api).mockReset(); });

test("profile badge names open the matching directory badge", () => {
  expect(["premium_tenure_12_month_v2", "guild_booster_lvl4", "staff_hidden", "orb_void", "constructor"].map(profileBadgeId)).toEqual([1, 12, 22, 23, undefined]);
});

test("another user's badges are read once until a retry", async () => {
  vi.mocked(api).mockResolvedValue({ badges: [{ badge_id: 17, name: "Gifting", owned: true }] });
  await loadUserBadges("5");
  await loadUserBadges("5");
  expect(api).toHaveBeenCalledExactlyOnceWith("GET", "/users/5/badges");
  await loadUserBadges("5", true);
  expect(api).toHaveBeenCalledTimes(2);
});
