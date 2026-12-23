import { afterEach, expect, test, vi } from "vitest";
import { emit } from "./dispatcher";
import { forumUnreadCount, missingForumUnreads } from "./forumUnreads";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (s: string) => s }));
const user = { id: "1", username: "nova", discriminator: "0" };
const post = (id: string, message_count = 60) => ({ id, name: "Co-op", type: 11, parent_id: "11", guild_id: "10", owner_id: "2",
  message_count, last_message_id: "900", member: { join_timestamp: "2026-01-01T00:00:00Z", flags: 0 }, thread_metadata: { archived: false } });

function ready() {
  emit("READY", { user, session_id: "s", guilds: [{ id: "10", owner_id: "1", joined_at: "2026-01-01T00:00:00Z", roles: [{ id: "10", permissions: "68672" }],
    members: [{ user, roles: [] }], channels: [{ id: "11", name: "lfg", type: 15, guild_id: "10", flags: 1 << 22 }],
    threads: [post("20"), post("21"), post("22", 3)] }], private_channels: [],
    read_state: [{ id: "20", last_message_id: "20", mention_count: 0 }, { id: "22", last_message_id: "22", mention_count: 0 }] });
}

afterEach(() => emit("LOGOUT", null));

test("asks once for opened unread posts and shows the reported count until the post is read", () => {
  ready();
  expect(missingForumUnreads(["20", "21", "22"])).toEqual([{ threadId: "20", ackMessageId: "20" }, { threadId: "22", ackMessageId: "22" }]);
  expect(missingForumUnreads(["20", "22"])).toEqual([]);
  expect(forumUnreadCount("20", 60)).toBe("1+");
  expect(forumUnreadCount("21", 60)).toBeNull();
  emit("FORUM_UNREADS", { channel_id: "11", threads: [{ thread_id: "20", count: 4 }, { thread_id: "22", count: 9 }] });
  expect(forumUnreadCount("20", 60)).toBe(4);
  expect(forumUnreadCount("22", 3)).toBe(3);
  emit("FORUM_UNREADS", { channel_id: "11", threads: [{ thread_id: "20", count: 25 }] });
  expect(forumUnreadCount("20", 60)).toBe("25+");
  emit("MESSAGE_ACK", { channel_id: "20", message_id: "900" });
  expect(forumUnreadCount("20", 60)).toBeNull();
});
