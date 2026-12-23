import { describe, expect, it } from "vitest";
import { loadStickerAnimation, parseStickerAnimation } from "./stickerAnimation";

const solid = { ty: 1, ind: 1, ip: 0, op: 60, st: 0, ks: {}, sw: 320, sh: 320, sc: "#d63962" };
const sticker = { v: "5.9.6", w: 320, h: 320, fr: 30, ip: 0, op: 60, layers: [solid] };
const reference = { ty: 0, refId: "tile", ks: {} };

describe("sticker animations", () => {
  it("loads local JSON previews with reusable vector precomps and split position channels", async () => {
    const animation = {
      ...sticker,
      layers: [reference, { ...reference, ks: { p: { s: true, x: { k: 20 }, y: { k: 50 } } } }],
      assets: [{ id: "tile", layers: [solid] }],
    };
    const uri = `data:application/json;base64,${btoa(JSON.stringify(animation))}`;
    const result = await loadStickerAnimation(uri, new AbortController().signal);
    expect(result.assets).toEqual(animation.assets);
    expect(result.layers).toEqual(animation.layers);
  });

  const unsupported: Record<string, unknown>[] = [
    { assets: [{ id: "unused", p: "image.png", u: "https://example.invalid/" }] },
    { assets: [{ id: "hidden", layers: [], p: "data:image/svg+xml,<svg/>" }] },
    { assets: [{ id: "data", t: 3, p: "data.json" }] },
    { assets: [{ id: "sound", t: 2, p: "voice.mp3" }] },
    { fonts: { list: [{ fPath: "font.woff" }] } },
    { layers: [{ ...solid, ty: 2 }] },
    { layers: [{ ...solid, ty: 6 }] },
    { segments: [{ time: 1 }] },
    { slots: { logo: { p: { u: "image.png" } } } },
    { __complete: true },
    { meta: { nested: [{ ["__proto__"]: {} }] } },
    { meta: { constructor: { prototype: {} } } },
  ];
  it.each(unsupported)("rejects player inputs that can bypass validation or load other resources (%#)", (extra) => {
    expect(() => parseStickerAnimation(JSON.stringify({ ...sticker, ...extra }))).toThrow();
  });

  it("drops expressions and keeps the baked value beside them", () => {
    const layers = [{ ...solid, ks: { o: { k: 100, x: "var $bm_rt;" }, p: { s: true, x: { k: 20 }, y: { k: 50 } } } }];
    expect(parseStickerAnimation(JSON.stringify({ ...sticker, layers })).layers)
      .toEqual([{ ...solid, ks: { o: { k: 100 }, p: { s: true, x: { k: 20 }, y: { k: 50 } } } }]);
  });

  it("rejects cycles in unused compositions, parenting and mattes", () => {
    const assets = [{ id: "tile", layers: [{ ...reference, refId: "second" }] }, { id: "second", layers: [reference] }];
    expect(() => parseStickerAnimation(JSON.stringify({ ...sticker, assets }))).toThrow();
    for (const layers of [
      [{ ...solid, parent: 2 }, { ...solid, ind: 2, parent: 1 }],
      [{ ...solid, tt: 1, tp: 1 }],
    ]) expect(() => parseStickerAnimation(JSON.stringify({ ...sticker, layers }))).toThrow();
  });

  it("budgets repeated subtrees, not just the number of layers in the file", () => {
    const layers = Array.from({ length: 32 }, (_, ind) => ({ ...reference, ind }));
    const assets = [{ id: "tile", layers: Array.from({ length: 32 }, (_, ind) => ({ ...solid, ind })) }];
    expect(() => parseStickerAnimation(JSON.stringify({ ...sticker, layers, assets }))).toThrow();
  });

  it.each([
    { fr: 0 }, { op: 0 }, { w: 100_000 }, { layers: [reference] },
    { layers: [{ ...solid, ty: 4, shapes: [{ ty: "gr", it: [{ ty: "rp", c: { k: 999_999 }, o: { k: 0 } }] }] }] },
    { layers: [{ ...solid, ty: 4, shapes: [{ ty: "sh", ks: { k: { v: [[0, 0]], i: [], o: [] } } }] }] },
    { markers: { length: 1_000_000 } },
  ])("rejects malformed or oversized rendering parameters (%#)", (extra) => {
    expect(() => parseStickerAnimation(JSON.stringify({ ...sticker, ...extra }))).toThrow();
  });
});
