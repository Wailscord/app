import { expect, test } from "vitest";
import { mediaLinks, mediaPosters } from "./postEmbeds";

const one = "https://tenor.com/view/wailscord-wave-1337";
const two = "https://youtu.be/Qz91Lh2cZ4o";

test("unsent drafts unfurl four distinct visible media shares, never signed URLs or hidden destinations", () => {
  const links = [one, two, "https://vimeo.com/901", "https://www.twitch.tv/videos/987"];
  expect(mediaLinks([
    "https://someone:password@tenor.com/view/personal-123",
    "https://tenor.com.evil.example/view/cats-123", "https://cdn.discordapp.com/attachments/15/17/photo.png?ex=123&hm=secret",
    "https://example.com/private", "https://discord.gift/private", "https://youtu.be/Qz91Lh2cZ4o?token=hidden",
    "||https://vimeo.com/123||", "<https://vimeo.com/456>", "[example](https://vimeo.com/789)", "`https://vimeo.com/101`",
    one, one, ...links, "https://vimeo.com/777",
  ].join("\n"))).toEqual(links);
});

test("preview responses cannot reorder the mosaic, reveal spoilers or point the WebView at external servers", () => {
  const a = "https://media.discordapp.net/attachments/1/2/photo.png";
  const b = "https://images-ext-1.discordapp.net/external/xyz/cover.jpg";
  expect(mediaPosters([one, two], [
    { url: two, image: { url: b } }, { url: one, thumbnail: { url: "https://other.example/file.png" } },
    { url: one, thumbnail: { url: b, flags: 8 } }, { url: one, thumbnail: { proxy_url: a, url: "https://example.com/original" } },
    { url: one + "0", thumbnail: { url: "https://media.discordapp.net/other.png" } },
  ])).toEqual([a, b]);
});
