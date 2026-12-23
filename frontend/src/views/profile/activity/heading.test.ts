import { expect, test } from "vitest";
import type { Activity } from "@/discord/types";
import type { MemberActivityEntry } from "@/discord/memberActivity";
import { recentEntries } from "@/stores/recentActivity";
import { activityHeading } from "./heading";

const activity = (fields: Partial<Activity>): Activity => ({ name: "Celeste", type: 0, ...fields });

test("the heading names the platform an activity runs on", () => {
  expect(activityHeading(activity({}))).toBe("Playing");
  expect(activityHeading(activity({ platform: "xbox" }))).toBe("Playing on Xbox");
  expect(activityHeading(activity({ platform: "ps5" }))).toBe("Playing on PlayStation");
  expect(activityHeading(activity({ type: 1, name: "Twitch" }))).toBe("Streaming Twitch");
  expect(activityHeading(activity({ session_id: "h:steam,1" }))).toBe("Playing on Steam");
  expect(activityHeading(activity({ session_id: "h:constructor,1" }))).toBe("Playing");
});

test("other activities name what they are once they have details", () => {
  expect(activityHeading(activity({ type: 2, name: "Radio" }))).toBe("Listening to");
  expect(activityHeading(activity({ type: 2, name: "Radio", details: "News" }))).toBe("Listening to Radio");
  expect(activityHeading(activity({ type: 5, name: "Chess", details: "Final" }))).toBe("Competing in Chess");
});

const entry = (fields: object) => ({ id: "1", author_id: "2", author_type: 1, participants: ["2"], traits: [], ...fields }) as unknown as MemberActivityEntry;

test("recent activity leaves out expired entries and music that is still playing", () => {
  const game = entry({ content_type: 1, extra: { application_id: "3", game_name: "Celeste" } });
  const expired = entry({ content_type: 1, expires_at: "2026-01-01T00:00:00Z", extra: { application_id: "3", game_name: "Celeste" } });
  const song = entry({ content_type: 5, extra: { entries: [{ media: { provider: 1, title: "Song" } }] } });
  const artist = entry({ content_type: 6, extra: { artist: { name: "A" }, media: { provider: 1 } } });
  const now = Date.parse("2026-02-01T00:00:00Z");
  expect(recentEntries([game, expired, song, artist], [], now)).toEqual([game, song]);
  expect(recentEntries([game, song], [activity({ type: 2, party: { id: "spotify:1" } })], now)).toEqual([game]);
});
