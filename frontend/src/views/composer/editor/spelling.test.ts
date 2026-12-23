import { assert, expect, test, vi } from "vitest";
import { replaceRange } from "./ops";
import { learnedRanges, spellingTarget } from "./spelling";
import { editorDocument } from "./tokens";

vi.mock("@/platform/native", () => ({ DiscordService: {}, proxied: (url: string) => url }));

test("corrects only the clicked instance after a mention and a line break", () => {
  const text = "mispeling <@123456789012345678>\n**mispeling**";
  const start = text.lastIndexOf("mispeling");
  const { ranges } = editorDocument(text);
  const target = spellingTarget(text, start + 3, [0, 0], ranges);
  assert.isDefined(target);
  expect(target.word).toBe("mispeling");
  expect(replaceRange(text, target.start, target.end, "misspelling")).toEqual({
    value: "mispeling <@123456789012345678>\n**misspelling**", caret: start + 11,
  });
});

test("does not offer corrections inside emoji or across a partial or multiword selection", () => {
  const text = "<:teh:123456789012345678> teh word";
  const start = text.lastIndexOf("teh");
  const { ranges } = editorDocument(text);
  expect(spellingTarget(text, 3, [3, 3], ranges)).toBeUndefined();
  expect(spellingTarget(text, start, [start, start + 1], ranges)).toBeUndefined();
  expect(spellingTarget(text, start, [start, text.length], ranges)).toBeUndefined();
  expect(spellingTarget(text, start + 3, [start, start + 3], ranges)?.word).toBe("teh");
});

test("learned words match complete words irrespective of case and retain UTF-16 offsets", () => {
  const text = "(École), école2 ÉCOLE";
  const ranges = [...learnedRanges(text, new Set(["école"]))];
  expect(ranges.map(({ start, end }) => text.slice(start, end))).toEqual(["École", "ÉCOLE"]);
  const combining = "cafe\u0301";
  expect(spellingTarget(combining, 5, [5, 5], [])).toEqual({ word: combining, start: 0, end: 5 });
});

test("spelling requests respect the native UTF-8 byte limit", () => {
  const limit = "é".repeat(128);
  expect(spellingTarget(limit, 0, [0, 0], [])?.word).toBe(limit);
  expect(spellingTarget(`${limit}a`, 0, [0, 0], [])).toBeUndefined();
});
