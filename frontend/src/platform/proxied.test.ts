import { expect, test } from "vitest";
import { originalURL, proxied } from "./native";

test("a Discord address goes through the proxy once", () => {
  const avatar = "https://cdn.discordapp.com/avatars/1/a.webp?size=96";
  const route = "/dmedia/cdn.discordapp.com/avatars/1/a.webp?size=96";
  expect(proxied(avatar)).toBe(route);
  expect(proxied(proxied(avatar))).toBe(route);
  expect(originalURL(route)).toBe(avatar);
  expect(proxied("/assets/icon.svg")).toBe("/dmedia/discord.com/assets/icon.svg");
  expect(proxied("blob:wails/1")).toBe("blob:wails/1");
  expect(proxied("")).toBeUndefined();
});
