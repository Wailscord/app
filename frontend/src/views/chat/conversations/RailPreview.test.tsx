import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import type { Message } from "@/discord/types";
import type { ChannelConversation } from "@/stores/conversations";
import { MessageFlags } from "../constants";
import { RailPreview } from "./RailPreview";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (url: string) => url }));

const message: Message = {
  id: "101", channel_id: "8", guild_id: "7", type: 0, author: { id: "9", username: "speaker", global_name: null, avatar: null, discriminator: "0" },
  content: "**Welcome** [details](https://example.org/tracker) ||hidden text|| <:wave:123456789012345678>",
  timestamp: "2026-12-15T20:00:00.000Z", edited_timestamp: null, tts: false, mention_everyone: false,
  mentions: [], mention_roles: [], attachments: [], embeds: [{ type: "rich", title: "private embed" }], pinned: false,
};

function render(patch: Partial<ChannelConversation>) {
  const row: ChannelConversation = {
    id: "6", channelId: "8", guildId: "7", title: "Planning", briefSummary: "", keyPoints: [], startId: "101", endId: "105",
    userIds: ["9"], count: 5, messageIds: ["101", "102", "103", "104", "105"], ...patch,
  };
  return renderToStaticMarkup(<RailPreview row={row} id="peek" />);
}

test("previews render four messages with formatting, not interactive links, emoji requests, embeds or spoiler text", () => {
  const html = render({ messages: [message, ...[102, 103, 104, 105].map((id) => ({ ...message, id: String(id), content: `body${id}` }))] });
  expect(html).toContain("speaker");
  expect(html).toContain("<strong>Welcome</strong>");
  expect(html).toContain("details");
  expect(html).toContain(":wave:");
  expect(html).toContain("body104");
  expect(html).not.toMatch(/body105|example\.org|private embed|hidden text|<a\b|<button\b|\/emojis\/|tabindex=/i);
});

test("suspended and foreign messages cannot expose names, avatars or content", () => {
  const html = render({ messages: [{ ...message, flags: MessageFlags.HIDDEN_SUSPENDED_USER },
    { ...message, id: "102", channel_id: "22" }, { ...message, id: "103", guild_id: "33" }] });
  expect(html).not.toMatch(/speaker|Welcome|<img\b|details/);
});

test("loading, empty and failed previews do not show stale message bodies", () => {
  expect(render({ loading: true, messages: [message] })).toContain('role="status"');
  expect(render({ messages: [] })).toContain("No messages yet!");
  const failed = render({ failed: true, messages: [message] });
  expect(failed).toContain("Failed to load");
  expect(failed).not.toContain("Welcome");
});
