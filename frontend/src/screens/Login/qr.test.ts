import { describe, expect, it } from "vitest";
import { encodeQR, qrPath, type ECLevel } from "./qr";
import { VECTORS } from "./qr.vectors";

describe("encodeQR", () => {
  for (const [key, expected] of Object.entries(VECTORS)) {
    const level = key.slice(0, 1) as ECLevel;
    const text = key.slice(2);
    it(`matches the client's encoder for ${level} ${text.slice(0, 24)}`, () => {
      const rows = encodeQR(text, level).map((r) => r.map((d) => (d ? "1" : "0")).join(""));
      expect(rows).toEqual(expected);
    });
  }

  it("draws one unit square per dark module", () => {
    expect(qrPath([[true, false], [false, true]])).toBe("M 0 0 l 1 0 0 1 -1 0 Z M 1 1 l 1 0 0 1 -1 0 Z");
  });
});
