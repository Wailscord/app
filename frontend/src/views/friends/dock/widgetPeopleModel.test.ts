import { describe, expect, it } from "vitest";
import { ChannelType, RelationshipType, type Activity, type Channel, type Relationship, type User } from "@/discord/types";
import { ActivityType } from "@/views/members/activity";
import { redactInvites } from "@/views/settings/streamerMode";
import type { FriendRow } from "../filter";
import { peopleSections, searchPeople, type PeopleSection } from "./widgetPeopleModel";

function row(id: string, activities: Activity[] = [], status = "online", type: Relationship["type"] = RelationshipType.FRIEND): FriendRow {
  const user: User = { id, username: id, global_name: null, discriminator: "0", avatar: null };
  return { user, activities, status, relationship: { id, type, user, nickname: null } };
}

const options = {
  account: "me", app: "123", favorites: [], groups: [], member: () => undefined, voice: () => undefined,
  ignored: () => false, hideNames: false, redact: redactInvites,
};
const playing = { type: ActivityType.PLAYING, name: "Garden", application_id: "123" };
const watching = { type: ActivityType.WATCHING, name: "Finals" };
const music = { type: ActivityType.LISTENING, name: "Playlist" };
const room: Channel = { id: "9", type: ChannelType.GUILD_VOICE, name: "Lobby", guild_id: "8" };
function summary(sections: readonly PeopleSection[]) {
  return sections.map(section => [section.key, ...section.rows.map(person => person.user.id)]);
}

describe("friends popout sections", () => {
  it("selects a matching activity before other games and accessible voice, without advertising invisible presences", () => {
    const other = { ...playing, application_id: "456", name: "Rally" };
    const input = [row("same", [other, playing]), row("game", [other]), row("voice", [music]), row("hidden", [playing], "invisible")];
    const sections = peopleSections(input, { ...options, voice: () => room });
    expect(summary(sections)).toEqual([["SAME_ACTIVITY", "same"], ["IN_GAME", "game"], ["ACTIVITIES", "voice"], ["OFFLINE", "hidden"]]);
    expect(sections[0].rows[0].activities).toEqual([playing]);
    expect(sections[3].rows[0].activities).toEqual([]);
    expect(sections[3].rows[0].voice).toBeUndefined();
  });

  it("breaks status ties by consented order and never suggests ignored, blocked or pending users", () => {
    const order = { rank: { z: 0 }, suggestions: { idle: 0, game: 1, pending: 2, blocked: 3, muted: 4 } };
    const input = [row("a"), row("z"), row("idle", [], "offline", 0), row("game", [playing], "online", 5),
      row("pending", [], "online", 3), row("blocked", [], "online", 2), row("muted", [], "online", 0)];
    expect(summary(peopleSections(input, { ...options, ...order, ignored: id => id === "muted" }))).toEqual([
      ["FRIEND_REQUESTS", "pending"], ["SUGGESTIONS", "game", "idle"], ["ONLINE", "z", "a"],
    ]);
    expect(summary(peopleSections(input, options))).toEqual([["FRIEND_REQUESTS", "pending"], ["ONLINE", "a", "z"]]);
    expect(peopleSections(input, { ...options, ...order, hideNames: true }).some(section => section.key === "SUGGESTIONS")).toBe(false);
  });

  it("keeps pinned order and group membership, but searches the full presence only in favorites", () => {
    const group = { id: "p", name: "League", userIds: ["a", "b", "gone"] };
    const sections = peopleSections([row("a", [music, playing]), row("b")], { ...options, favorites: ["b", "gone", "a"], groups: [group] });
    expect(summary(sections)).toEqual([["FAVORITES", "b", "a"], ["GROUP:p", "a", "b"]]);
    expect(summary(searchPeople(sections, "Playlist", false, redactInvites))).toEqual([["FAVORITES", "a"]]);
  });

  it("combines the request directions newest first without reviving spam, ignored users or former friends", () => {
    const incoming = row("in", [], "offline", 3), outgoing = row("out", [], "offline", 4);
    outgoing.relationship.since = "2026-02-01";
    incoming.relationship.since = "2026-01-01";
    const spam = row("spam", [], "offline", 3);
    spam.relationship.is_spam_request = true;
    const rows = [incoming, outgoing, spam, row("blocked", [], "online", 2), row("ignored"), row("me")];
    expect(summary(peopleSections(rows, { ...options, ignored: id => id === "ignored", favorites: ["ignored", "blocked", "spam"] })))
      .toEqual([["FRIEND_REQUESTS", "out", "in"]]);
  });

  it("ranks subsequences only in ordinary sections and gives displayable activity priority within a status", () => {
    const group = { id: "g", name: "Team", userIds: ["batman", "bat"] };
    const sections = peopleSections([row("batman", [watching]), row("bat"), row("aardvark", [watching], "idle")], { ...options, groups: [group] });
    expect(summary(sections)).toEqual([["GROUP:g", "batman", "bat"], ["ONLINE", "batman", "bat", "aardvark"]]);
    expect(summary(searchPeople(sections, "bt", false, redactInvites))).toEqual([["ONLINE", "batman", "bat"]]);
    expect(summary(searchPeople(sections, "bat, ard", false, redactInvites))).toEqual([["ONLINE", "bat", "batman", "aardvark"]]);
  });

  it("cannot recover a redacted name, invite or group through a search hit", () => {
    const friend = row("private", [{ ...playing, name: "discord.gg/hidden" }]);
    friend.relationship.nickname = "secret";
    const groups = [{ id: "g", name: "sensitive", userIds: [friend.user.id] }];
    const sections = peopleSections([friend], { ...options, groups, hideNames: true });
    expect(summary(sections)).toEqual([["SAME_ACTIVITY", "private"]]);
    for (const term of ["private", "secret", "hidden"]) expect(searchPeople(sections, term, true, redactInvites)).toEqual([]);
  });
});
