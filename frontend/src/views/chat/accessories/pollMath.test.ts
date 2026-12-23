import { describe, expect, it } from "vitest";
import { pollPercentages } from "./pollMath";

describe("poll percentages", () => {
  it("shows zero percent for answers without votes", () => {
    const result = pollPercentages([{ id: 1, count: 0, me_voted: false }, { id: 2, count: 0, me_voted: false }]);
    expect(result.total).toBe(0);
    expect([...result.percentages]).toEqual([[1, 0], [2, 0]]);
  });

  it("rounds each answer independently like the client", () => {
    const result = pollPercentages([{ id: 1, count: 1, me_voted: false }, { id: 2, count: 1, me_voted: false }, { id: 3, count: 1, me_voted: false }]);
    expect(result.total).toBe(3);
    expect([...result.percentages]).toEqual([[1, 33], [2, 33], [3, 33]]);
  });

  it("uses total answer votes for a multiselect poll", () => {
    const result = pollPercentages([{ id: 9, count: 6, me_voted: true }, { id: 12, count: 4, me_voted: true }, { id: 20, count: 2, me_voted: false }]);
    expect(result.total).toBe(12);
    expect([...result.percentages]).toEqual([[9, 50], [12, 33], [20, 17]]);
  });
});
