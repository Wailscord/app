import { useEffect, useState, type ReactNode } from "react";
import { Button, Scroller, Spinner, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { messageStickers } from "@/utils/stickers";
import { showToast } from "@/extensions/registry";
import { t, tx, type MessageKey } from "@/i18n";
import {
  AttachmentIcon, CalendarPlusIcon, CircleErrorIcon, CircleXIcon, ClockIcon,
  FileUpIcon, NitroWheelIcon, PencilIcon, PlusLargeIcon, SendMessageIcon, WarningIcon,
} from "@/icons";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { displayCompactAvatars, getChannel, getCurrentUserId, isCompact, useCurrentUser, useUserSetting } from "@/stores";
import { isHiddenConversation } from "@/stores/channel";
import { changeScheduledMessage, fetchScheduledMessages } from "@/stores/actions/scheduledMessages";
import { canReadHistory, useAccess } from "@/stores/channelAccess";
import { scheduledLimit, useScheduledMessages, type ScheduledMessage } from "@/stores/scheduledMessages";
import { hasFlag, MessageFlags, MessageType } from "@/views/chat/constants";
import { PreviewSummary } from "@/views/chat/MessagePreview";
import { MessageAvatar, MessageHeader } from "@/views/chat/message/Header";
import { MessageContent } from "@/views/chat/message/MessageContent";
import { useMessageMarkup } from "@/views/chat/message/markup";
import { ReplyLine } from "@/views/chat/message/Reply";
import { EditField } from "@/views/chat/message/EditField";
import { openSchedule } from "@/views/composer/Schedule";
import { InboxAction, InboxChannel, type InboxJump } from "./InboxCard";

const stateErrors: Partial<Record<number, MessageKey>> = { 1: "j8uIfG", 2: "j8uIfG", 3: "w6zHX/", 4: "v5O2dK", 5: "pflV7z" };

function readableChannel(record: ScheduledMessage) {
  const channel = getChannel(record.create_args.channel_id);
  const message = record.message_preview;
  if (!channel || message.channel_id !== channel.id || message.author.id !== record.user_id ||
    (message.guild_id != null && message.guild_id !== channel.guild_id) || isHiddenConversation(channel) || !canReadHistory(channel)) return;
  return channel;
}

async function change(record: ScheduledMessage, action: "send" | "cancel" | { content: string }) {
  const { records } = useScheduledMessages.getState();
  if (records.get(record.scheduled_message_id) !== record || getCurrentUserId() !== record.user_id) return;
  if (action !== "cancel" && !readableChannel(record)) return;
  try {
    await changeScheduledMessage(record, action);
  } catch (e) {
    if (useScheduledMessages.getState().records === records) {
      const error = e instanceof Error ? e.message : t("R0RpRX");
      showToast(t(action === "cancel" ? "sUvyW3" : action === "send" ? "uy++C+" : "slM6In", { error }), { kind: "error" });
    }
    return;
  }
  if (useScheduledMessages.getState().records === records) {
    showToast(t(action === "cancel" ? "JF/LWn" : action === "send" ? "BHCm/d" : "MXsMRk"), { kind: "success" });
  }
}

function ScheduledEditor({ channel, record, pending, cancel }: { channel: Channel; record: ScheduledMessage; pending: boolean; cancel: () => void }) {
  const { create_args: args, message_preview: message } = record;
  const original = hasFlag(args.flags, MessageFlags.SUPPRESS_NOTIFICATIONS) ? `@silent ${args.content}` : args.content;
  const hasMedia = Boolean(record.attachment_uploads?.length || message.attachments.length || messageStickers(message)?.length || message.components?.length || message.poll);
  return <EditField scheduled channel={channel} original={original} pending={pending} hasMedia={hasMedia} cancel={cancel}
    save={(content) => void change(record, { content })} remove={() => void change(record, "cancel")} />;
}

function ScheduledBody({ record, channel, editor }: { record: ScheduledMessage; channel: Channel; editor?: ReactNode }) {
  const preview = record.message_preview;
  const message = preview.timestamp === record.send_at_timestamp ? preview : { ...preview, timestamp: record.send_at_timestamp };
  const reply = message.type === MessageType.REPLY && (message.message_reference?.channel_id ?? message.referenced_message?.channel_id ?? channel.id) === channel.id;
  const compact = useUserSetting(isCompact);
  const avatar = useUserSetting(() => !compact || displayCompactAvatars());
  const count = record.attachment_uploads?.length || message.attachments.length;
  const markup = useMessageMarkup(message, channel, editor != null);
  return <div className="scheduledBody">
    <div role="article" className={`chatMessage messagePreview ${compact ? "compact" : "cozy"}`}>
      {reply && <ReplyLine message={message} channel={channel} compact={compact} />}
      {avatar && <MessageAvatar message={message} channel={channel} compact={compact} animate={false} />}
      <MessageHeader message={message} channel={channel} compact={compact} />
      {editor ?? <MessageContent message={message} channel={channel} guildId={channel.guild_id} compact={compact} animate={false} markup={markup} />}
      <PreviewSummary message={message} />
      {count > 0 && <div className="previewSummary"><AttachmentIcon size="xs" />{t("ZJ1tPW", { count })}</div>}
    </div>
  </div>;
}

function ScheduledCard({ record, jump, pending }: { record: ScheduledMessage; jump: InboxJump; pending: boolean }) {
  const channel = useAccess(() => readableChannel(record));
  const [editing, setEditing] = useState<ScheduledMessage | null>(null);
  const isEditing = editing === record;
  const cancel = <InboxAction icon={CircleXIcon} label="O3sL8F" disabled={pending} onClick={() => void change(record, "cancel")} />;
  if (!channel) return <section className="scheduledCard">
    <div className="inboxChannelHeader scheduledMissing"><CircleErrorIcon size="xs" /><Text variant="body-md/semibold">{t("FpeuT5")}</Text>{cancel}</div>
  </section>;
  const reschedule = () => openSchedule({
    value: record.send_at_timestamp,
    messageId: record.scheduled_message_id,
    onSubmit: (timestamp) => {
      if (!readableChannel(record)) throw new Error(t("FpeuT5"));
      return changeScheduledMessage(record, { scheduled_timestamp: timestamp });
    },
  });
  return <section className="scheduledCard" aria-busy={pending}>
    <header>
      <Text className="scheduledStatus" variant="body-sm/medium" color="text-subtle">
        {record.state === 0 ? <><ClockIcon size="xs" /><time dateTime={record.send_at_timestamp}>{t("CvHu/j", { timestamp: Date.parse(record.send_at_timestamp) })}</time></>
          : <><CircleErrorIcon className="scheduledError" size="xs" />{t(stateErrors[record.state] ?? "pflV7z")}</>}
      </Text>
      <div className="inboxChannelHeader">
        <InboxChannel channel={channel} onJump={(event) => jump(channel, undefined, event.shiftKey)} />
        <div className="inboxActions">
          <InboxAction label="JLba51" icon={SendMessageIcon} disabled={pending || isEditing} onClick={() => void change(record, "send")} />
          <InboxAction label="ZXE1s4" icon={PencilIcon} disabled={pending || isEditing} onClick={() => setEditing(record)} />
          <InboxAction label="SBcdAN" icon={ClockIcon} disabled={pending || isEditing} onClick={reschedule} />
          {cancel}
        </div>
      </div>
    </header>
    {pending && !isEditing ? <div className="inboxLoading"><Spinner /></div> : <ScheduledBody record={record} channel={channel}
      editor={isEditing ? <ScheduledEditor channel={channel} record={record} pending={pending} cancel={() => setEditing(null)} /> : undefined} />}
  </section>;
}

function ScheduledEmpty() {
  return <div className="inboxEmpty scheduledEmpty">
    <img alt={t("SZVs3K")} src={proxied("https://cdn.discordapp.com/assets/content/c5582c3bbb97001b8a0f4686a09a93c734eef416f3d0e3c83eba4b6e8bbee2c2.svg")} />
    <Text variant="heading-xl/semibold">{t("C/j9NE")}</Text>
    <Text variant="body-sm/medium" color="text-subtle">{tx("FAn5lu")}</Text>
    <div className="scheduledDemo" aria-hidden>
      <div className="scheduledDemoMenu">
        <Text variant="body-sm/medium"><FileUpIcon size="xs" />{t("d3+iYs")}</Text>
        <Text variant="body-sm/medium"><CalendarPlusIcon size="xs" />{t("3+ii4F")}</Text>
      </div>
      <Text className="scheduledDemoInput" variant="body-sm/normal" color="text-muted"><PlusLargeIcon size="xs" />{t("fxxYiB")}</Text>
    </div>
  </div>;
}

function ScheduledLimit({ atLimit }: { atLimit: boolean }) {
  const nitroTierName = t("Ipxkog");
  const upgrade = () => navigate("/store");
  return <div className="scheduledLimit">
    {atLimit ? <WarningIcon size="md" color="var(--text-feedback-warning)" /> : <NitroWheelIcon size="md" />}
    <Text variant="body-xs/medium" color="text-strong">{atLimit ? tx("2o4lgw", {
      nitroTierName, premiumMax: scheduledLimit(2), $link: (children, key) => <button key={key} type="button" onClick={upgrade}>{children}</button>,
    }) : t("WfTDdG", { nitroTierName })}</Text>
    <Button size="small" onClick={upgrade}>{t("J4jS0m")}</Button>
  </div>;
}

export function ScheduledPanel({ jump }: { jump: InboxJump }) {
  const user = useCurrentUser();
  const { records, pending, loading, error } = useScheduledMessages();
  useEffect(() => { if (user?.id) void fetchScheduledMessages(); }, [records, user?.id]);
  if (!user || loading) return <div className="inboxLoading"><Spinner /></div>;
  const rows: ScheduledMessage[] = [];
  for (const record of records.values()) if (record.user_id === user.id) rows.push(record);
  rows.sort((a, b) => Date.parse(b.send_at_timestamp) - Date.parse(a.send_at_timestamp));
  const limit = scheduledLimit(user.premium_type);
  return <>
    <Scroller className="inboxScroller" type="thin">
      {rows.map((record) => <ScheduledCard key={record.scheduled_message_id} record={record} jump={jump} pending={pending.has(record.scheduled_message_id)} />)}
      {error ? <div className="inboxEmpty">
        <Text role="alert" color="text-feedback-critical">{error}</Text>
        <Button variant="secondary" onClick={() => void fetchScheduledMessages()}>{t("w3ND8L")}</Button>
      </div> : !rows.length && <ScheduledEmpty />}
    </Scroller>
    {rows.length > 0 && limit < scheduledLimit(2) && <ScheduledLimit atLimit={rows.length >= limit} />}
  </>;
}
