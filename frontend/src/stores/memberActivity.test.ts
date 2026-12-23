import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { MemberActivityEntry } from "@/discord/memberActivity";
import { ChannelType, RelationshipType } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import { activityVoice, activityWarning } from "@/views/members/activity/ActivityRoom";
import { getChannel } from "./channel";
import { emit } from "./dispatcher";
import { resumeGatewaySession } from "./lurking";
import { activitySource, matchingActivity, memberActivityRows } from "./memberActivity";

vi.mock("@/platform/native", () => ({
  DiscordService: { request: vi.fn() }, NativeEvents: { onConnection: () => vi.fn() }, proxied: (url: string) => url,
}));

const users = ["1", "2", "3", "4", "5"].map((id) => ({ id, username: `user${id}`, avatar: null, discriminator: "0" }));
const game = { application_id: "10", game_name: "Co-op" };
const room = { guild_id: "100", channel_id: "102", session_id: "share", user_id: "2", self_stream: true };
const played: MemberActivityEntry = { content_type: 1, id: "22", author_id: "2", author_type: 1, extra: game, participants: [], traits: [] };
const live = { ...played, id: "21", traits: [{ type: 3, is_live: true }] };
const now = Date.parse("2026-03-19T13:00:00Z"), day = 86_400_000;

function ready(features: string[] = [], count = 8, ranker = 1) {
  emit("READY", { user: users[0], users: users.slice(1), session_id: "local", auth_session_id_hash: "account",
    apex_experiments: { assignments: { 1: { "1": { assignments: [[2939868717, ranker, 0]] } } } },
    private_channels: [{ id: "40", type: ChannelType.DM, recipient_ids: ["3"] }],
    guilds: [{ id: "100", name: "Server", owner_id: "4", member_count: count, features, joined_at: "2026-01-01T00:00:00Z",
      roles: [{ id: "100", permissions: String(Permissions.VIEW_CHANNEL | Permissions.CONNECT) }],
      channels: [{ id: "101", type: ChannelType.GUILD_TEXT }, { id: "102", type: ChannelType.GUILD_VOICE }, { id: "103", type: ChannelType.GUILD_FORUM }],
      members: users.slice(0, 4).map(({ id }) => ({ user_id: id, roles: [] })), voice_states: [room, { ...room, user_id: "3", session_id: "peer" }],
    }],
  });
  emit("PRESENCE_UPDATE", { user: users[1], status: "online", activities: [{ type: 0, name: "Co-op", application_id: "10" }] });
}
function feed(entries: MemberActivityEntry[], age?: number) {
  const source = getChannel("101");
  if (!source) throw Error("Missing text channel");
  const seen = new Map<string, number>();
  if (age != null) for (const { id } of entries) seen.set(id, now - age);
  return memberActivityRows(source, entries, seen, now);
}
beforeEach(() => ready());
afterEach(() => emit("LOGOUT", null));

test("preserves rank among visible authors and only requests missing members for eligible entries", () => {
  const missing = { ...played, id: "2", author_id: "5" };
  const expired = { ...missing, author_id: "8", expires_at: new Date(now).toISOString() };
  expect(feed([played, { ...played, author_id: "1" }, missing, expired, live])).toEqual({ rows: [played, live], missing: new Set(["5"]) });
  emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [{ id: "2", type: 1, deny: String(Permissions.VIEW_CHANNEL), allow: "0" }] });
  expect(feed([live, played]).rows).toEqual([]);
});

test("live cards bypass the impression cap, but not invisibility or expiry", () => {
  expect(feed([live, played], 3 * day).rows).toEqual([live, played]);
  expect(feed([live, played], 3 * day + 1).rows).toEqual([live]);
  expect(feed([live, played], 30 * day).rows).toEqual([live]);
  expect(feed([live, played], 30 * day + 1).rows).toEqual([live, played]);
  expect(feed([{ ...live, expires_at: new Date(now).toISOString() }]).rows).toEqual([]);
  emit("PRESENCE_UPDATE", { user: users[1], status: "invisible" });
  expect(feed([live, played]).rows).toEqual([played]);
});

test("summary cards require a weekly range, listening cards a matching Spotify player", () => {
  const top: MemberActivityEntry = { ...played, content_type: 3, traits: [{ type: 4, range: 1 }] };
  const song: MemberActivityEntry = { ...live, content_type: 5, extra: { entries: [{ media: { provider: 1 } }] } };
  expect(matchingActivity(live)?.application_id).toBe("10");
  expect(feed([song, top, { ...top, traits: [] }]).rows).toEqual([top]);
  emit("PRESENCE_UPDATE", { user: users[1], status: "online", activities: [{ type: 2, name: "Spotify", party: { id: "spotify:abc" } }] });
  expect(feed([song]).rows).toEqual([song]);
});

test("a restricted or muted participant warns in voice, a muted co-player also hides the card", () => {
  expect(activityVoice(live)?.session_id).toBe("share");
  expect(activityVoice({ ...live, channel_id: "103" })).toBeUndefined();
  expect(activityWarning("102")).toBe(false);
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: null, channel_overrides: [{ channel_id: "40", muted: true }] });
  expect(activityWarning("102")).toBe(true);
  expect(feed([played, { ...played, participants: ["3"] }]).rows).toEqual([played]);
  emit("USER_GUILD_SETTINGS_UPDATE", { guild_id: null, channel_overrides: [] });
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "3" });
  expect(activityWarning("102")).toBe(true);
  emit("RELATIONSHIP_ADD", { id: "2", user: users[1], type: RelationshipType.BLOCKED });
  expect(activityVoice(live)).toBeUndefined();
  expect(feed([played, live]).rows).toEqual([]);
});

test("resumed voice requires fresh observations for the author and for warnings", async () => {
  emit("RELATIONSHIP_ADD", { id: "3", user: users[2], type: RelationshipType.BLOCKED });
  expect(activityWarning("102")).toBe(true);
  emit("CONNECTION_CLOSED", null);
  emit("CONNECTION_OPEN", null);
  await resumeGatewaySession(async () => "local");
  emit("RESUMED", null);
  expect(activityWarning("102")).toBe(false);
  expect(activityVoice(live)).toBeUndefined();
  emit("VOICE_STATE_UPDATE", room);
  expect(activityVoice(live)?.channel_id).toBe("102");
  expect(activityWarning("102")).toBe(false);
  emit("CHANNEL_UPDATE", { id: "102", permission_overwrites: [{ id: "1", type: 1, deny: String(Permissions.CONNECT), allow: "0" }] });
  expect(activityVoice(live)).toBeUndefined();
});

test("applies the server and ranker gates, never cross-guild or on a forum", () => {
  expect(activitySource("100", "101")?.id).toBe("101");
  expect(activitySource("101", "101")).toBeUndefined();
  expect(activitySource("100", "103")).toBeUndefined();
  ready([], 10_000);
  expect(activitySource("100", "101")).toBeUndefined();
  ready(["ACTIVITY_FEED_ENABLED_BY_USER"], 10_000);
  expect(activitySource("100", "101")?.id).toBe("101");
  ready(["ACTIVITY_FEED_DISABLED_BY_USER"]);
  expect(activitySource("100", "101")).toBeUndefined();
  ready([], 3, 0);
  expect(activitySource("100", "101")).toBeUndefined();
});
