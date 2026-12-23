import { describe, expect, it } from "vitest";
import { embedAlbums, embedImages, galleryKey, galleryThumbnail, galleryVideo, galleryWarning, profileMedia, visibleGallery } from "./gallery";

const image = { id: "1", url: "https://example.com/image.jpg", description: "A blue bicycle" };
const spoiler = { id: "2", url: "https://example.com/movie.mp4", filename: "SPOILER_movie.mp4" };
const explicit = { id: "3", url: "https://example.com/hidden.jpg", flags: 16 };
const clip = { id: "4", url: "https://example.com/clip.webm", flags: 1 };
const mixed = [image, spoiler, explicit, clip];
const none = new Set<string>();

describe("media gallery visibility", () => {
  it("loads only Discord thumbnails and keeps the signature when requesting a video poster", () => {
    const proxy_url = "https://media.discordapp.net/attachments/10/20/clip.mp4?ex=a&hm=12%2F34";
    expect(galleryThumbnail({ ...clip, proxy_url })).toBe(`${proxy_url}&format=webp`);
    expect(galleryThumbnail({ ...image, proxy_url: "https://media.discordapp.net.evil.example/a" })).toBeUndefined();
    expect(galleryThumbnail({ ...clip, url: "https://cdn.discordapp.com/attachments/10/20/clip.webm" })).toBeUndefined();
    expect(galleryThumbnail({ ...image, videoSrc: clip.url })).toBeUndefined();
    expect(galleryThumbnail({ ...image, proxy_url: "https://images-ext-1.discordapp.net/external/xyz" }))
      .toBe("https://images-ext-1.discordapp.net/external/xyz");
  });

  it("honors explicit image and video types before inferring playback from a filename", () => {
    const url = "https://media.discordapp.net/external/xyz/cover.mp4?format=webp";
    const poster = { url, videoSrc: null };
    expect(galleryVideo(poster)).toBeNull();
    expect(galleryThumbnail(poster)).toBe(url);
    expect(galleryVideo({ url })).toBe(url);
    expect(galleryVideo({ ...image, videoSrc: clip.url })).toBe(clip.url);
  });

  it("keeps the active media and its download target aligned when hidden tiles precede it", () => {
    const gallery = visibleGallery(mixed, galleryKey(clip, 3), false, none);
    expect(gallery?.visible.map(({ item }) => item.url)).toEqual([image.url, clip.url]);
    expect(gallery?.visible[gallery.index].item).toBe(clip);
    expect(visibleGallery(mixed, galleryKey(spoiler, 1), false, none)).toBeNull();
  });

  it("never treats always-show spoilers as consent for sensitive images or videos", () => {
    const sensitiveClip = { ...clip, flags: 25 };
    const gallery = visibleGallery([...mixed, sensitiveClip], galleryKey(spoiler, 1), true, none);
    expect(gallery?.visible.map(({ item }) => item)).toEqual([image, spoiler, clip]);
    expect(galleryWarning(sensitiveClip, 4, true, none)).toBe("explicit");
    expect(visibleGallery(mixed, galleryKey(explicit, 2), true, none)).toBeNull();
  });

  it("reveals only the chosen item, not replacements with a reused component id", () => {
    const revealed = new Set([galleryKey(spoiler, 1)]);
    const gallery = visibleGallery(mixed, galleryKey(image, 0), false, revealed);
    expect(gallery?.visible.map(({ item }) => item)).toEqual([image, spoiler, clip]);
    expect(galleryWarning({ ...spoiler, url: "https://example.com/new.mp4" }, 1, false, revealed)).toBe("spoiler");
    expect(galleryWarning({ ...spoiler, flags: 16 }, 1, false, revealed)).toBe("explicit");
    expect(visibleGallery([image], galleryKey(spoiler, 1), false, revealed)).toBeNull();
  });

  it("groups only image continuations of the same link and keeps a separate captioned embed", () => {
    const url = "https://example.com/album";
    const intro = { title: "An unrelated link" };
    const separate = { url, title: "Second caption", image: explicit };
    const embeds = [intro, { url, image }, { url, image: spoiler }, { url, image: clip }, separate];
    const grouped = embedAlbums(embeds);
    expect(grouped).toEqual([intro, { url, image, images: [image, spoiler, clip] }, separate]);
    expect(visibleGallery(embedImages(grouped[1]), galleryKey(image, 0), false, none)?.visible.map(({ item }) => item)).toEqual([image, clip]);
  });

  it("does not merge a sensitive card into an unmarked album or treat a content warning as a spoiler", () => {
    const url = "https://example.org/album";
    for (const flags of [16, 64, 128]) {
      const cards = [{ url, image }, { url, image: clip, flags }];
      expect(embedAlbums(cards)).toEqual(cards);
      expect(galleryWarning({ ...image, flags }, 0, true, none)).toBe("explicit");
    }
  });

  it("keeps each track when an album repeats the same link and artwork", () => {
    const url = "https://example.org/album";
    const tracks = ["a", "b"].map((id) => ({ type: "audio", url, image, audio: { url: `${url}/${id}.mp3` } }));
    expect(embedAlbums(tracks)).toEqual(tracks);
  });

  it("keeps an explicit warning when an album repeats its cover without the flag", () => {
    const album = embedImages({ image: explicit, images: [{ url: explicit.url }, image] });
    expect(galleryWarning(album[0], 0, true, none)).toBe("explicit");
  });

  it("uses the complete embed album, including a separate primary image, without duplicating it", () => {
    const flagged = { url: "https://example.com/private.png", flags: 8 };
    const signed = { url: "https://example.com/SPOILER_hidden.png?x=1" };
    const last = { url: "https://example.com/last.png", description: "A second bicycle" };
    for (const images of [[flagged, signed, last], [image, flagged, signed, last]]) {
      const album = embedImages({ image, images });
      const gallery = visibleGallery(album, galleryKey(last, 3), false, none);
      expect(gallery?.visible.map(({ item }) => item.description)).toEqual(["A blue bicycle", "A second bicycle"]);
      expect(gallery?.visible[gallery.index].item.url).toBe(last.url);
    }
  });
});

describe("full profile media", () => {
  it("keeps the guild asset and animation when requesting the largest CDN size", () => {
    const item = profileMedia("/dmedia/cdn.discordapp.com/guilds/1/users/2/banners/a_abc.webp?size=600&animated=true", "Banner", "alex");
    expect(item.url).toBe("https://cdn.discordapp.com/guilds/1/users/2/banners/a_abc.webp?size=4096&animated=true");
    expect(item.filename).toBe("alex-Banner.webp");
  });

  it("does not resize a fixed-size default avatar", () => {
    const item = profileMedia("/dmedia/discord.com/assets/avatar.png", "Avatar", "alex");
    expect(item.url).toBe("https://discord.com/assets/avatar.png");
  });
});
