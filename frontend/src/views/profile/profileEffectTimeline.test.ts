import { expect, test } from "vitest";
import { effectFrame, effectLayers, effectPlayback, effectSource } from "./profileEffectTimeline";

const item = { type: 1, sku_id: "1400000000000000001", animationType: 1 };
const intro = { src: "/assets/intro.png", duration: 300 };

test("hover can start an opt-in embed but cannot override motion or focus constraints", () => {
  expect(effectPlayback(item, true, false, false, false)).toBe("still");
  expect(effectPlayback(item, true, false, false, true)).toBe("animate");
  expect(effectPlayback(item, true, true, false, true)).toBe("still");
  expect(effectPlayback(item, false, false, true, true)).toBe("still");
  expect(effectPlayback({ ...item, animationType: 2 }, false, true, true, true)).toBe("hidden");
  expect(effectPlayback({ ...item, animationType: NaN }, true, false, true, true)).toBe("hidden");
  expect(effectPlayback({ ...item, sku_id: "18446744073709551616" }, true, false, true, true)).toBe("hidden");
});

test("only Discord asset and collectible paths reach the local proxy", () => {
  const cdn = "https://cdn.discordapp.com";
  const path = "/assets/profile_effects/effects/2024-01-19/winter%20sky/intro.png?v=2";
  expect(effectSource(cdn + path)).toBe(`/dmedia/cdn.discordapp.com${path}`);
  expect(effectSource("/assets/effect.png")).toBe("/dmedia/discord.com/assets/effect.png");
  expect(effectSource(`https://media.discordapp.net/media/v1/collectibles-shop/${item.sku_id}/preview`))
    .toBe(`/dmedia/media.discordapp.net/media/v1/collectibles-shop/${item.sku_id}/preview`);
  for (const src of [null, {}, 1, "//discord.com/assets/a.png", "data:image/svg+xml,test", "https://other.invalid/assets/a.png",
    `${cdn}@other.invalid/assets/a.png`, `${cdn}/attachments/1/2/a.png`, `${cdn}/media/v1/collectibles-shop/0/static`,
    "/assets/../api/me", "/assets/%2e%2e/api/me", "/assets/dir%2fother/a.png", "/assets/a\\..\\b", "/assets/a.png#part"]) {
    expect(effectSource(src)).toBeUndefined();
  }
});

test("randomized layers share the shortest range without shifting an invalid choice or sorting the source", () => {
  const stars = { ...intro, zIndex: 2, randomizedSources: [{ src: "/assets/red.png" }, { src: "/assets/blue.png" }, { src: "/assets/gold.png" }] };
  const sky = { ...intro, zIndex: -1, position: { x: -3, y: 7 }, randomizedSources: [{ src: "https://other.invalid/red.png" }, { src: "/assets/night.png" }] };
  const effects = [stars, intro, sky];
  const layers = effectLayers(effects, .99);
  expect(layers.map((layer) => layer.src)).toEqual(["night", "intro", "blue"].map((name) => `/dmedia/discord.com/assets/${name}.png`));
  expect(layers[0]).toMatchObject({ x: -3, y: 7 });
  expect(effectLayers(effects, 0).map((layer) => layer.src)).toEqual(["/dmedia/discord.com/assets/intro.png", "/dmedia/discord.com/assets/red.png"]);
  expect(effects[0]).toBe(stars);
});

test("one-shot layers leave no timer behind a continuously looping image", () => {
  const layers = effectLayers([intro, { src: "/assets/snow.png", start: 100, loop: true }], 0);
  expect(effectFrame(layers, -500)).toEqual({ visible: [], next: 0 });
  expect(effectFrame(layers, 0).next).toBe(100);
  const overlap = effectFrame(layers, 300);
  expect(overlap.visible.map(({ layer }) => layer.src)).toEqual(["/dmedia/discord.com/assets/intro.png", "/dmedia/discord.com/assets/snow.png"]);
  expect(effectFrame(layers, overlap.next)).toEqual({ visible: [overlap.visible[1]], next: Infinity });
});

test("an interval restarts on its own phase even when the timer skipped several pauses", () => {
  const layers = effectLayers([{ ...intro, start: 50, loop: true, loopDelay: 200 }], 0);
  const first = effectFrame(layers, 50);
  expect(first.next).toBe(351);
  expect(effectFrame(layers, 351)).toEqual({ visible: [], next: 550 });
  const late = effectFrame(layers, 1610);
  expect(late.next).toBe(1851);
  expect(late.visible[0].key).not.toBe(first.visible[0].key);
  expect(effectFrame(layers, 1900)).toEqual({ visible: [], next: 2050 });
});

test("invalid metadata cannot install a timer or disturb valid siblings", () => {
  expect(effectLayers(Array(33).fill(intro), 0)).toEqual([]);
  expect(effectSource("/assets/" + "a".repeat(2048))).toBeUndefined();
  const layers = effectLayers([{ ...intro, start: -1 }, { ...intro, duration: Infinity }, { ...intro, zIndex: NaN },
    { ...intro, loop: true, loopDelay: .5 }, { ...intro, loop: true, duration: 0, loopDelay: 1 },
    { ...intro, position: { x: Number.MAX_VALUE } }, { ...intro, start: 700 }], 0);
  expect(effectFrame(layers, 0)).toEqual({ visible: [], next: 700 });
  expect(effectFrame(layers, 1001)).toEqual({ visible: [], next: Infinity });
});
