import { expect, test } from "vitest";
import { isUnseen } from "./newEmojis";

const day = 86_400_000;
const seen = { id: "200", lastSeen: 0, acknowledged: false };

test("an emoji stays new for two weeks or until someone has looked at it", () => {
  expect(isUnseen("200", undefined, 0)).toBe(true);
  expect(isUnseen("200", seen, 13 * day)).toBe(true);
  expect(isUnseen("200", seen, 14 * day)).toBe(false);
  expect(isUnseen("200", { ...seen, acknowledged: true }, day)).toBe(false);
});

test("a later upload is new again even when the last one was looked at", () => {
  expect(isUnseen("1000", { ...seen, acknowledged: true }, 30 * day)).toBe(true);
  expect(isUnseen("150", { ...seen, acknowledged: true }, day)).toBe(false);
});
