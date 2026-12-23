import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import type { Embed } from "@/discord/types";
import type * as Stores from "@/stores";
import { MessageEmbed } from "./embeds";

vi.mock("@/platform/native", () => ({ proxied: (url: string) => url }));
vi.mock("@/stores", async (load) => {
  const stores = await load<typeof Stores>();
  return { ...stores, useUserSetting: (setting: unknown) => setting === stores.renderSpoilers ? "ON_CLICK" : true };
});

const video = { url: "https://w.soundcloud.com/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F42", width: 640, height: 166 };
const thumbnail = { url: "https://media.example/cover.jpg", width: 300, height: 300 };
function render(overrides: Partial<Embed> = {}, spoiler = false) {
  const embed = { type: "video", title: "Track", provider: { name: "SoundCloud" }, video, thumbnail, ...overrides };
  return renderToStaticMarkup(<MessageEmbed embed={embed} channelId="1" edited={null} spoiler={spoiler} />);
}

const audio = { url: "https://podcast.example/original.mp3", proxy_url: "https://media.discordapp.net/external/xyz/episode.mp3", description: "Trailer" };

test("audio has no attachment privileges, does not autoplay, and uses Discord's proxy even alongside video data", () => {
  const html = render({ type: "audio", audio, description: "New episode", thumbnail: { ...thumbnail, proxy_url: "https://images-ext-1.discordapp.net/external/xyz/album.jpg" } });
  expect(html).toContain('aria-label="Trailer"');
  expect(html).toContain('aria-label="Play"');
  expect(html).toContain('preload="none"');
  expect(html).toContain(audio.proxy_url);
  expect(html).toContain("New episode");
  expect(html).toContain("album.jpg");
  expect(html).not.toMatch(/autoPlay|original\.mp3|<iframe|<video|audioMetadata|voice message|Download/i);
  expect(render({ type: "audio", audio }, true)).not.toContain("episode.mp3");
  for (const flags of [8, 16, 64, 128]) {
    const hidden = render({ type: "audio", audio: { ...audio, flags } });
    expect(hidden).toContain("obscureWarning");
    expect(hidden).not.toMatch(/<audio|episode\.mp3|Trailer/);
  }
});

test("untrusted or missing audio proxies use safe image fallback without requests to the media owner", () => {
  for (const proxy_url of [undefined, "", "http://cdn.discordapp.com/track", "https://media.discordapp.net.evil.example/a", "https://u@cdn.discordapp.com/a", "data:audio/wav;base64,AB"]) {
    const html = render({ type: "audio", audio: { ...audio, proxy_url }, image: { url: "https://cdn.discordapp.com/attachments/4/8/cover.png" },
      author: { name: "Radio", icon_url: "https://example.org/author.png" }, footer: { text: "Radio", icon_url: "https://example.org/footer.png" } });
    expect(html).toContain("cover.png");
    expect(html).not.toMatch(/<audio|<iframe|<video|podcast\.example|media\.example|example\.org/);
  }
  expect(render({ type: "rich", audio })).not.toContain("episode.mp3");
});

test("the media itself replaces the description only on video, image and GIF cards", () => {
  for (const type of ["image", "gifv", "video"]) expect(render({ type, description: "Duplicate" })).not.toContain("Duplicate");
  expect(render({ type: "article", description: "Visible" })).toContain("Visible");
});

test("SoundCloud shows a fitted cover and play control without loading the widget before activation", () => {
  const html = render();
  expect(html).toContain("cover.jpg");
  expect(html).toContain("embedVideoActions");
  expect(html).toContain("aspect-ratio:400 / 144");
  expect(html).not.toMatch(/w\.soundcloud\.com|<iframe|<video/);
  expect(render({}, true)).not.toMatch(/cover\.jpg|embedVideoActions|<iframe/);
  expect(render({ thumbnail: { ...thumbnail, flags: 16 } })).not.toMatch(/cover\.jpg|embedVideoActions|<iframe/);
});

test("a proxied video takes precedence over a remote widget, and the provider name alone never enables one", () => {
  const proxied = render({ video: { ...video, proxy_url: "https://media.example/clip.mp4" } });
  expect(proxied).toContain("clip.mp4");
  expect(proxied).not.toMatch(/w\.soundcloud\.com|embedVideoActions/);
  const invalid = render({ video: { ...video, url: "https://w.soundcloud.com.evil.example/player" } });
  expect(invalid).not.toMatch(/embedVideoActions|<iframe/);
  expect(invalid).toContain('preload="none"');
});

test("YouTube shows only a local Play control or a Discord-served poster until approved", () => {
  const youtube = {
    video: { url: "https://www.youtube.com/embed/jfKfPfyJRdk?origin=https://evil.example", width: 1280, height: 720 },
    provider: { name: "YouTube" }, thumbnail: { ...thumbnail, url: "https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg" },
  };
  const html = render(youtube);
  expect(html).toContain("Play video: Track");
  expect(html).not.toMatch(/<iframe|<video|i\.ytimg\.com|youtube\.com\/embed|evil\.example/);
  const cover = { ...youtube.thumbnail, proxy_url: "https://images-ext-1.discordapp.net/external/abc/cover.jpg" };
  expect(render({ ...youtube, thumbnail: cover })).toContain(cover.proxy_url);
  expect(render({ ...youtube, thumbnail: { ...cover, flags: 16 } })).not.toMatch(/cover\.jpg|videoEmbedPoster|<iframe/);
  expect(render(youtube, true)).not.toMatch(/videoEmbedPoster|<iframe/);
});

test("narrow YouTube embeds can fit a native viewport without widening unrelated widgets", () => {
  const portrait = { width: 120, height: 480 };
  const youtube = render({ provider: { name: "YouTube" }, video: { url: "https://www.youtube.com/embed/jfKfPfyJRdk", ...portrait } });
  expect(youtube).toContain("width:200px;aspect-ratio:200 / 450");
  expect(youtube).toContain("max-width:min(100%, 233px)");
  expect(youtube).not.toMatch(/<iframe|youtube\.com/);
  expect(render({ video: { ...video, ...portrait } })).toContain("width:150px;aspect-ratio:150 / 300");
});

test("TikTok keeps the player, remote poster and creator icons offline until consent", () => {
  const tiktok = {
    video: { url: "https://www.tiktok.com/player/v1/6718335390845095173?playlist=2", width: 540, height: 960 },
    provider: { name: "TikTok" }, thumbnail: { ...thumbnail, url: "https://cdn.example/poster.jpg" },
    author: { name: "Creator", icon_url: "https://cdn.example/author.png" }, footer: { text: "Footer", icon_url: "https://cdn.example/icon.png" },
  };
  const html = render(tiktok);
  expect(html).toContain("Play video: Track");
  expect(html).toContain("TikTok");
  expect(html).not.toMatch(/<iframe|<video|cdn\.example|tiktok\.com|playlist=2/);
  const cover = { ...tiktok.thumbnail, proxy_url: "https://media.discordapp.net/external/xyz/cover.jpg" };
  expect(render({ ...tiktok, thumbnail: cover })).toContain(cover.proxy_url);
  expect(render({ ...tiktok, thumbnail: { ...cover, flags: 16 } })).not.toMatch(/cover\.jpg|videoEmbedPoster|<iframe/);
  expect(render(tiktok, true)).not.toContain("Play video: Track");
  expect(render({ ...tiktok, video: { ...tiktok.video, proxy_url: "https://media.discordapp.net/clip.mp4" } })).toContain("clip.mp4");
});
