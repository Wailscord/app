import { beforeEach, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Channel, Message, User } from "@/discord/types";
import { GuildSpaceSystemMessage } from "./GuildSpaceSystemMessage";

const { users } = vi.hoisted(() => ({ users: new Map<string, User>() }));
vi.mock("@/stores", () => ({ useUser: (id: string) => users.get(id), useMember: () => undefined, useRelationship: () => undefined }));
vi.mock("@/stores/user", () => ({ getUser: (id: string) => users.get(id), useUserStore: () => 0 }));
vi.mock("@/stores/actions/members", () => ({ requestMembers: vi.fn() }));
vi.mock("@/router", () => ({ channelPath: (guildId: string, channelId: string) => `/channels/${guildId}/${channelId}`, navigate: vi.fn() }));
vi.mock("../Header", () => ({
  Username: ({ user }: { user: User }) => <strong data-profile-user={user.id}>{user.username}</strong>,
  MessageTimestamp: () => <time>12:00</time>,
}));

beforeEach(() => {
  users.clear();
  for (const [id, username] of [["a", "Ada"], ["b", "Bea"], ["c", "Cleo"]]) users.set(id, { id, username, discriminator: "0", global_name: null, avatar: null });
});
function render(data: Message["guild_space_data"], compact = false, guildId: string | null = "guild") {
  const message = { id: "message", author: users.get("a"), timestamp: "2026-12-17T12:00:00Z", guild_space_data: data } as Message;
  return renderToStaticMarkup(<GuildSpaceSystemMessage message={message} channel={{ id: "channel", guild_id: guildId ?? undefined, type: 0 } as Channel} compact={compact} />);
}

test("whiteboard samples omit unknown users, limit names to two and count the remaining connected users", () => {
  const html = render({ whiteboard_busy: { sampled_user_ids: ["missing", "a", "b", "c"], connected_user_count: 4 } }, true);
  expect(html).toContain('data-profile-user="a">Ada</strong>, <strong data-profile-user="b">Bea</strong>, and 2 others are using the whiteboard.');
  expect(html).not.toContain('data-profile-user="c"');
  expect(html).toContain('href="/channels/guild/guild-space"');
  expect(html).toContain("compactSystemMessage");
});

test.each([[[], 3], [["missing"], 3], [["a"], 1], [["a", "b"], 2]] as [string[], number][])("whiteboard uses generic copy when names or additional users are unavailable (%j, %s)", (sampled_user_ids, connected_user_count) => {
  expect(render({ whiteboard_busy: { sampled_user_ids, connected_user_count } })).toContain("The whiteboard is active.");
});

test("one known whiteboard user has the native singular additional-person clause", () => {
  expect(render({ whiteboard_busy: { sampled_user_ids: ["missing", "a"], connected_user_count: 2 } })).toContain('data-profile-user="a">Ada</strong> and 1 other person are using the whiteboard.');
});

test("full rows prefer whiteboard then leaderboard, independently of reply-preview precedence", () => {
  const board = { event: 1, stat: 1, user_id: "a", value: 3600000 };
  const music = { event: 1, track_title: "Different song" };
  const whiteboard = render({ whiteboard_busy: { sampled_user_ids: [], connected_user_count: 0 }, leaderboard: board, music });
  expect(whiteboard).toContain("The whiteboard is active.");
  expect(whiteboard).not.toContain("Different song");
  const winner = render({ leaderboard: board, music });
  expect(winner).toContain("won this week’s competition with 1h 0m of game time.");
  expect(winner).toContain("guildSpaceWinner");
  expect(winner).toContain("See the leaderboard");
  expect(winner).not.toContain("Different song");
  expect(render({ leaderboard: { ...board, event: 2 } })).not.toContain("guildSpaceWinner");
});

test("leader changes retain distinct known and missing identities, while invalid data does not become a music row", () => {
  const html = render({ leaderboard: { event: 3, stat: 1, user_id: "a", secondary_user_id: "missing", value: 3600000 } });
  expect(html).toContain('data-profile-user="a">Ada</strong>');
  expect(html).toContain("took 1st Place from ");
  expect(html).not.toContain('data-profile-user="missing"');
  expect(render({ leaderboard: { event: 0 }, music: { event: 1, track_title: "Song" } })).toBe("");
});

test("music and leaderboard need a guild, but a whiteboard notification can remain actionless", () => {
  expect(render({ music: { event: 1, track_title: "Song" } }, false, null)).toBe("");
  expect(render({ leaderboard: { event: 1, stat: 1, user_id: "a", value: 1 } }, false, null)).toBe("");
  const whiteboard = render({ whiteboard_busy: { sampled_user_ids: [], connected_user_count: 0 } }, false, null);
  expect(whiteboard).toContain("The whiteboard is active.");
  expect(whiteboard).not.toContain("<a");
});
