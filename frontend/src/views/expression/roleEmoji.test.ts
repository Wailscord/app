import { beforeEach, expect, test, vi } from "vitest";
import { emit } from "@/stores/dispatcher";
import { roleEmojiLock } from "./RoleEmojiUpsell";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, isMock: false, proxied: (url: string) => url }));
const tier = { id: "5", name: "Gold", permissions: "0", position: 1, tags: { subscription_listing_id: "77", available_for_purchase: null } };
const emoji = { id: "9", name: "gem", roles: ["5"], available: true };

function ready({ roles = [], tags = tier.tags, features = [], owner = "8" }: { roles?: string[]; tags?: object; features?: string[]; owner?: string } = {}) {
  const user = { id: "1", username: "me" };
  emit("READY", { user, guilds: [{ id: "3", name: "Club", owner_id: owner, joined_at: "2026-01-01", features, emojis: [emoji], channels: [],
    roles: [{ id: "3", name: "@everyone", permissions: "0", position: 0 }, { ...tier, tags }], members: [{ user, roles }] }] });
}
beforeEach(() => ready());

test("a subscriber emoji is offered to members and free for people who hold the tier", () => {
  expect(roleEmojiLock("9", "3", "3")).toBe("offer");
  ready({ roles: ["5"] });
  expect(roleEmojiLock("9", "3", "3")).toBeUndefined();
});

test("owners may use it in their own server only", () => {
  ready({ owner: "1" });
  expect(roleEmojiLock("9", "3", "3")).toBeUndefined();
  expect(roleEmojiLock("9", "3", null)).toBe("offer");
});

test("a tier that is not on sale does not lock, and a restricted shop has nothing to offer", () => {
  ready({ tags: { subscription_listing_id: "77" } });
  expect(roleEmojiLock("9", "3", "3")).toBeUndefined();
  ready({ features: ["CREATOR_MONETIZABLE_RESTRICTED"] });
  expect(roleEmojiLock("9", "3", "3")).toBe("locked");
});
