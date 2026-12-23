import { expect, test } from "vitest";
import { profileBody, profileChanged, profileDraft, profileVisibility, readServerProfile } from "@/stores/actions/serverProfileData";
import { applyMockProfile } from "./serverProfile";

const current = {
  id: "211", name: "Garden", icon_hash: "icon", custom_banner_hash: null, description: "Flowers", visibility: 3,
  tag: "BLOOM", badge_hash: "original", features: ["COMMUNITY"], brand_color_primary: "#029FFC", online_count: 21,
  traits: [{ position: 4, label: "Gardeners", emoji_id: "272", emoji_name: "rose", emoji_animated: true }],
  game_application_ids: ["100", "101"],
};
const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

test("sparse trait positions, explicit clears and game order survive without resubmitting tag fields", () => {
  const original = profileDraft(readServerProfile(current.id, current));
  const draft = profileDraft(current);
  draft.traits[1] = { position: 1, label: "Roses", emoji_name: "rose" };
  draft.traits[2] = { position: 2, label: "", emoji_name: "seedling" };
  draft.icon = null;
  draft.description = "";
  draft.game_application_ids = ["101", "100"];
  expect(profileChanged(original, draft)).toBe(true);
  const body = profileBody(draft);
  expect(body.traits).toEqual([{ position: 1, label: "Roses", emoji_name: "rose" }, current.traits[0]]);
  const updated = applyMockProfile({ ...body }, current);
  expect(updated).toEqual({ ...current, description: "", icon_hash: null, game_application_ids: ["101", "100"],
    traits: [{ position: 1, label: "Roses", emoji_name: "rose", emoji_id: null, emoji_animated: false }, current.traits[0]] });
  expect(original.icon).toBe("icon");
  expect(profileChanged(original, profileDraft(current))).toBe(false);
});

test("visibility-only Access changes preserve the profile, and reopening keeps recruitment", () => {
  expect(applyMockProfile({ visibility: 1 }, current)).toEqual({ ...current, visibility: 1 });
  expect(applyMockProfile({ visibility: 3 }, { ...current, visibility: 1 })).toEqual(current);
  expect(profileVisibility(true, 3)).toBe(2);
  expect(profileVisibility(false, 3)).toBe(3);
  expect(profileVisibility(false, 2)).toBe(1);
  expect(applyMockProfile({ visibility: 2 }, { ...current, features: ["DISCOVERABLE"] })).toBeUndefined();
});

test("only discovery servers can upload a banner, and existing image hashes may round-trip", () => {
  expect(applyMockProfile({ custom_banner: image }, current)).toBeUndefined();
  const listed = { ...current, features: ["DISCOVERABLE"] };
  expect(applyMockProfile({ custom_banner: image, icon: "icon" }, listed)).toEqual({ ...listed, custom_banner_hash: image });
  expect(applyMockProfile({ custom_banner: null, brand_color_primary: "#272727" }, { ...listed, custom_banner_hash: "old" }))
    .toEqual({ ...listed, brand_color_primary: "#272727" });
});

test("field limits include the last slot and twentieth game, reject invalid edits atomically", () => {
  const max = { name: "a".repeat(100), description: "b".repeat(300), game_application_ids: Array.from({ length: 20 }, (_, i) => String(i + 1)),
    traits: Array.from({ length: 5 }, (_, position) => ({ position, label: "c".repeat(24) })) };
  expect(applyMockProfile(max, current)).toMatchObject(max);
  for (const bad of [
    { name: " x " }, { name: `${max.name}a` }, { description: `${max.description}b` }, { visibility: 4 }, { badge: 1 },
    { tag: null }, { icon: "another-hash" }, { icon: "data:image/svg+xml;base64,YQ==" }, { brand_color_primary: "red" },
    { traits: [current.traits[0], current.traits[0]] }, { traits: [{ position: 5, label: "Out of range" }] },
    { traits: [{ position: 1, label: "a".repeat(25) }] }, { traits: [{ position: 0, label: "invalid", emoji_id: "0" }] },
    { game_application_ids: [...max.game_application_ids, "21"] }, { game_application_ids: ["1", "1"] }, { game_application_ids: ["abc"] },
  ]) expect(applyMockProfile({ ...max, ...bad }, current)).toBeUndefined();
  expect(current.name).toBe("Garden");
});
