import { describe, expect, it } from "vitest";
import type { Channel } from "@/discord/types";
import { filterPosts, gamePostGroups, matchesTags, sortPosts } from "./logic";

const posts: Channel[] = [
  { id: "100", type: 11, name: "Feedback", last_message_id: "900", applied_tags: ["a", "b"] },
  { id: "200", type: 11, name: "Help", last_message_id: "800", applied_tags: ["b"] },
  { id: "300", type: 11, name: "News", last_message_id: "700" },
];

it("ages a lobby at its exact deadline, respecting pins, voice activity and explicit archives", () => {
  const now = Date.UTC(2032, 0, 1);
  const meta = { archived: false, locked: false, auto_archive_duration: 60, archive_timestamp: new Date(now - 3_600_000).toISOString() };
  const lobby = { ...posts[0], thread_metadata: meta };
  const pin = { ...lobby, id: "101", flags: 2 };
  const voice = { ...lobby, id: "102", last_non_message_activity_timestamp: new Date(now - 60_000).toISOString() };
  const archived = { ...voice, id: "103", thread_metadata: { ...meta, archived: true } };
  const recent = { ...lobby, id: "104", last_message_id: String(BigInt(now - 1420070400000) << 22n) };
  const sorted = [pin, archived, lobby, voice, recent];
  expect(gamePostGroups(sorted, now - 1)).toEqual({ posts: [pin, lobby, voice, recent, archived], divider: 4, expiresAt: now });
  expect(gamePostGroups(sorted, now)).toEqual({ posts: [pin, voice, recent, lobby, archived], divider: 3, expiresAt: now + 3_540_000 });
  expect(gamePostGroups([archived, lobby], now)).toEqual({ posts: [lobby, archived], divider: undefined, expiresAt: Infinity });
});
describe("forum tag filters", () => {
  it("keeps every post when no tags are selected", () => {
    expect(matchesTags(posts[2], new Set(), "match_all")).toBe(true);
  });
  it("matches any selected tag by default", () => {
    expect(filterPosts(posts, { sort: "latest-activity", tags: new Set(["a", "b"]), tagSetting: "match_some" }).map((p) => p.id)).toEqual(["100", "200"]);
  });
  it("requires all selected tags in Match All mode", () => {
    expect(filterPosts(posts, { sort: "latest-activity", tags: new Set(["a", "b"]), tagSetting: "match_all" }).map((p) => p.id)).toEqual(["100"]);
  });
  it("hides resolved reports even if a known thread was archived after opening the channel", () => {
    const filter = { sort: "latest-activity", tags: new Set(["b"]), tagSetting: "match_some" } as const;
    const resolved = { ...posts[0], thread_metadata: { archived: true, locked: false, archive_timestamp: "2026-03-20T00:00:00Z", auto_archive_duration: 1440 } };
    expect(filterPosts([resolved, posts[1]], { ...filter, hideArchived: true })).toEqual([posts[1]]);
    expect(filterPosts([resolved, posts[1]], filter)).toEqual([resolved, posts[1]]);
  });
  it("combines the name query and tag filter", () => {
    expect(filterPosts(posts, { sort: "latest-activity", tags: new Set(["b"]), tagSetting: "match_some", query: "  FEED  " }).map((p) => p.id)).toEqual(["100"]);
  });
});

describe("forum sort order", () => {
  it("sorts by newest activity or creation without mutating its input", () => {
    expect(sortPosts(posts, "latest-activity").map((p) => p.id)).toEqual(["100", "200", "300"]);
    expect(sortPosts(posts, "creation-date").map((p) => p.id)).toEqual(["300", "200", "100"]);
    expect(posts[0].id).toBe("100");
  });
  it("puts pinned posts first", () => {
    const pinned = { ...posts[2], flags: 2 };
    expect(sortPosts([...posts.slice(0, 2), pinned], "latest-activity").map((p) => p.id)).toEqual(["300", "100", "200"]);
  });
  it("compares snowflake IDs without losing precision", () => {
    const a = { ...posts[0], id: "100000000000000001", last_message_id: "900000000000000001" };
    const b = { ...posts[1], id: "100000000000000002", last_message_id: "900000000000000002" };
    expect(sortPosts([a, b], "latest-activity").map((p) => p.id)).toEqual([b.id, a.id]);
  });
});
