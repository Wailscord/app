import { expect, test } from "vitest";
import { topicIndex, unreadTopic, visibleTopic } from "./position";

const newest = { startId: "110", endId: "112" };
const rows = [newest, { startId: "96", endId: "99" }, { startId: "91", endId: "97" }];

test("start and end boundaries intersect, and the most recent visible topic wins", () => {
  expect(topicIndex(rows, "89", "91")).toBe(2);
  expect(topicIndex(rows, "96", "97")).toBe(1);
  expect(topicIndex(rows, "97", "110")).toBe(0);
  expect(topicIndex(rows, "99", "109")).toBe(1);
  expect(topicIndex(rows, "112", "121")).toBe(0);
});

test("gaps offer the full list, while the initial unmeasured viewport defaults to the latest", () => {
  expect(topicIndex(rows, "100", "109")).toBe(-1);
  expect(topicIndex(rows, "113", "118")).toBe(-1);
  expect(topicIndex(rows)).toBe(0);
  expect(topicIndex([])).toBe(-1);
});

test("ignore day dividers, other channels and messages covered by the pill", () => {
  const ids = ["91", "92", "divider", "94", "other", "96"];
  const children = ids.map((id, i) => ({
    id: `chat-messages-${id === "other" ? "2-112" : `1-${id}`}`,
    tagName: id === "divider" ? "DIV" : "LI",
    getBoundingClientRect: () => ({ top: 16 * i, bottom: 16 * (i + 1) }),
  }));
  const scroller = { querySelector: () => ({ children }), getBoundingClientRect: () => ({ top: 0, bottom: 80 }) } as unknown as HTMLElement;
  expect(visibleTopic(scroller, "1", [newest, { startId: "93", endId: "95" }])).toBe(1);
  expect(visibleTopic(scroller, "1", [{ startId: "90", endId: "92" }])).toBe(-1);
});

test("the first unread ID must strictly precede the end ID", () => {
  expect(rows.filter((row) => unreadTopic(row, "97"))).toEqual(rows.slice(0, 2));
  expect(unreadTopic(newest, "112")).toBe(false);
  expect(unreadTopic(newest, null)).toBe(false);
});
