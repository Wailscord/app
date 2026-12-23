import { expect, test, vi } from "vitest";
import { discordMediaURL } from "@/utils/externalURL";
import { boardGameAsset } from "./boardMedia";

vi.mock("@/platform/native", () => ({ proxied: (url: string) => url }));

test("Board media accepts signed Discord CDN and image proxy URLs without stripping the signature", () => {
  for (const host of ["cdn.discordapp.com", "media.discordapp.net", "images-ext-1.discordapp.net", "images-ext-2.discordapp.net"]) {
    const url = `https://${host}/attachments/123/456/a.mp4?ex=ab&hm=12%2F34`;
    expect(discordMediaURL(url)).toBe(url);
  }
});

test("Board fields cannot direct the media proxy to arbitrary URLs or smuggle an asset path", () => {
  for (const value of ["https://cdn.discordapp.com.evil.example/a", "http://cdn.discordapp.com/a", "https://cdn.discordapp.com:8080/a",
    "https://other.example@cdn.discordapp.com/a", "//cdn.discordapp.com/a", "file:///private/tmp/not-media", "data:text/html,test"]) {
    expect(discordMediaURL(value)).toBeUndefined();
    expect(boardGameAsset("12", { type: "url", value }, 128)).toBeUndefined();
  }
  expect(boardGameAsset("12", { type: "hash", value: "../../not-an-asset" }, 128)).toBeUndefined();
});
