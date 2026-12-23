import { expect, test } from "vitest";
import { clipName, filterClips, gameFacets, type ClipFilter } from "./browse";

const now = new Date(2026, 0, 2, 14);
const base = { durationMs: 2000, size: 12, applicationName: "Orbit", applicationId: "77" };
const clips = [
  { ...base, id: "2", title: "Glide", createdAt: +new Date(2026, 0, 1, 23, 59, 59, 999), isFavorite: true },
  { ...base, id: "3", title: "Launch", createdAt: +new Date(2026, 0, 2) },
  { ...base, id: "1", applicationId: "78", applicationName: "Glider", createdAt: +new Date(2025, 11, 31) },
];
const ids = (filter: Partial<ClipFilter>) => filterClips(clips, { query: "", games: [], ...filter }, now).map(clip => clip.id);

test("day ranges are local and inclusive, including a three-day range spanning New Year", () => {
  expect(ids({ date: "today" })).toEqual(["3"]);
  expect(ids({ date: "yesterday" })).toEqual(["2"]);
  expect(ids({ date: "threeDays" })).toEqual(["3", "2", "1"]);
  expect(ids({ date: "year", oldest: true })).toEqual(["2", "3"]);
  expect(ids({ date: "lastYear" })).toEqual(["1"]);
  expect(ids({ date: "custom", after: "2026-01-01", before: "2026-01-01" })).toEqual(["2"]);
  expect(ids({ date: "custom", before: "2026-01-01" })).toEqual(["2", "1"]);
  expect(ids({ date: "custom", after: "2026-01-02", before: "2026-01-01" })).toEqual([]);
});

test("game selection and favorites narrow title and application matches without reordering the source", () => {
  expect(ids({ query: " GLIDe  " })).toEqual(["2", "1"]);
  expect(ids({ games: ["77"], query: "glide" })).toEqual(["2"]);
  expect(ids({ games: ["77", "78"], favorites: true })).toEqual(["2"]);
  expect(gameFacets(clips)).toEqual([{ name: "Orbit", id: "77", count: 2 }, { name: "Glider", id: "78", count: 1 }]);
  expect(clipName(clips[0])).toBe("Glide");
  expect(clipName(clips[2])).toContain("Clip from");
  expect(clips.map(clip => clip.id)).toEqual(["2", "3", "1"]);
});
