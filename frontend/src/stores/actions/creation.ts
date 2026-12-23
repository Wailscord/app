import { ChannelType, type Channel, type Message } from "@/discord/types";
import { t } from "@/i18n";
import { createNonce } from "@/utils/snowflake";
import type { PickedEmoji } from "@/views/expression";
import { getChannel } from "../channel";
import { emit } from "../dispatcher";
import { guildVerification } from "../guildVerification";
import { api, outgoingMessageFlags } from "./messages";
import { createScheduledMessage } from "./scheduledMessages";
import { threadError } from "./threadErrors";

export type ThreadBrowserLocation = "Thread Browser Toolbar" | "Thread Browser Empty State";
type ThreadSource = { messageId: string } | { isPrivate: boolean; location?: "Slash Command" | ThreadBrowserLocation };

export async function createThread(channel: Channel, name: string, source: ThreadSource): Promise<Channel> {
  if (guildVerification(channel.guild_id)) throw new Error(t("U/uodt"));
  const fromMessage = "messageId" in source;
  const path = fromMessage ? `/channels/${channel.id}/messages/${source.messageId}/threads` : `/channels/${channel.id}/threads`;
  const request = api<Channel>("POST", path, {
    name: name.trim(),
    auto_archive_duration: channel.default_auto_archive_duration ?? (fromMessage ? 1440 : 4320),
    location: fromMessage ? "Message" : source.location ?? "Plus Button",
    type: fromMessage ? undefined
      : channel.type === ChannelType.GUILD_ANNOUNCEMENT ? ChannelType.ANNOUNCEMENT_THREAD
      : source.isPrivate ? ChannelType.PRIVATE_THREAD : ChannelType.PUBLIC_THREAD,
  });
  const thread = await request.catch((error: unknown) => { throw threadError(error, "create", false); });
  emit("THREAD_CREATE", thread);
  return thread;
}

interface PollDraft {
  question: string;
  answers: { text: string; emoji?: PickedEmoji }[];
  duration: number;
  allowMultiSelect: boolean;
}

export async function createPoll(channelId: string, draft: PollDraft, scheduledTimestamp?: string): Promise<void> {
  if (guildVerification(getChannel(channelId)?.guild_id)) throw new Error(t("U/uodt"));
  const answers = draft.answers.filter((answer) => answer.text.trim() !== "").map(({ text, emoji }) => ({
    poll_media: {
      text: text.trim(),
      emoji: emoji == null ? undefined : emoji.id == null ? { name: emoji.name } : { id: emoji.id, name: "" },
    },
  }));
  const poll = {
    question: { text: draft.question.trim() }, answers, allow_multiselect: draft.allowMultiSelect,
    duration: draft.duration, layout_type: 1,
  };
  if (scheduledTimestamp != null) return createScheduledMessage(channelId, scheduledTimestamp, { content: "", poll });
  const message = await api<Message>("POST", `/channels/${channelId}/messages`, {
    mobile_network_type: "unknown",
    content: "",
    nonce: createNonce(),
    tts: false,
    flags: outgoingMessageFlags(channelId),
    poll,
  }, undefined, { context: { location: "poll_creation" } });
  emit("MESSAGE_CREATE", message);
}
