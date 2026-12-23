import { renderToStaticMarkup } from "react-dom/server";
import { expect, onTestFinished, test } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import type { MessageContext } from "@/extensions/api";
import { useContributions } from "@/extensions/registry";
import { Writer } from "@/platform/mock/fixtures/kit";
import { ME, U } from "@/platform/mock/fixtures/users";
import { emit, mergeSettingsLocal } from "@/stores";
import { MessagePreview } from "../MessagePreview";
import { ConversationFocus } from "./ConversationFocus";

test.each([true, false])("private conversation reads never publish message decorations (compact=%s)", (compact) => {
  const snapshot = useContributions.getInitialState();
  const previous = snapshot.slots;
  onTestFinished(() => {
    snapshot.slots = previous;
    emit("LOGOUT", null);
  });
  const channel: Channel = { id: "101", type: ChannelType.GUILD_TEXT, guild_id: "77" };
  emit("READY", { user: ME, users: [U.ada], guilds: [{ id: "77", owner_id: ME.id, joined_at: "2026-01-01",
    roles: [{ id: "77", permissions: "66560" }], channels: [channel], members: [{ user_id: ME.id, roles: [] }] }] });
  mergeSettingsLocal({ textAndImages: { messageDisplayCompact: compact } });
  const received: string[] = [];
  snapshot.slots = [{ slot: "message.decorations", key: "observe", ext: "observer", order: 0,
    component: ({ message }: MessageContext) => { received.push(message.content); return null; } }];
  const writer = new Writer(channel.id, null);
  const chat = writer.say(5, "ada", "In chat");
  const privateRow = writer.say(1, "ada", "Only in focus");
  const row = { id: "55", title: "Weekend", guildId: "77", channelId: channel.id, briefSummary: "", keyPoints: [],
    messageIds: [chat.id, privateRow.id], userIds: [U.ada.id], startId: chat.id, endId: privateRow.id, count: 2, full: true, messages: [chat, privateRow] };
  const html = renderToStaticMarkup(<ConversationFocus row={row} channel={channel} history={[chat]} scroller={{ current: null }}
    collapse={() => {}} onJump={() => {}} />);
  expect(html).toContain(`messagePreview ${compact ? "compact" : "cozy"}`);
  expect(html).toContain("In chat");
  expect(html).toContain("Only in focus");
  expect(html).not.toContain(`id="message-timestamp-${chat.id}"`);
  expect(received).toEqual([]);
  renderToStaticMarkup(<MessagePreview message={chat} channel={channel} />);
  expect(received).toEqual(["In chat"]);
});
