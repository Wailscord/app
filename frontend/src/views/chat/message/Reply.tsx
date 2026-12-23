import { useContext } from "react";
import type { Channel, Message } from "@/discord/types";
import { Clickable, Popout, cx, openContextMenu } from "@/components/common";
import { t, tx } from "@/i18n";
import { channelPath, navigate } from "@/router";
import { useChannel, useMember, useMessage, useRelationshipStore } from "@/stores";
import { displayAvatarURL, displayName } from "@/utils";
import { UserContextMenu, UserPopout } from "@/views/profile";
import { useUIState } from "@/views/uiState";
import { useAppLauncher } from "@/views/composer/appLauncher";
import { MessageType } from "../constants";
import { messageRestriction } from "../restrictions";
import { CommandData } from "./CommandData";
import { InlinePreviewIcon, useInlinePreview } from "./inlinePreview";
import { ReplyFallbackIcon, ReplySystemIcon, replySystemIcon } from "./ReplyGlyphs";
import { useSystemReplyContent } from "./system/replyCopy";
import { Username } from "./Header";
import { PrivateMessageHistory } from "./privateHistory";
import "./reply.css";
import { useCanReadHistory } from "@/stores/channelAccess";

type ReplyProps = { message: Message; channel: Channel; compact: boolean };

export function ReplyLine({ message, channel, compact }: ReplyProps) {
  const embedded = message.referenced_message;
  const sourceId = message.message_reference?.channel_id ?? embedded?.channel_id ?? channel.id;
  if (embedded != null && embedded.channel_id !== sourceId) return null;
  if (sourceId === channel.id) return <ReplyPreview message={message} channel={channel} compact={compact} />;
  return <CrossChannelReply message={message} sourceId={sourceId} compact={compact} />;
}

function CrossChannelReply({ message, sourceId, compact }: { message: Message; sourceId: string; compact: boolean }) {
  const source = useChannel(sourceId);
  const readable = useCanReadHistory(source);
  if (!source || !readable) return null;
  return <ReplyPreview message={message} channel={source} compact={compact} />;
}

function ReplyPreview({ message, channel, compact }: ReplyProps) {
  const reference = message.message_reference;
  const stored = useMessage(channel.id, reference?.message_id ?? "");
  const reply = message.referenced_message === null ? null : stored ?? message.referenced_message;
  const member = useMember(channel.guild_id, reply?.author.id);
  const reason = useRelationshipStore(() => reply && messageRestriction(reply));
  const systemContent = useSystemReplyContent(reply, channel, reason ?? null);
  const preview = useInlinePreview(reply, channel, reason ?? null, "reply", systemContent);
  const deleted = message.referenced_message === null;
  const systemIcon = reply ? replySystemIcon(reply.type) : null;
  const jump = () => {
    if (deleted || reference?.message_id == null) return;
    const target = reference.message_id;
    if (message.channel_id === channel.id) useUIState.setState((s) => ({ replyReturns: { ...s.replyReturns, [channel.id]: { from: message.id, target } } }));
    navigate(channelPath(channel.guild_id ?? null, channel.id, target));
  };
  const label = reply && reason !== "suspended"
    ? t("RhbQ2K", { author: displayName(message.author, message.member), repliedAuthor: displayName(reply.author, member) }) : undefined;
  const privateHistory = useContext(PrivateMessageHistory);
  return <div className="repliedMessage" id={privateHistory ? undefined : `message-reply-context-${message.id}`} aria-label={label}>
    {!deleted && <Clickable className="repliedMessageClickableSpine" aria-label={t("dpjpOp")} onClick={jump} />}
    {!compact && reply && !systemIcon && (!reason || reason === "ignored") ? <Popout position="right" align="top" renderPopout={({ closePopout }) => <UserPopout userId={reply.author.id} guildId={channel.guild_id} channelId={channel.id} onClose={closePopout} />}><img className="replyAvatar" src={displayAvatarURL(reply.author, member, channel.guild_id, false, 16)} alt="" role="button" tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.click(); }} onContextMenu={(event) => { event.stopPropagation(); openContextMenu(event, (close) => <UserContextMenu user={reply.author} guildId={channel.guild_id} channelId={channel.id} onClose={close} />); }} /></Popout> : !compact && systemIcon && (!reason || reason === "ignored") ? <ReplySystemIcon kind={systemIcon} /> : <div className="replyBadge"><ReplyFallbackIcon contextMenu={message.type === MessageType.CONTEXT_MENU_COMMAND} /></div>}
    {reply && !systemIcon && reason !== "suspended" && <Username user={reply.author} channel={channel} name={reply.webhook_id != null ? reply.author.username : undefined} prefix={message.mentions.some((user) => user.id === reply.author.id) ? "@" : ""} />}
    <InlinePreviewIcon icon={preview.leading} className="repliedTextContentLeadingIcon" />
    <div className={cx("repliedTextPreview", deleted && "deleted")} role={deleted ? undefined : "button"} onClick={deleted ? undefined : jump} onKeyDown={deleted ? undefined : (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); jump(); } }} tabIndex={deleted ? -1 : 0}>
      <div className={cx("repliedTextContent", preview.placeholder && "repliedTextPlaceholder")}>
        {deleted || !reply ? <span className="repliedTextPlaceholder">{t(deleted ? "mE3KJN" : "1i+hMi")}</span> : preview.body}
      </div>
    </div>
    <InlinePreviewIcon icon={preview.trailing} className="repliedTextContentTrailingIcon" />
  </div>;
}

export function InteractionHeader({ message, channel }: { message: Message; channel: Channel }) {
  const interaction = message.interaction;
  const launch = useAppLauncher(channel.id);
  if (interaction == null) return null;
  const typed = message.type === MessageType.CHAT_INPUT_COMMAND;
  const activity = message.activity_instance != null;
  return <div className="executedCommand">{tx(activity ? launch ? "kfV8WM" : "6FeSyT" : "rg7U+C", {
    $b: (children, key) => <strong key={key}>{children}</strong>,
    activityHook: (_children, key) => <button key={key} type="button" className="commandName" onClick={() => launch?.()}>{t("YTgRvn")}</button>,
    userHook: (_children, key) => <span key={key} className="executedCommandUser">
      <img className="executedCommandAvatar" src={displayAvatarURL(interaction.user, undefined, channel.guild_id, false, 16)} alt="" />
      <Username user={interaction.user} channel={channel} />
    </span>,
    commandHook: (_children, key) => typed ? <Popout key={key} position="top" animation="fade" renderPopout={() => <CommandData channel={channel} messageId={message.id} />}>
      <button type="button" className="commandName">/{interaction.name_localized ?? interaction.name}</button>
    </Popout> : <span key={key} className="commandName">/{interaction.name_localized ?? interaction.name}</span>,
  })}</div>;
}
