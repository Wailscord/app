import { describe, expect, it } from "vitest";
import { anchoredScrollTop, focusScrollDelta, historyLoadDirection, isAtBottom, keptHistory, visibleEdgeIndex, type ScrollPosition } from "./scrollMath";

const position: ScrollPosition = {
  scrollTop: 2000,
  scrollHeight: 10000,
  atBottom: false,
  anchor: { messageId: "123", offset: -10 },
};

const history = {
  hasMoreBefore: true,
  hasMoreAfter: true,
  topPlaceholderHeight: 5000,
  bottomPlaceholderHeight: 5000,
  hasUnread: false,
};

describe("message scroll anchoring", () => {
  it("keeps a partially visible message at the same offset after a prepend", () => {
    expect(anchoredScrollTop(position, { scrollTop: 2000, scrollHeight: 12000, clientHeight: 600 }, 1990)).toBe(4000);
  });

  it("does not move the visible message when an attachment below it grows", () => {
    expect(anchoredScrollTop(position, { scrollTop: 2000, scrollHeight: 12000, clientHeight: 600 }, -10)).toBe(2000);
  });

  it("stays pinned when new messages or resized attachments increase the height", () => {
    expect(anchoredScrollTop({ ...position, atBottom: true }, { scrollTop: 9400, scrollHeight: 12000, clientHeight: 600 }, 1990)).toBe(11400);
  });

  it("uses the height difference if the anchored message is removed", () => {
    expect(anchoredScrollTop(position, { scrollTop: 2000, scrollHeight: 12000, clientHeight: 600 }, null)).toBe(4000);
  });

  it("clamps after history disappears and after the viewport grows past the content", () => {
    expect(anchoredScrollTop(position, { scrollTop: 2000, scrollHeight: 1000, clientHeight: 600 }, null)).toBe(0);
    expect(anchoredScrollTop({ ...position, atBottom: true }, { scrollTop: 0, scrollHeight: 300, clientHeight: 600 }, null)).toBe(0);
  });

  it("only acknowledges the present within the bottom tolerance", () => {
    expect(isAtBottom({ scrollTop: 9398, scrollHeight: 10000, clientHeight: 600 }, false)).toBe(true);
    expect(isAtBottom({ scrollTop: 9397, scrollHeight: 10000, clientHeight: 600 }, false)).toBe(false);
    expect(isAtBottom({ scrollTop: 9400, scrollHeight: 10000, clientHeight: 600 }, true)).toBe(false);
  });
});

describe("message keyboard focus", () => {
  const children = [0, 40, 80, 120].map((top) => ({ getBoundingClientRect: () => ({ top, bottom: top + 40 }) }));

  it("enters at partially visible rows but not rows touching the outside edge", () => {
    expect(visibleEdgeIndex(children, 39)).toBe(0);
    expect(visibleEdgeIndex(children, 40)).toBe(1);
    expect(visibleEdgeIndex(children, 120, true)).toBe(2);
    expect(visibleEdgeIndex(children, 121, true)).toBe(3);
  });

  it("reveals clipped rows without jumping across a tall attachment", () => {
    const viewport = { top: 20, bottom: 220 };
    expect(focusScrollDelta({ top: 10, bottom: 50 }, viewport)).toBe(-10);
    expect(focusScrollDelta({ top: 205, bottom: 245 }, viewport)).toBe(25);
    expect(focusScrollDelta({ top: -300, bottom: 400 }, viewport)).toBe(0);
    expect(focusScrollDelta({ top: 210, bottom: 910 }, viewport)).toBe(190);
    expect(focusScrollDelta({ top: -670, bottom: 30 }, viewport)).toBe(-190);
  });
});

describe("history page triggers", () => {
  it("prefetches before the top skeleton reaches the viewport", () => {
    expect(historyLoadDirection({ scrollTop: 5500, scrollHeight: 14000, clientHeight: 800 }, history)).toBe("before");
    expect(historyLoadDirection({ scrollTop: 5501, scrollHeight: 14000, clientHeight: 800 }, history)).toBeNull();
  });

  it("waits until the unread top boundary is crossed", () => {
    expect(historyLoadDirection({ scrollTop: 4982, scrollHeight: 14000, clientHeight: 800 }, { ...history, hasUnread: true })).toBe("before");
    expect(historyLoadDirection({ scrollTop: 4983, scrollHeight: 14000, clientHeight: 800 }, { ...history, hasUnread: true })).toBeNull();
  });

  it("prefetches newer messages 500 pixels before the bottom skeleton", () => {
    expect(historyLoadDirection({ scrollTop: 7700, scrollHeight: 14000, clientHeight: 800 }, history)).toBe("after");
    expect(historyLoadDirection({ scrollTop: 7699, scrollHeight: 14000, clientHeight: 800 }, history)).toBeNull();
  });

  it("does not load a finished edge or non-scrollable older history", () => {
    expect(historyLoadDirection({ scrollTop: 0, scrollHeight: 14000, clientHeight: 800 }, { ...history, hasMoreBefore: false })).toBeNull();
    expect(historyLoadDirection({ scrollTop: 13200, scrollHeight: 14000, clientHeight: 800 }, { ...history, hasMoreAfter: false })).toBeNull();
    expect(historyLoadDirection({ scrollTop: 0, scrollHeight: 800, clientHeight: 800 }, { ...history, hasMoreAfter: false })).toBeNull();
  });

  it("loads older history first when both placeholder boundaries overlap", () => {
    expect(historyLoadDirection({ scrollTop: 5000, scrollHeight: 10800, clientHeight: 800 }, history)).toBe("before");
  });
});

describe("loaded history window", () => {
  it("leaves up to 200 messages alone", () => {
    expect(keptHistory(200, { start: 190, end: 200 }, [])).toEqual({ start: 0, end: 200 });
  });

  it("drops the side that is farther from the viewport and keeps 150 messages", () => {
    expect(keptHistory(230, { start: 170, end: 200 }, [])).toEqual({ start: 80, end: 230 });
    expect(keptHistory(230, { start: 20, end: 45 }, [])).toEqual({ start: 0, end: 150 });
  });

  it("never drops a message close enough to load again at once", () => {
    expect(keptHistory(400, { start: 60, end: 400 }, [])).toEqual({ start: 60, end: 400 });
    expect(keptHistory(400, { start: 0, end: 390 }, [])).toEqual({ start: 0, end: 390 });
    expect(keptHistory(400, { start: 0, end: 400 }, [])).toEqual({ start: 0, end: 400 });
  });

  it("keeps messages that are edited, answered or playing", () => {
    expect(keptHistory(230, { start: 170, end: 200 }, [30, 100])).toEqual({ start: 30, end: 230 });
    expect(keptHistory(230, { start: 20, end: 45 }, [30, 180])).toEqual({ start: 0, end: 181 });
  });
});
