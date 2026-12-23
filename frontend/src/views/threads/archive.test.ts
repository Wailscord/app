import { expect, test } from "vitest";
import { canChangeArchive } from "./archive";

test("only managers can reopen locked threads, including when the author can reply", () => {
  expect(canChangeArchive(true, true, false, true, true)).toBe(false);
  expect(canChangeArchive(true, true, true, false, false)).toBe(true);
});

test("reply permission reopens an unlocked thread but does not permit closing someone else's thread", () => {
  expect(canChangeArchive(true, false, false, false, true)).toBe(true);
  expect(canChangeArchive(true, false, false, true, false)).toBe(false);
  expect(canChangeArchive(false, false, false, false, true)).toBe(false);
  expect(canChangeArchive(false, false, false, true, true)).toBe(true);
});
