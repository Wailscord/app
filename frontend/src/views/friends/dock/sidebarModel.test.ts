import { describe, expect, it } from "vitest";
import { ChannelType, RelationshipType } from "@/discord/types";
import { groupFriends, resizeKey, searchFriends, searchTerm, sidebarWidth, type SidebarFriend } from "./sidebarModel";

function friend(id: string, name: string, room?: string, game?: string, offline = false): SidebarFriend {
  const user = { id, username: name, discriminator: "0", avatar: null, global_name: null };
  return {
    name, user, relationship: { id, user, nickname: null, type: RelationshipType.FRIEND },
    offline, status: offline ? "offline" : "online", activities: [],
    game: game ? { name: game, type: 0 } : undefined,
    voice: room ? {
      channel: { id: room, type: ChannelType.GUILD_VOICE },
      state: { user_id: id, channel_id: room, session_id: id, deaf: false, mute: false, self_deaf: false,
        self_mute: false, self_video: false, suppress: false, request_to_speak_timestamp: null },
    } : undefined,
  };
}

const active = { groupingMode: 0, voiceGroupingEnabled: true } as const;

describe("embedded friends list", () => {
  it("keeps singletons in sort order, promotes real groups and counts friends rather than groups", () => {
    const rows = [friend("1", "W", "100"), friend("2", "B", "3"), friend("3", "A", "100"),
      friend("4", "A", "9"), friend("5", "X", "9"), friend("6", "Alpha", "4")];
    const [section] = groupFriends(rows, active, "en-US");
    expect(section.groups.map(group => group.rows.map(row => row.user.id))).toEqual([["4", "5"], ["3", "1"]]);
    expect(section.rows.map(row => row.name)).toEqual(["Alpha", "B"]);
    expect(section.count).toBe(6);
    const [unbundled] = groupFriends(rows, { ...active, voiceGroupingEnabled: false }, "en-US");
    expect(unbundled.rows.map(row => row.user.id)).toEqual(["3", "4", "6", "2", "1", "5"]);
  });

  it("splits a voice group by game and keeps the online listener priority out of other sections", () => {
    const rows = [friend("1", "a", "91", "Race 10"), friend("2", "z", "91", "Race 2"),
      friend("3", "idle"), friend("4", "music"), friend("5", "away", undefined, "Race 2", true)];
    rows[3].listening = { name: "Spotify", type: 2 };
    const sections = groupFriends(rows, { ...active, groupingMode: 1 }, "en-US");
    expect(sections.map(s => s.key)).toEqual(["game:Race 2", "game:Race 10", "online"]);
    expect(sections.map(s => s.rows.map(row => row.user.id))).toEqual([["2", "5"], ["1"], ["4", "3"]]);
    expect(groupFriends(rows, active, "en-US").map(s => s.key)).toEqual(["active_now", "online", "offline"]);
  });

  it("normalizes letters, sorts nonletters last and disables voice and online preference in alphabetical mode", () => {
    const rows = [friend("1", "Éve 10", "22"), friend("2", "Eve 2", "22", undefined, true), friend("3", " 9th"), friend("4", "雪")];
    const groups = groupFriends(rows, { ...active, groupingMode: 2 }, "en-US");
    expect(groups.map(group => group.label)).toEqual(["E", "雪", "#"]);
    expect(groups[0].rows.map(row => row.user.id)).toEqual(["2", "1"]);
  });

  it("finds all visible aliases across accents, without revealing private aliases through search", () => {
    const row = friend("1", "Änne");
    row.user.username = "racer";
    row.user.global_name = "Señora";
    row.relationship.nickname = row.name;
    for (const query of ["ANNE", "  racER ", "nora"]) {
      expect(searchFriends([row], searchTerm(query), false)).toEqual([row]);
      expect(searchFriends([row], searchTerm(query), true)).toEqual([]);
    }
    expect(searchFriends([row], searchTerm("  "), false)).toEqual([]);
    row.user.global_name = "discord.gg/hidden-code";
    expect(searchFriends([row], "hidden-code", false, value => value.replace("discord.gg/hidden-code", "[Invite link]"))).toEqual([]);
  });

  it("steps across the collapse threshold, but never into the strip for the app-bar treatment", () => {
    expect(sidebarWidth(199, false)).toBe(64);
    expect(sidebarWidth(200, false)).toBe(200);
    expect(resizeKey(64, "ArrowLeft", false)).toBe(200);
    expect(resizeKey(200, "ArrowRight", false)).toBe(64);
    expect(resizeKey(280, "ArrowRight", true)).toBe(280);
    expect(resizeKey(320, "Home", true)).toBe(280);
    expect(resizeKey(280, "Home", false)).toBe(64);
    expect(resizeKey(64, "End", false)).toBe(320);
    expect(sidebarWidth(500, true)).toBe(320);
  });
});
