import { t } from "@/i18n";
import { DiscordService } from "@/platform/native";
import type { ClipSubmission, DiscordError, PostMessageInput } from "@/platform/types";
import { Permissions } from "@/utils/permissions";
import { MessageFlags } from "@/views/chat/constants";
import { getChannel, isListedConversation, isPrivateChannel, isThread } from "../channel";
import { channelBarrier } from "../channelAccess";
import { touch } from "../core";
import { canSendMessages } from "../guildVerification";
import { can } from "../permission";
import { isBlocked } from "../relationship";
import { scheduleError, scheduleRange, useScheduledMessages, type ScheduledMessage } from "../scheduledMessages";
import { getCurrentUserId } from "../user";
import { api, DiscordAPIError, messageContent, outgoingMessageFlags } from "./messages";

const path = "/users/@me/scheduled-messages";
const queue = useScheduledMessages.getState;

function checkRecord(record: ScheduledMessage, channelId?: string, id?: string) {
  if (record.user_id !== getCurrentUserId() || !/^\d+$/.test(record.scheduled_message_id) ||
    (id != null && id !== record.scheduled_message_id) || (channelId != null && record.create_args.channel_id !== channelId) ||
    !Number.isFinite(Date.parse(record.send_at_timestamp))) throw new Error(t("+gWbn7"));
}

export async function fetchScheduledMessages() {
  const { loading, records, pending, changedDuringFetch } = queue();
  if (loading || !getCurrentUserId()) return;
  changedDuringFetch.clear();
  useScheduledMessages.setState({ loading: true, error: undefined });
  try {
    const result = await api<ScheduledMessage[]>("GET", path);
    if (queue().records !== records) return;
    for (const record of result) checkRecord(record);
    const keep = (id: string) => pending.has(id) || changedDuringFetch.has(id);
    for (const id of records.keys()) if (!keep(id)) records.delete(id);
    for (const record of result) {
      const id = record.scheduled_message_id;
      if (!keep(id)) records.set(id, record);
    }
    useScheduledMessages.setState((s) => ({ loading: false, v: s.v + 1 }));
  } catch (error) {
    if (queue().records === records) useScheduledMessages.setState({ loading: false, error: error instanceof Error ? error.message : t("+gWbn7") });
  }
}

function checkDestination(channelId: string, input?: PostMessageInput) {
  const channel = getChannel(channelId);
  if (!getCurrentUserId() || !channel || channelBarrier(channel, channel.guild_id ?? null)) throw new Error(t("FpeuT5"));
  if (isPrivateChannel(channel)) {
    if (!isListedConversation(channel)) throw new Error(t("FpeuT5"));
    const recipient = channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id;
    if (channel.type === 1 && recipient && isBlocked(recipient)) throw new Error(t("9T6N5/"));
  } else {
    if (!canSendMessages(channel) || (isThread(channel) && !can(Permissions.SEND_MESSAGES_IN_THREADS, channel))) throw new Error(t("IYKTTc"));
    if (input?.poll && !can(Permissions.SEND_POLLS, channel)) throw new Error(t("IYKTTc"));
    if (input?.attachments?.length && !can(Permissions.ATTACH_FILES, channel)) throw new Error(t("SgmSo9"));
  }
}

export async function createScheduledMessage(channelId: string, timestamp: string, input: PostMessageInput) {
  checkDestination(channelId, input);
  const problem = scheduleError(timestamp, scheduleRange());
  if (problem) throw new Error(problem);
  const { content, flags } = messageContent(input.content, input.flags);
  if (!content && !input.poll && !input.attachments?.length && !input.sticker_ids?.length) throw new Error(t("JZJQL2"));
  return create(channelId, () => api<ScheduledMessage>("POST", path, {
    channel_id: channelId, content, scheduled_timestamp: timestamp, flags: outgoingMessageFlags(channelId, flags),
    message_reference: input.message_reference, allowed_mentions: input.allowed_mentions,
    sticker_ids: input.sticker_ids, poll: input.poll, attachments: input.attachments ?? [],
  }));
}

export function scheduleClips(channelId: string, input: ClipSubmission, signal: AbortSignal) {
  checkDestination(channelId);
  const timestamp = input.clip_draft.scheduled_timestamp;
  if (!timestamp || scheduleError(timestamp, scheduleRange()) || input.account_id !== getCurrentUserId()) throw new Error(t("+gWbn7"));
  return create(channelId, async () => {
    signal.throwIfAborted();
    const { status, body } = await DiscordService.sendClips<ScheduledMessage & DiscordError>(channelId, input, signal);
    signal.throwIfAborted();
    if (status !== 200 && status !== 201) throw new DiscordAPIError(status, { code: body?.code });
    if (Date.parse(body?.send_at_timestamp) !== Date.parse(timestamp)) throw new Error(t("+gWbn7"));
    return body;
  });
}

async function create(channelId: string, submit: () => Promise<ScheduledMessage>) {
  const { records, creating } = queue();
  if (creating.has(channelId)) throw new Error(t("+gWbn7"));
  creating.add(channelId);
  touch(useScheduledMessages);
  try {
    const record = await submit();
    if (records !== queue().records) throw new DOMException("The Discord session changed", "AbortError");
    checkRecord(record, channelId);
    records.set(record.scheduled_message_id, record);
    if (queue().loading) queue().changedDuringFetch.add(record.scheduled_message_id);
  } finally {
    creating.delete(channelId);
    if (records === queue().records) touch(useScheduledMessages);
  }
}

type Change = "send" | "cancel" | { content: string } | { scheduled_timestamp: string };

export async function changeScheduledMessage(record: ScheduledMessage, change: Change) {
  const id = record.scheduled_message_id;
  const channel = record.create_args.channel_id;
  const { records, pending } = queue();
  if (records.get(id) !== record || record.user_id !== getCurrentUserId() || pending.has(id)) throw new Error(t("+gWbn7"));
  if (change !== "cancel") checkDestination(channel);
  if (typeof change !== "string" && "scheduled_timestamp" in change) {
    const problem = scheduleError(change.scheduled_timestamp, scheduleRange(id));
    if (problem) throw new Error(problem);
  }
  pending.add(id);
  touch(useScheduledMessages);
  try {
    const route = `${path}/${id}`;
    if (typeof change === "string") {
      if (change === "send") await api("POST", `${route}/send`);
      else await api("DELETE", route);
      records.delete(id);
    } else {
      const body = "content" in change
        ? messageContent(change.content, (record.create_args.flags ?? 0) & ~MessageFlags.SUPPRESS_NOTIFICATIONS)
        : change;
      const updated = await api<ScheduledMessage>("PATCH", route, body);
      checkRecord(updated, channel, id);
      records.set(id, updated);
    }
    if (queue().records === records && queue().loading) queue().changedDuringFetch.add(id);
  } finally {
    pending.delete(id);
    if (queue().records === records) touch(useScheduledMessages);
  }
}
