import { describe, expect, it } from "vitest";
import { fitRatio, fitSize, mediaKind, mosaicLayout } from "./mosaic";

it("plays audio recorded in a video-capable container even with inline images off", () => {
  expect(mediaKind({ filename: "voice.webm", content_type: "audio/webm;codecs=opus" }, false)).toBe("AUDIO");
  expect(mediaKind({ filename: "voice.mp4", original_content_type: "audio/mp4" }, true)).toBe("AUDIO");
  expect(mediaKind({ filename: "clip.webm", content_type: "video/webm", width: 10, height: 10, proxy_url: "video" }, true)).toBe("VIDEO");
});

it("classifies text previews using the last case-sensitive filename segment, not a MIME guess", () => {
  const url = "https://cdn.discordapp.com/attachments/1/2/file.txt";
  expect(mediaKind({ filename: "file.txt" }, true)).toBe("OTHER");
  for (const filename of ["snippet.mkd", "types.d.ts", "example.ml", "dockerfile", "data.csv", "doc.svg", "plain.text"]) {
    expect(mediaKind({ url, filename }, false)).toBe("PLAINTEXT_PREVIEW");
  }
  for (const filename of ["photo.TXT", "data.md.exe", "report.pdf", "private.cfg", "untitled"]) {
    expect(mediaKind({ url, filename, content_type: "text/plain" }, true)).toBe("OTHER");
  }
});

describe("fitSize", () => {
  it("scales by width then height", () => {
    expect(fitSize({ width: 1100, height: 400, maxWidth: 550, maxHeight: 350 })).toEqual({ width: 550, height: 200 });
    expect(fitSize({ width: 400, height: 1400, maxWidth: 550, maxHeight: 350 })).toEqual({ width: 100, height: 350 });
  });
  it("never scales up", () => {
    expect(fitRatio({ width: 100, height: 100, maxWidth: 550, maxHeight: 350 })).toBe(1);
  });
});

describe("mosaicLayout", () => {
  it("uses dedicated layouts up to four items", () => {
    expect(mosaicLayout(1).map((b) => b.grid)).toEqual(["single"]);
    expect(mosaicLayout(2)[0].cells.map((c) => c.maxWidth)).toEqual([273, 273]);
    expect(mosaicLayout(3)[0].cells.map((c) => c.maxWidth)).toEqual([364, 182, 182]);
    expect(mosaicLayout(4)[0].cells.every((c) => c.maxHeight === 173)).toBe(true);
  });
  it("puts the remainder modulo 3 first", () => {
    expect(mosaicLayout(5).map((b) => [b.grid, b.cells.length])).toEqual([["oneByTwo", 2], ["threeByThree", 3]]);
    expect(mosaicLayout(7).map((b) => [b.grid, b.cells.length])).toEqual([["oneByOne", 1], ["threeByThree", 6]]);
    expect(mosaicLayout(9)[0].cells[0].maxWidth).toBe(181);
  });
});
