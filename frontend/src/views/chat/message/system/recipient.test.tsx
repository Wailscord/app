import { expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ChannelType, type Channel, type Message, type User } from "@/discord/types";
import { MessageType } from "../../constants";
import { SystemMessage } from "./SystemMessage";

vi.mock("@/platform/native", () => ({ DiscordService: {}, AppService: {}, proxied: (url: string) => url }));

const author: User = { id: "1", username: "alice", global_name: "Alice", discriminator: "0", avatar: null };
const target: User = { id: "2", username: "bob", global_name: "Bob", discriminator: "0", avatar: null };

function render(type: Channel["type"], event: number, mentions = [target]) {
  const channel: Channel = { id: "10", type, guild_id: type === ChannelType.GROUP_DM ? undefined : "100" };
  const message: Message = {
    id: "1582472311603200155", channel_id: channel.id, author, type: event, mentions,
    content: "", timestamp: "2026-12-15T20:00:00.000Z", edited_timestamp: null, tts: false,
    mention_everyone: false, mention_roles: [], attachments: [], embeds: [], pinned: false,
  };
  return renderToStaticMarkup(<SystemMessage message={message} channel={channel} compact={false} />).replaceAll(/<[^>]+>/g, "");
}

test.each([ChannelType.PRIVATE_THREAD, ChannelType.PUBLIC_THREAD, ChannelType.ANNOUNCEMENT_THREAD])("thread type %s identifies membership additions and removals as thread events", (type) => {
  expect(render(type, MessageType.RECIPIENT_ADD)).toContain("Alice added Bob to the thread.");
  expect(render(type, MessageType.RECIPIENT_REMOVE)).toContain("Alice removed Bob from the thread.");
});

test("group membership retains group wording, including both forms of self-departure", () => {
  expect(render(ChannelType.GROUP_DM, MessageType.RECIPIENT_ADD)).toContain("Alice added Bob to the group.");
  expect(render(ChannelType.GROUP_DM, MessageType.RECIPIENT_REMOVE)).toContain("Alice removed Bob from the group.");
  expect(render(ChannelType.GROUP_DM, MessageType.RECIPIENT_REMOVE, [author])).toContain("Alice left the group.");
  expect(render(ChannelType.GROUP_DM, MessageType.RECIPIENT_REMOVE, [])).toContain("Alice left the group.");
});
