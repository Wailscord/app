import { expect, test } from "vitest";
import type { Message } from "@/discord/types";
import { defaultPostReaction, postPreview } from "./preview";

const first: Message = {
  id: "42", channel_id: "42", type: 0,
  author: { id: "7", username: "nova", discriminator: "0", avatar: null, global_name: null },
  timestamp: "2026-03-12T14:00:00Z", edited_timestamp: null, pinned: false, tts: false,
  mentions: [], mention_roles: [], mention_everyone: false,
  content: "Starter text",
  attachments: [{ id: "1", filename: "private.png", size: 12, content_type: "image/png", url: "image", proxy_url: "proxy" }],
  embeds: [{ thumbnail: { url: "embed", proxy_url: "embed-proxy" } }],
  reactions: [{ count: 2, emoji: { name: "wave", id: "2" }, count_details: { normal: 2, burst: 0 }, me: false, me_burst: false, burst_colors: [] }],
};

test("gallery covers take priority without leaking spoiler covers or replacing the starter filename", () => {
  const cover = { ...first.attachments[0], id: "2", filename: "cover.webp", flags: 2, proxy_url: "preview" };
  const post = { ...first, attachments: [...first.attachments, cover] };
  expect(postPreview(post, null, true)).toMatchObject({ thumbnail: "preview", filename: "private.png" });
  expect(postPreview({ ...post, attachments: [{ ...cover, flags: 10 }, ...first.attachments] }, null, true))
    .toMatchObject({ thumbnail: "proxy", filename: "private.png" });
});
test.each(["blocked", "ignored", "suspended"] as const)("%s starters cannot fall back to file names or embed thumbnails", (reason) => {
  for (const message of [first, { ...first, content: "", attachments: [] }, { ...first, content: "" }]) {
    for (const media of [false, true]) {
      const preview = postPreview(message, reason, media);
      expect(preview.text).toBeUndefined();
      expect(preview.filename).toBeUndefined();
      expect(preview.thumbnail).toBeUndefined();
      expect(preview.reaction).toEqual(reason === "suspended" ? undefined : first.reactions?.[0]);
    }
  }
});

test("only the blocked list preview omits the author among blocked and ignored cards", () => {
  expect(postPreview(first, "blocked", false).showAuthor).toBe(false);
  expect(postPreview(first, "ignored", false).showAuthor).toBe(true);
  expect(postPreview(first, "blocked", true).showAuthor).toBe(true);
});

test("the top emoji uses combined counts, breaking ties by super reactions and then original order", () => {
  const reactions = [[4, 0], [1, 3], [3, 1], [1, 3]].map(([normal, burst], i) => ({
    emoji: { id: String(i), name: "wave" }, count: normal + burst,
    count_details: { normal, burst }, me: false, me_burst: false, burst_colors: [],
  }));
  expect(postPreview({ ...first, reactions }, null, false).reaction?.emoji.id).toBe("1");
  reactions[2].count_details.normal++;
  expect(postPreview({ ...first, reactions }, null, true).reaction?.emoji.id).toBe("2");
});

test("empty posts may show a default but missing and suspended starters never do", () => {
  const fallback = defaultPostReaction({ emoji_id: null, emoji_name: "wave" }, [], []);
  const empty = { ...first, reactions: [] };
  expect(postPreview(empty, null, false, fallback).reaction).toMatchObject({ emoji: { name: "wave" }, count: 0 });
  expect(postPreview(first, null, false, fallback).reaction?.count).toBe(2);
  expect(postPreview(empty, "suspended", true, fallback).reaction).toBeUndefined();
  expect(postPreview(undefined, null, false, fallback).reaction).toBeUndefined();
});

test("a custom default emoji needs its guild record, availability and an allowed role", () => {
  const setting = { emoji_id: "88", emoji_name: null };
  const emoji = { id: "88", name: "coffee", roles: ["4"], animated: true };
  expect(defaultPostReaction(setting, [], ["4"])).toBeUndefined();
  expect(defaultPostReaction(setting, [emoji], ["5"])).toBeUndefined();
  expect(defaultPostReaction(setting, [{ ...emoji, available: false }], ["4"])).toBeUndefined();
  expect(defaultPostReaction(setting, [emoji], ["4"])?.emoji).toEqual(emoji);
});

test("forum thumbnails skip suppressed, internal and sensitive cards instead of loading the poster", () => {
  const source = { ...first, attachments: [] };
  const poster = { url: "media", proxy_url: "poster" };
  for (const flags of [4, 32768]) expect(postPreview({ ...source, flags }, null, true).thumbnail).toBeUndefined();
  for (const embed of [{ type: "post_preview", image: poster }, { thumbnail: poster, flags: 128 },
    { thumbnail: poster, video: { url: "hidden", flags: 16 } }, { image: { ...poster, flags: 8 } }]) {
    expect(postPreview({ ...source, embeds: [embed] }, null, true).thumbnail).toBeUndefined();
  }
  expect(postPreview({ ...source, embeds: [{ type: "rich", image: poster }] }, null, true).thumbnail).toBe("poster");
});

test("lifting a restriction restores the cached starter and its attachment before the embed", () => {
  expect(postPreview(first, "ignored", true).thumbnail).toBeUndefined();
  expect(postPreview(first, null, true)).toMatchObject({ text: "Starter text", thumbnail: "proxy" });
  expect(postPreview({ ...first, attachments: [] }, null, true).thumbnail).toBe("embed-proxy");
});
