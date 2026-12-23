import { expect, test } from "vitest";
import type { User } from "@/discord/types";
import { backgroundPatch, permitted, readBackground, sameChoice, sortedAssets } from "./choices";

const asset = { id: "9", user_id: "8", type: 0 as const, asset: "v_" + "a".repeat(32) };
const user = { id: "8", premium_type: 2 } as User;

test("background switches erase sibling oneof fields, including a zero-valued preset", () => {
  const initial = { presetOption: 7, alwaysPreviewVideo: false };
  for (const choice of [asset, "blur", 0, null] as const) {
    const voice = { ...initial, ...backgroundPatch(choice).voiceAndVideo };
    expect(sameChoice(readBackground(voice, "8"), choice)).toBe(true);
  }
  expect(backgroundPatch(null).voiceAndVideo).toEqual({ presetOption: null, blur: null, customAsset: null });
});

test("custom background authority belongs to this user and the exact grant word", () => {
  expect(permitted(asset, user)).toBe(true);
  expect(permitted(asset, { ...user, premium_type: 3 })).toBe(true);
  expect(permitted(asset, { ...user, premium_type: 1 })).toBe(false);
  expect(permitted(asset, { ...user, perks: { active_perks_bitmask: [0] } })).toBe(false);
  expect(permitted(asset, { ...user, premium_type: 0, perks: { active_perks_bitmask: [4096] } })).toBe(true);
  expect(permitted(asset, { ...user, id: "3" })).toBe(false);
  expect(permitted(5, user)).toBe(false);
  expect(permitted(0, { ...user, premium_type: 0 })).toBe(true);
});

test("inventory rejects foreign and malformed media and sorts by usage or exact snowflake", () => {
  const two = { ...asset, id: "10" };
  expect(sortedAssets([asset, { ...asset, user_id: "3" }, { ...asset, asset: "../unsafe" }, two, two], "8")).toEqual([two, asset]);
  const last = { ...asset, last_used: "2026-03-26" };
  expect(sortedAssets([{ ...two, last_used: "2026-03-25" }, last], "8")[0]).toBe(last);
});
