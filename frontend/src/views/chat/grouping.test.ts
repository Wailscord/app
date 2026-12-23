import { describe, expect, it } from "vitest";
import type { ClientMessage } from "@/stores";
import { emit } from "@/stores/dispatcher";
import { MessageFlags, MessageType } from "./constants";
import { buildChannelStream, countUnread, indexOfMessage, startsNewGroup } from "./grouping";

const base = Date.UTC(2026, 11, 15, 12, 0, 0);
let seq = 0;
function msg(author: string, minutes: number, extra: Partial<ClientMessage> = {}): ClientMessage {
  const id = String((BigInt(base + minutes * 60_000 - 1420070400000) << 22n) + BigInt(seq++));
  return {
    id,
    channel_id: "c",
    author: { id: author, username: author, discriminator: "0", global_name: null, avatar: null },
    content: "x",
    timestamp: new Date(base + minutes * 60_000).toISOString(),
    edited_timestamp: null,
    tts: false,
    mention_everyone: false,
    mentions: [],
    mention_roles: [],
    attachments: [],
    embeds: [],
    pinned: false,
    type: 0,
    ...extra,
  };
}

describe("startsNewGroup", () => {
  it("groups the same author within 7 minutes of the group start", () => {
    expect(startsNewGroup(undefined, msg("a", 0), msg("a", 6))).toBe(false);
    expect(startsNewGroup(undefined, msg("a", 0), msg("a", 7))).toBe(true);
  });
  it("breaks on another author, a reply and a thread", () => {
    expect(startsNewGroup(undefined, msg("a", 0), msg("b", 1))).toBe(true);
    expect(startsNewGroup(undefined, msg("a", 0), msg("a", 1, { type: 19 }))).toBe(true);
    expect(startsNewGroup(undefined, msg("a", 0), msg("a", 1, { flags: 32 }))).toBe(true);
  });
  it("shows the command author when the same app sends a premium requirement after an ordinary reply", () => {
    const premium = msg("bot", 1, { type: MessageType.INTERACTION_PREMIUM_UPSELL, application_id: "8" });
    expect(startsNewGroup(undefined, msg("bot", 0), premium)).toBe(true);
  });
  it("keeps consecutive system messages together", () => {
    expect(startsNewGroup(undefined, msg("a", 0, { type: 7 }), msg("b", 1, { type: 7 }))).toBe(false);
    expect(startsNewGroup(undefined, msg("a", 0, { type: 7 }), msg("a", 1))).toBe(true);
  });
});

