import { expect, test } from "vitest";
import type { Message } from "@/discord/types";
import type { ChannelConversation } from "@/stores/conversations";
import { MessageFlags } from "../constants";
import { focusMessages, highlightColors } from "./presentation";

function message(id: string, extra?: Partial<Message>): Message {
  return {
    id, channel_id: "77", guild_id: "88", type: 0, content: id,
    author: { id: "4", username: "reader", discriminator: "0", avatar: null, global_name: null },
    timestamp: "2026-11-19T13:56:00Z", edited_timestamp: null, tts: false, pinned: false, mention_everyone: false,
    mentions: [], mention_roles: [], attachments: [], embeds: [], ...extra,
  };
}

function topic(id: string, messageIds: string[], messages?: Message[]): ChannelConversation {
  const endId = messageIds.at(-1);
  if (!endId) throw new Error("Missing topic messages");
  return { id, channelId: "77", guildId: "88", title: "Weekend", briefSummary: "", keyPoints: [],
    messageIds, userIds: ["4"], count: messageIds.length, startId: messageIds[0], endId, messages, full: true };
}

test("focus fills missing rows from hydration, keeps live edits and never inserts references or off-topic chat", () => {
  const row = topic("55", ["9", "12", "27"], [message("27"), message("9"), message("12"), message("11")]);
  const history = [message("10"), message("12", { content: "edited" })];
  expect(focusMessages(row, history).map((m) => m.content)).toEqual(["9", "edited", "27"]);
  expect(focusMessages({ ...row, full: false }, history)).toEqual([history[1]]);
});

test("a live edit retains its hydrated reply context but an explicit deletion wins", () => {
  const reply = message("9");
  const live = message("12", { content: "updated", type: 19, message_reference: { channel_id: "77", message_id: "9" } });
  const row = topic("55", ["12"], [{ ...live, content: "old", referenced_message: reply }]);
  expect(focusMessages(row, [live])).toEqual([{ ...live, referenced_message: reply }]);
  expect(focusMessages(row, [{ ...live, referenced_message: null }])[0].referenced_message).toBeNull();
});

test("a restricted live message supersedes cached text, even when the preview predates moderation", () => {
  const row = topic("55", ["9", "12", "13", "14"], [message("9"), message("12", { channel_id: "12" }),
    message("13", { guild_id: "13" }), message("14", { flags: MessageFlags.EPHEMERAL })]);
  expect(focusMessages(row, [message("9", { flags: MessageFlags.HIDDEN_SUSPENDED_USER })])).toEqual([]);
});

test("overlapping topics retain the first color and do not highlight interleaved messages", () => {
  const colors = highlightColors([topic("1", ["9", "12"]), topic("2", ["12", "14"])]);
  expect(colors.get("9")).toBe(colors.get("12"));
  expect(colors.get("14")).not.toBe(colors.get("12"));
  expect(colors.has("11")).toBe(false);
});
