import { expect, test } from "vitest";
import type { User } from "@/discord/types";
import { equippedItems, profileItem, styleSource } from "./look";

const main = { font_id: 12, effect_id: 1, colors: [] };
const local = { font_id: 13, effect_id: 2, colors: [0, 0xabcdef] };
const user: User = { id: "2", username: "nova", global_name: "Nova", avatar: null, discriminator: "0", display_name_styles: main };
const member = { guild_id: "8", user_id: user.id, roles: [], joined_at: null, display_name_styles: local };

test("only an eligible viewer can try the visible style and a cleared server override inherits the account", () => {
  expect(styleSource("1", user, member, 1, true)).toMatchObject({ style: local, placement: "top" });
  expect(styleSource("1", user, { ...member, display_name_styles: null }, 2, true)).toMatchObject({ style: main, placement: "submenu" });
  for (const bucket of [-1, 0, 3]) expect(styleSource("1", user, member, bucket, true)).toBeUndefined();
  expect(styleSource(user.id, user, member, 1, true)).toBeUndefined();
  expect(styleSource("1", user, member, 1, false)).toBeUndefined();
  expect(styleSource("1", user, { ...member, display_name_styles: { ...local, font_id: 17 } }, 1, true)).toBeUndefined();
});

test("server frames and effects expire independently and private profiles never expose profile art", () => {
  const now = Date.UTC(2026, 8, 1);
  const profile = { user, user_profile: { collectibles: [{ type: 1, sku_id: "10" }, { type: 3, sku_id: "11" }] },
    guild_member_profile: { collectibles: [{ type: 3, sku_id: "13", expires_at: new Date(now + 50).toISOString() },
      { type: 1, sku_id: "12", expires_at: "invalid" }] } };
  expect(profileItem(profile, 1, now)?.id).toBe("10");
  expect(profileItem(profile, 3, now)).toEqual({ id: "13", kind: 3, expires: now + 50 });
  expect(profileItem(profile, 3, now + 50)?.id).toBe("11");
  expect(profileItem({ ...profile, private: true }, 3, now)).toBeUndefined();
  expect(profileItem({ user, user_profile: { collectibles: [], profile_frame: { sku_id: "11" } } }, 3, now)).toBeUndefined();
});

test("Shop This Look reads only equipped slots, ignoring expired plates, unrelated inventory and malformed IDs", () => {
  const decoration = "1400000000000000001", effect = "1400000000000000002", frame = "1400000000000000003";
  const nameplate = { sku_id: "1400000000000000004", label: "Expired", asset: "dusk", palette: "sky", expires_at: 1 };
  const viewer = { ...user, collectibles: { nameplate }, avatar_decoration_data: { asset: "old", sku_id: "1400000000000000005" } };
  const data = {
    user: viewer, member: { ...member, avatar_decoration_data: { asset: "override", sku_id: decoration } }, isSelf: false,
    profile: { user: viewer, user_profile: { collectibles: [{ type: 1, sku_id: "1400000000000000006" }, { type: 3, sku_id: frame },
      { type: 2, sku_id: nameplate.sku_id }] }, guild_member_profile: { profile_effect: { sku_id: effect } } },
  };
  expect(equippedItems(data)).toEqual([{ id: decoration, kind: 0 }, { id: effect, kind: 1 }, { id: frame, kind: 3 }]);
  expect(equippedItems({ ...data, isSelf: true })).toEqual([]);
  expect(equippedItems({ user, member: undefined, isSelf: false, profile: { user, user_profile: { profile_effect: { sku_id: "../private" } } } })).toEqual([]);
});
