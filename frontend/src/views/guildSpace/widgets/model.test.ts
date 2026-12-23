import { expect, test } from "vitest";
import type { PermissionOverwrite } from "@/discord/types";
import { ACTIVITY_PERMISSION, activityOverwrites, filterLeaderboard, filterMusic, gamesData, imageTextConfig, leaderboardData, leaderboardPodium, musicData, musicEmpty, selectedActivityRoles, type LeaderboardData, type MusicData } from "./model";

const leaderboard: LeaderboardData = { stat: 1, week_start_ts: 0, entries: [
  { user_id: "me", rank: 1, value: 7_200_000, time_played_seconds: 7200, application_ids: ["game"], application_count: 1 },
  { user_id: "other", rank: 2, value: 3_600_000, time_played_seconds: 3600, application_ids: ["game"], application_count: 1 },
] };
const music: MusicData = { ranked_songs: [{ track_external_id: "song", plays: 4 }], ranked_artists: [], top_listeners: [{ user_id: "me" }, { user_id: "other" }] };

test("missing or malformed hydration stays unavailable instead of becoming an empty widget", () => {
  for (const value of [undefined, null, {}, [], { entries: null }, { games: [], user_ids: [], total_users: 3 }]) {
    expect(leaderboardData(value)).toBeUndefined();
    expect(gamesData(value)).toBeUndefined();
    expect(musicData(value)).toBeUndefined();
  }
  expect(leaderboardData({ ...leaderboard, entries: [{ ...leaderboard.entries[0], application_ids: null }] })).toBeUndefined();
  expect(musicData({ ...music, top_listeners: [{ user_id: "me", tracks: [null] }] })).toBeUndefined();
  expect(gamesData({ games: [], user_ids: [], total_users: 0, total_games: 0 })).toEqual({ games: [], user_ids: [], total_users: 0, total_games: 0 });
});

test("personal activity disappears and ranks close when contribution is disabled", () => {
  expect(filterLeaderboard(leaderboard, "me", false).entries).toEqual([{ ...leaderboard.entries[1], rank: 1 }]);
  expect(leaderboard.entries[0].rank).toBe(1);
  expect(filterLeaderboard(leaderboard, "me", true)).toBe(leaderboard);
  expect(filterLeaderboard(leaderboard, null, false)).toBe(leaderboard);
});

test("Spotify self entries require contribution and a visible status without exposing offline listening", () => {
  for (const status of ["offline", "invisible"]) expect(filterMusic(music, "me", true, status).top_listeners).toEqual([{ user_id: "other" }]);
  expect(filterMusic(music, "me", false, "online").top_listeners).toEqual([{ user_id: "other" }]);
  expect(filterMusic(music, "me", true, "online")).toBe(music);
  expect(music.top_listeners).toEqual([{ user_id: "me" }, { user_id: "other" }]);
});

test("leaderboard podium requires three participants and the final Pacific competition day", () => {
  const three = { ...leaderboard, entries: [...leaderboard.entries, { ...leaderboard.entries[1], user_id: "third", rank: 3 }] };
  expect(leaderboardPodium({ ...three, day_pt: "1970-01-07" })).toBe(true);
  expect(leaderboardPodium({ ...three, day_pt: "1970-01-06" })).toBe(false);
  expect(leaderboardPodium({ ...leaderboard, day_pt: "1970-01-07" })).toBe(false);
  expect(leaderboardPodium({ ...three, day_pt: "invalid" })).toBe(false);
});

test("music empty state follows actual play counts", () => {
  expect(musicEmpty(music)).toBe(false);
  expect(musicEmpty({ ...music, ranked_songs: [] })).toBe(true);
  expect(musicEmpty({ ...music, ranked_songs: [{ track_external_id: "song", plays: 0 }] })).toBe(true);
});

test("Whiteboard role edits preserve member entries and all unrelated permission bits", () => {
  const activity = "549755813888";
  const original: PermissionOverwrite[] = [
    { id: "guild", type: 0, allow: "1024", deny: "2048" },
    { id: "old", type: 0, allow: "549755814912", deny: "64" },
    { id: "selected", type: 0, allow: "8192", deny: "549755813904" },
    { id: "member", type: 1, allow: activity, deny: "4194304" },
  ];
  const next = activityOverwrites(original, "guild", ["selected", "new"]);
  expect(next).toEqual([
    { id: "guild", type: 0, allow: "1024", deny: "549755815936" },
    { id: "old", type: 0, allow: "1024", deny: "64" },
    { id: "selected", type: 0, allow: "549755822080", deny: "16" },
    original[3],
    { id: "new", type: 0, allow: activity, deny: "0" },
  ]);
  expect(selectedActivityRoles(next, "guild")).toEqual(["selected", "new"]);
  expect(original[1].allow).toBe("549755814912");
  expect(next[3]).toBe(original[3]);
  expect(ACTIVITY_PERMISSION).toBe(549755813888n);
});

test("allowing everyone clears only activity restrictions and retains unrelated overrides", () => {
  const member: PermissionOverwrite = { id: "member", type: 1, allow: "549755813888", deny: "0" };
  expect(activityOverwrites([
    { id: "guild", type: 0, allow: "16", deny: "549755813920" },
    { id: "role", type: 0, allow: "549755813952", deny: "128" }, member,
  ], "guild", [])).toEqual([
    { id: "guild", type: 0, allow: "16", deny: "32" },
    { id: "role", type: 0, allow: "64", deny: "128" }, member,
  ]);
  expect(activityOverwrites([], "guild", ["role", "role"])).toEqual([
    { id: "guild", type: 0, allow: "0", deny: "549755813888" },
    { id: "role", type: 0, allow: "549755813888", deny: "0" },
  ]);
});

test("image editor accepts a body or retained image but never a title alone", () => {
  const config = { type: "image_text", image_hash: "saved", text: "old" };
  expect(imageTextConfig(config, "Title", "", undefined)).toEqual({ type: "image_text", image_hash: "saved", title: "Title", text: null });
  expect(imageTextConfig(config, "Title", "", null)).toBeUndefined();
  expect(imageTextConfig({ type: "image_text" }, "Title", "", undefined)).toBeUndefined();
  expect(imageTextConfig(config, "", " ", null)).toEqual({ type: "image_text", image_hash: "saved", title: null, text: " ", image: null });
  expect(imageTextConfig(config, "x".repeat(101), "body", undefined)).toBeUndefined();
  expect(imageTextConfig(config, "Title", "x".repeat(501), undefined)).toBeUndefined();
  expect(imageTextConfig(config, "", "", "data:image/png;base64,actual")).toEqual({ type: "image_text", image_hash: "saved", title: null, text: null, image: "data:image/png;base64,actual" });
});
