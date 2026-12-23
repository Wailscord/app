import { beforeEach, expect, it, vi } from "vitest";
import type { Activity, User } from "@/discord/types";
import { activeParties } from "./activeParties";
import type { FriendRow } from "./filter";

const state = vi.hoisted(() => ({ rooms: {} as Record<string, string>, blocked: [] as string[] }));
vi.mock("@/stores/channel", () => ({ getChannel: (id?: string) => id ? { id, guild_id: "g" } : undefined }));
vi.mock("@/stores/guild", () => ({ getGuild: (id?: string) => id ? { id, name: "Guild" } : undefined }));
vi.mock("@/stores/permission", () => ({ can: () => true }));
vi.mock("@/stores/relationship", () => ({ isBlockedOrIgnored: (id: string) => state.blocked.includes(id) }));
vi.mock("@/stores/user", () => ({ getUser: (id: string) => ({ id, username: id }) }));
vi.mock("@/stores/voiceState", () => ({
  getDiscoverableVoiceState: (id: string) => state.rooms[id] ? { user_id: id, channel_id: state.rooms[id] } : undefined,
  getVoiceStatesForChannel: (channel: string) => Object.keys(state.rooms).filter((id) => state.rooms[id] === channel).map((user_id) => ({ user_id })),
}));
vi.mock("@/views/members/activity", () => ({ displayActivities: (list: Activity[]) => list, isSpotify: (a: Activity) => a.name === "Spotify" }));

const friend = (id: string, activities: Partial<Activity>[] = []): FriendRow => ({
  user: { id, username: id } as User, relationship: { id, type: 1, nickname: null, user: { id, username: id } as User }, status: "online", activities: activities as Activity[],
});
beforeEach(() => { state.rooms = {}; state.blocked = []; });

it("puts friends in one voice channel on one card and counts strangers there", () => {
  state.rooms = { ada: "v", bob: "v", stranger: "v" };
  const [party, ...rest] = activeParties([friend("ada"), friend("bob")]);
  expect(rest).toEqual([]);
  expect(party.friends.map((row) => row.user.id)).toEqual(["ada", "bob"]);
  expect(party.members.map((user) => user.id)).toEqual(["ada", "bob", "stranger"]);
});

it("hides a room with someone the reader blocked", () => {
  state.rooms = { ada: "v", stranger: "v" };
  state.blocked = ["stranger"];
  expect(activeParties([friend("ada")])).toEqual([]);
});

it("groups a game party and leaves idle friends out", () => {
  const game = { name: "Game", application_id: "1", party: { id: "p" } };
  const parties = activeParties([friend("idle"), friend("ada", [game]), friend("bob", [game]), friend("cat", [{ name: "Spotify" }])]);
  expect(parties.map((party) => party.friends.map((row) => row.user.id))).toEqual([["ada", "bob"], ["cat"]]);
});
