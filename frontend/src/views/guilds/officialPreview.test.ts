import { expect, test } from "vitest";
import { file, Writer } from "@/platform/mock/fixtures/kit";
import { AttachmentFlags, MessageFlags } from "@/views/chat/constants";
import { officialPreview } from "./officialPreview";

const message = new Writer("10", null).say(1, "nova", "Notes", { flags: MessageFlags.IS_GUILD_OFFICIAL });
const image = file("a.png", "https://cdn.discordapp.com/attachments/10/20/a.png", 8000, "image/png");
const doc = file("notes.pdf", "https://cdn.discordapp.com/attachments/10/21/notes.pdf", 6500, "application/pdf");
const thumbnail = { url: "https://external.example/a.png", proxy_url: "https://media.discordapp.net/external/xyz/a.png" };

test("an attachment takes priority over an embed and file previews carry no download URL", () => {
  const preview = officialPreview({ ...message, attachments: [doc, image], embeds: [{ thumbnail }] });
  expect(preview.thumbnail?.poster).toBe(image.proxy_url);
  expect(preview.file).toEqual({ filename: doc.filename, size: doc.size });
});

test("marked content cannot reveal protected files or private embed artwork", () => {
  for (const flags of [AttachmentFlags.IS_SPOILER, AttachmentFlags.CONTAINS_EXPLICIT_MEDIA, AttachmentFlags.IS_THUMBNAIL]) {
    const preview = officialPreview({ ...message, attachments: [{ ...doc, flags }, { ...image, flags }] });
    expect(preview.file).toBeUndefined();
    expect(preview.thumbnail).toBeUndefined();
  }
  for (const embed of [
    { thumbnail: { ...thumbnail, proxy_url: "https://cdn.discordapp.com.evil.example/a.png" } },
    { thumbnail, flags: AttachmentFlags.CONTAINS_GORE_CONTENT },
    { thumbnail, video: { ...thumbnail, flags: AttachmentFlags.CONTAINS_SELF_HARM_CONTENT } },
  ]) expect(officialPreview({ ...message, embeds: [embed] }).thumbnail).toBeUndefined();
  expect(officialPreview({ ...message, content: "||https://example.com/a||", embeds: [{ thumbnail }] }).thumbnail).toBeUndefined();
  expect(officialPreview({ ...message, flags: MessageFlags.SUPPRESS_EMBEDS, embeds: [{ thumbnail }] }).thumbnail).toBeUndefined();
});

test("a video needs a trusted proxy and a still poster when autoplay is disabled", () => {
  const video = { url: "https://example.com/movie.mp4", proxy_url: "https://media.discordapp.net/external/xyz/movie.mp4?ex=3" };
  expect(officialPreview({ ...message, embeds: [{ type: "video", video }] }).thumbnail).toEqual({
    video: video.proxy_url, poster: video.proxy_url + "&format=webp",
  });
  expect(officialPreview({ ...message, embeds: [{ type: "gifv", video: { url: video.url }, thumbnail }] }).thumbnail).toEqual({ poster: thumbnail.proxy_url });
});

test("only visible V2 components contribute text, thumbnails or filenames", () => {
  const source = { ...message, content: "", flags: MessageFlags.IS_COMPONENTS_V2, attachments: [image, doc] };
  const hidden = { type: 17, spoiler: true, components: [
    { type: 10, content: "classified" }, { type: 11, media: { url: "attachment://a.png" } }, { type: 13, file: { url: "attachment://notes.pdf" } },
  ] };
  const preview = officialPreview({ ...source, components: [hidden, { type: 24, items: [{ components: [
    { type: 9, components: [{ type: 10, content: "public" }], accessory: { type: 11, media: thumbnail } },
  ] }] }] });
  expect(preview.nodes).toEqual([{ type: "text", content: "public" }]);
  expect(preview.file).toBeUndefined();
  expect(preview.thumbnail?.poster).toBe(thumbnail.proxy_url);
  const visible = officialPreview({ ...source, components: [{ ...hidden, spoiler: false }] });
  expect(visible.file?.filename).toBe(doc.filename);
  expect(visible.thumbnail?.poster).toBe(image.proxy_url);
});

test("a forwarded snapshot uses the forwarded content but cannot revive suppressed media", () => {
  const forward = { ...message, message_reference: { type: 1 as const }, message_snapshots: [{ message: { content: "Source", embeds: [{ thumbnail }] } }] };
  expect(officialPreview(forward).nodes).toEqual([{ type: "text", content: "Source" }]);
  expect(officialPreview(forward).thumbnail?.poster).toBe(thumbnail.proxy_url);
  expect(officialPreview({ ...forward, flags: MessageFlags.SUPPRESS_EMBEDS }).thumbnail).toBeUndefined();
});
