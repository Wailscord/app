import { describe, expect, it } from "vitest";
import type { Attachment, Embed, Message } from "@/discord/types";
import { avoidCall, inlineVisible, mediaSize } from "./geometry";
import { mediaSettings } from "./settings";
import { containsSource } from "./source";

function box(left: number, top: number, width: number, height: number) {
  return { left, top, width, height, right: left + width, bottom: top + height };
}

describe("sticky media placement", () => {
  const viewport = box(100, 100, 500, 300);
  it("floats at zero overlap and returns only once at least half the player fits", () => {
    expect(inlineVisible(true, box(100, 0, 100, 100), viewport)).toBe(false);
    expect(inlineVisible(true, box(100, 1, 100, 100), viewport)).toBe(true);
    expect(inlineVisible(false, box(100, 49, 100, 100), viewport)).toBe(false);
    expect(inlineVisible(false, box(100, 50, 100, 100), viewport)).toBe(true);
    expect(inlineVisible(false, box(550, 310, 100, 100), viewport)).toBe(false);
    expect(inlineVisible(false, box(0, 0, 2000, 1000), viewport)).toBe(true);
    expect(inlineVisible(true, box(100, 100, 0, 10), viewport)).toBe(false);
  });
  it("keeps iframe height at least 200px when possible and shrinks for small or portrait views", () => {
    expect(mediaSize(1312, 800, 16 / 9, true).min).toBeCloseTo(355.56);
    expect(mediaSize(1312, 800, 16 / 9, false)).toEqual({ min: 200, max: 480 });
    expect(mediaSize(720, 472, 0.5, false)).toEqual({ min: 130, max: 130 });
    expect(mediaSize(435, 850, 16 / 9, true)).toEqual({ min: 275, max: 275 });
  });
  it("avoids a second floating call without overwriting the preferred corner", () => {
    expect(avoidCall("top-left", "top-left")).toBe("bottom-left");
    expect(avoidCall("bottom-right", "bottom-right")).toBe("top-left");
    expect(avoidCall("bottom-right", "bottom-left")).toBe("bottom-right");
  });
  it("rejects malformed or out-of-range settings and does not infer opt-in", () => {
    expect(mediaSettings(JSON.parse('{"enabled":"yes","position":"bad","size":null}'))).toEqual({ enabled: false, position: "top-left", size: .1 });
    expect(mediaSettings({ enabled: true, position: "top-right", size: 2 })).toEqual({ enabled: true, position: "top-right", size: 1 });
    expect(mediaSettings({ size: -1 }).size).toBe(0);
  });
});

describe("source removal while offscreen", () => {
  const file: Attachment = { id: "8123", url: "https://example.com/a.mp4", filename: "a.mp4", size: 80, proxy_url: "" };
  const embed: Embed = { type: "video", url: "https://example.com/player", video: { url: file.url } };
  const message = { attachments: [file], embeds: [embed] } as Message;
  it("requires the same file, not just its id, across edits", () => {
    expect(containsSource(message, { file })).toBe(true);
    expect(containsSource({ ...message, attachments: [] }, { file })).toBe(false);
    expect(containsSource({ ...message, attachments: [{ ...file, url: "other" }] }, { file })).toBe(false);
    expect(containsSource({ ...message, attachments: [{ ...file, flags: 16 }] }, { file })).toBe(false);
  });
  it("requires the same embed URL, source and visibility", () => {
    const source = { embed, inline: false };
    expect(containsSource(message, source)).toBe(true);
    expect(containsSource({ ...message, embeds: [{ ...embed, video: { url: "replacement" } }] }, source)).toBe(false);
    expect(containsSource({ ...message, flags: 4 }, source)).toBe(false);
    expect(containsSource({ ...message, embeds: [] }, source)).toBe(false);
  });
  it("resolves component-gallery references and stops on removal even with the attachment still present", () => {
    const source = { file: { ...file, flags: 0 }, gallery: true };
    const gallery = { type: 12, items: [{ media: { url: "attachment://a.mp4" } }] };
    expect(containsSource({ ...message, components: [{ type: 17, components: [gallery] }] }, source)).toBe(true);
    expect(containsSource({ ...message, components: [] }, source)).toBe(false);
  });
});
