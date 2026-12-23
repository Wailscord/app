import { expect, test } from "vitest";
import { appendGift, giftLink } from "./gift";

const link = "https://discord.gift/FakeGiftForTests";

test("accepts standalone Discord gift URLs and preserves code case", () => {
  expect(giftLink(`  ${link}\n`)).toBe(link);
  const long = "https://discord.com/gifts/OfflineTestGift123456789";
  expect(giftLink(long)).toBe(long);
});

test("rejects lookalikes, extra content and malformed codes", () => {
  for (const invalid of [
    "", "FakeGiftForTests", "https://discord.gift/", "https://discord.gift/short",
    "http://discord.gift/FakeGiftForTests", "https://discord.gift.invalid/FakeGiftForTests",
    "https://discord.gift@invalid.test/FakeGiftForTests", "https://discord.com/other/../gifts/FakeGiftForTests",
    "https://discord.gift/FakeGift%2FTests", "https://discord.gift/FakeGift\nForTests",
    `${link}?redirect=elsewhere`, `${link}#fragment`, `${link}/extra`, `${link}\n@everyone`,
    `[gift](${link})`, `${link} ${link}`, `${link}123456789`,
  ]) expect(giftLink(invalid)).toBeUndefined();
});

test("appends without replacing draft text or changing existing whitespace", () => {
  expect(appendGift("", link)).toBe(link);
  expect(appendGift("Happy birthday!", link)).toBe(`Happy birthday! ${link}`);
  expect(appendGift("  Surprise\n\n", link)).toBe(`  Surprise\n\n${link}`);
});