describe("hidden messages", () => {
  it("counts adjacent messages by restriction, keeping the unread target inside its author run", ({ onTestFinished }) => {
    onTestFinished(() => emit("LOGOUT", null));
    emit("RELATIONSHIP_ADD", { id: "b", type: 2 });
    emit("RELATIONSHIP_ADD", { id: "c", type: 2 });
    emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "i" });
    const first = msg("b", 1);
    const second = msg("b", 2);
    const third = msg("c", 3);
    const ignored = msg("i", 4);
    const nextDay = msg("i", 1444);
    const messages = [first, second, third, ignored, nextDay];
    const rows = buildChannelStream(messages, undefined, second.id);
    expect(rows).toMatchObject([
      { kind: "divider", unreadId: null },
      { kind: "restricted", reason: "blocked", unread: { unreadId: second.id },
        messages: [{ groupId: first.id }, { groupId: first.id }, { groupId: third.id }] },
      { kind: "restricted", reason: "ignored", messages: [{ key: ignored.id }] },
      { kind: "divider" },
      { kind: "restricted", reason: "ignored", messages: [{ key: nextDay.id }] },
    ]);
    expect(indexOfMessage(rows, second.id)).toBe(1);
    expect(indexOfMessage(rows, nextDay.id)).toBe(4);
    expect(indexOfMessage(rows, "missing")).toBe(-1);
    emit("RELATIONSHIP_REMOVE", { id: "b" });
    emit("RELATIONSHIP_UNIGNORE_USER_SUCCESS", { userId: "i" });
    expect(buildChannelStream(messages, undefined, first.id)).toMatchObject([
      { kind: "divider", unreadId: first.id }, { kind: "message" }, { groupId: first.id },
      { reason: "blocked", messages: [{ key: third.id }] }, { kind: "message" }, { kind: "divider" }, { kind: "message" },
    ]);
  });

  it("hides app and leaderboard activity without hiding moderation alerts or adjoining bot messages", ({ onTestFinished }) => {
    onTestFinished(() => emit("LOGOUT", null));
    emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "i" });
    emit("RELATIONSHIP_ADD", { id: "b", type: 2 });
    const command = msg("bot", 0, { interaction_metadata: { user: { id: "i" } } });
    const ordinary = msg("bot", 1);
    const leaders = msg("i", 2, { guild_space_data: { leaderboard: { user_id: "i", secondary_user_id: "b" } } });
    const alert = msg("b", 3, { type: MessageType.AUTO_MODERATION_ACTION });
    const removed = msg("b", 4, { flags: MessageFlags.HIDDEN_SUSPENDED_USER });
    const forward = msg("f", 5, { message_snapshots: [{ message: { flags: MessageFlags.HIDDEN_SUSPENDED_USER } }] });
    const rows = buildChannelStream([command, ordinary, leaders, alert, removed, forward], undefined, command.id);
    expect(rows).toMatchObject([
      { kind: "divider", unreadId: command.id },
      { reason: "ignored", unread: null }, { kind: "message", groupId: ordinary.id },
      { reason: "blocked" }, { kind: "message", key: alert.id },
      { reason: "suspended", messages: [{ key: removed.id }, { key: forward.id }] },
    ]);
  });
});

describe("buildChannelStream", () => {
  it("compares against the group start, not the previous message", () => {
    const ms = [msg("a", 0), msg("a", 5), msg("a", 9)];
    const groups = buildChannelStream(ms, undefined, null).flatMap((i) => (i.kind === "message" ? [i.groupId] : []));
    expect(groups).toEqual([ms[0].id, ms[0].id, ms[2].id]);
  });
  it("skips private and pending rows when the oldest unread was deleted", () => {
    const deleted = msg("a", 0);
    const shared = msg("b", 3);
    const rows = [msg("a", 1, { flags: 64 }), msg("a", 2, { state: "SENDING" }), shared, msg("a", 4, { flags: 192 })];
    const items = buildChannelStream(rows, undefined, deleted.id);
    expect(items.flatMap((it) => it.kind === "divider" && it.unreadId ? [it.unreadId] : [])).toEqual([shared.id]);
    expect(countUnread(rows, deleted.id)).toBe(1);
  });

  it("keeps the divider when a deleted unread and its successor share a timestamp", () => {
    const before = msg("a", 0);
    const deleted = msg("a", 0);
    const next = msg("a", 0);
    const rows = buildChannelStream([before, next], undefined, deleted.id);
    expect(rows[2]).toMatchObject({ kind: "divider", unreadId: next.id });
  });

  it("a pinned game starter creates neither a duplicate day nor a reply group with the same author", () => {
    const first = msg("a", -1440), reply = msg("a", 0);
    const rows = buildChannelStream([first, reply], undefined, reply.id, first.id);
    expect(rows).toMatchObject([{ kind: "divider", unreadId: reply.id }, { kind: "message", key: reply.id, groupId: reply.id }]);
    expect(buildChannelStream([first], undefined, null, first.id)).toEqual([]);
  });

  it("puts a day divider first and a NEW divider that does not break the group", () => {
    const ms = [msg("a", 0), msg("a", 1)];
    const items = buildChannelStream(ms, undefined, ms[1].id);
    expect(items.map((i) => i.kind)).toEqual(["divider", "message", "divider", "message"]);
    const last = items[3];
    expect(last.kind === "message" && last.groupId).toBe(ms[0].id);
  });
});
