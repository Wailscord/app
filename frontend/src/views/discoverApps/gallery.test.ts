import { expect, test } from "vitest";
import { directorySlides } from "./gallery";

function slides(...carousel_items: { type: number; url: string; proxy_url?: string }[]) {
  return directorySlides({ id: "10", name: "Gallery", directory_entry: { carousel_items } });
}

const video = { type: 2, url: "https://youtu.be/jfKfPfyJRdk?si=user-sharing-token" };
const image = { type: 1, url: "https://i.imgur.com/hYripNf.png", proxy_url: "https://images-ext-1.discordapp.net/external/abc/https/i.imgur.com/hYripNf.png" };

test("directory uses Discord's proxy rather than leaking to external posters and keeps signatures in the viewer", () => {
  const signed = "https://cdn.discordapp.com/attachments/10/20/file.png?width=1280&height=720&ex=ab&hm=12%2F34&size=64";
  expect(slides(image, video, { type: 1, url: signed })).toEqual([
    { kind: "image", url: image.proxy_url, full: `${image.proxy_url}?size=2048` },
    { kind: "youtube", id: "jfKfPfyJRdk" },
    { kind: "image", url: signed, full: "https://cdn.discordapp.com/attachments/10/20/file.png?ex=ab&hm=12%2F34&size=2048" },
  ]);
  expect(slides({ ...image, proxy_url: undefined }, { ...image, proxy_url: "https://cdn.discordapp.com@tracker.example/p.png" },
    { ...image, proxy_url: "https://images-ext-1.discordapp.net.evil.example/a" }, { ...video, type: 3 },
    { ...video, url: "https://evil.example/redirect?url=https://youtu.be/jfKfPfyJRdk" })).toEqual([]);
});

test("the full viewer keeps repeated images beyond the twelfth carousel slot", () => {
  const items = slides({ type: 0, url: "" }, ...Array.from({ length: 11 }, () => image), video,
    { ...image, proxy_url: "https://untrusted.example/p.png" }, image);
  expect(items[11]).toEqual({ kind: "youtube", id: "jfKfPfyJRdk" });
  expect(items[12]).toEqual({ kind: "image", url: image.proxy_url, full: `${image.proxy_url}?size=2048` });
  expect(items[12]).not.toBe(items[0]);
  expect(items).toHaveLength(13);
});
