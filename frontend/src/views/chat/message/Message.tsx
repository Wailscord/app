import { memo, useState, type MouseEvent } from "react";
import type { Channel, StickerItem } from "@/discord/types";
import { cx, openContextMenu } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { t, useLocale } from "@/i18n";
import { Slot } from "@/extensions/Slot";
import type { AttachmentContext } from "@/extensions/api";
import { useDisplayedMessage } from "@/extensions/useDisplayedMessage";
import type { Gif } from "@/views/expression/gifs";
import { usePhone } from "@/platform/phone";
import { displayCompactAvatars, useCurrentUser, useMember, useUserSetting, type ClientMessage } from "@/stores";
import { useUIState } from "@/views/uiState";
import { MessageContextMenu } from "../MessageContextMenu";
import { MessageAccessories } from "../accessories";
import { AttachmentMessage } from "../accessories/AttachmentActions";
import { hasFlag, isSystemMessage, MessageFlags, MessageType } from "../constants";
import { useAutoModNotices } from "@/stores/autoModNotices";
import { getHourCycle } from "@/stores/userSettings";
import { EphemeralNotice } from "./EphemeralNotice";
import { MessageContent } from "./MessageContent";
import { useMessageMarkup } from "./markup";
import { canMarkMessageUnread, markMessageUnread } from "./actions";
import { messageAction } from "./dialogs";
import { trackShiftKey } from "./keyboard";
import { EditedMarker, MessageAvatar, MessageHeader, MessageTimestamp } from "./Header";
import { InteractionHeader, ReplyLine } from "./Reply";
import { useMessagePopout } from "./popouts";
import { Toolbar } from "./Toolbar";
import { highlightsMention } from "./presentation";
import type { useOfficialMessages } from "./official";
import { SystemMessage } from "./system/SystemMessage";
import { displayName } from "@/utils/names";
import { LABEL_COMMA } from "./MessageLabels";
import "./message.css";

export interface MessageProps {
  message: ClientMessage;
  channel: Channel;
  guildId?: string | null;
  groupStart: boolean;
  compact: boolean;
  highlighted?: boolean;
  isEditing?: boolean;
  pinnedGamePost?: boolean;
  official?: ReturnType<typeof useOfficialMessages>;
}

function useTimeLabels() {
  useLocale();
  useUserSetting(getHourCycle);
  useDeadline(new Date().setHours(24, 0, 0, 0));
}

export const Message = memo(function Message({ message, channel, guildId = channel.guild_id, groupStart, compact, highlighted, isEditing, official, pinnedGamePost }: MessageProps) {
  useTimeLabels();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const popout = useMessagePopout((state) => state.id === message.id ? state.kind : undefined);
  const phone = usePhone();
  const me = useCurrentUser();
  const member = useMember(guildId, me?.id);
  const replying = useUIState((state) => state.replies[channel.id]?.messageId === message.id);
  const showCompactAvatars = useUserSetting(() => compact && displayCompactAvatars());
  const refused = useAutoModNotices((s) => s[message.id] != null);
  const system = isSystemMessage(message.type);
  const displayed = useDisplayedMessage(message);
  const shown = isEditing ? message : displayed;
  const markup = useMessageMarkup(shown, channel, system || isEditing);
  const ephemeral = hasFlag(message.flags, MessageFlags.EPHEMERAL);
  const reply = message.type === 19, deleted = message.deleted === true;
  const header = compact || groupStart || reply;
  const ctx = { message, channel, guildId: guildId ?? undefined };
  const author = useMember(guildId, message.author.id);
  const labels = system ? undefined : [`message-username-${message.id}`, LABEL_COMMA, message.content && `message-content-${message.id}`, `message-accessories-${message.id}`,
    LABEL_COMMA, `message-timestamp-${message.id}`].filter(Boolean).join(" ");
  const contextMenu = (event: MouseEvent, sticker?: StickerItem, attachment?: AttachmentContext, gif?: Gif) => {
    if (deleted) return event.preventDefault();
    const link = !attachment && event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[data-content-link]")?.href : undefined;
    const emoji = event.target instanceof HTMLImageElement && event.target.dataset.type === "emoji"
      ? { id: event.target.dataset.id, name: event.target.dataset.name, animated: /animated(=|%3D)true/.test(event.target.src) } : undefined;
    openContextMenu(event, (close) => <MessageContextMenu message={message} channelId={channel.id} link={link} sticker={sticker} attachment={attachment} gif={gif} emoji={emoji} onClose={close} />);
  };
  return <div className={cx("chatMessage message wrapper", compact ? "compact" : "cozy cozyMessage", groupStart && "groupStart", system && "systemMessage",
    highlightsMention(message, me?.id, member) && "mentioned", ephemeral && "ephemeral", message.type === MessageType.NITRO_NOTIFICATION && "nitroMessage", popout && "selected", message.interaction && message.state === "SENDING" && "interactionSending", replying && "replying", reply && "hasReply", refused && "automodMessage",
    message.thread != null && "hasThread", highlighted && "backgroundFlash", isEditing && "editing", deleted && "deletedMessage", official?.style && "guildOfficialMessage")}
    style={official?.style} aria-description={official && t("GzDTxY")}
    role="article" aria-roledescription={t("BAB0yK")} aria-labelledby={labels} tabIndex={-1} data-message-id={message.id}
    onMouseEnter={(event) => { trackShiftKey(event); setHovered(true); }} onMouseLeave={() => setHovered(false)}
    onFocus={(event) => setFocused(event.target.matches(":focus-visible"))} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
    onClick={(event) => {
      if (!event.altKey || event.defaultPrevented || isEditing || deleted || !canMarkMessageUnread(message)) return;
      const target = event.target;
      if (!(target instanceof Element) || !event.currentTarget.contains(target) ||
          target.closest('a, button, input, video, audio, [role="button"], [role="link"], [role="switch"], .messageToolbar')) return;
      event.preventDefault();
      void messageAction(markMessageUnread(channel, message.id));
    }}
    onContextMenu={(event) => { if (event.target instanceof Node && event.currentTarget.contains(event.target)) contextMenu(event); }}>
    {!system && reply && <ReplyLine message={message} channel={channel} compact={compact} />}
    {!system && <InteractionHeader message={message} channel={channel} />}
    <div className="contents">
      {system ? <SystemMessage message={message} channel={channel} compact={compact} /> : <>
        {(compact ? showCompactAvatars : header) && <MessageAvatar message={message} channel={channel} guildId={guildId} animate={hovered} compact={compact} />}
        {header ? <MessageHeader message={message} channel={channel} guildId={guildId} compact={compact} active={hovered || focused} /> : <><span hidden id={`message-username-${message.id}`}>{displayName(message.author, author)}</span><MessageTimestamp message={message} alternate /></>}
        <Slot name="message.above" props={ctx} />
        <MessageContent message={shown} channel={channel} guildId={guildId} compact={compact} animate={hovered} isEditing={isEditing} markup={markup} />
      </>}
    </div>
    <AttachmentMessage value={{ message, open: (event, target) => contextMenu(event, undefined, target),
      openGif: (event, gif) => contextMenu(event, undefined, undefined, gif) }}>
      <div id={`message-accessories-${message.id}`} className="messageParts"><MessageAccessories message={shown} channel={channel} compact={compact} onStickerMenu={contextMenu} isEditing={isEditing} pinnedGamePost={pinnedGamePost}
        spoilerEmbeds={markup.spoilerEmbeds} gameIds={markup.gameIds} questIds={markup.questIds} shopLinks={markup.shopLinks} serverShopLinks={markup.serverShopLinks}
        gameServers={markup.gameServers} gifts={markup.gifts} appLinks={markup.appLinks} inviteLinks={markup.inviteLinks}
        socialLinks={markup.socialLinks} collectibleLinks={markup.collectibleLinks} /></div>
    </AttachmentMessage>
    {!system && !isEditing && message.content === "" && !compact && <EditedMarker message={message} />}
    <Slot name="message.accessories" props={ctx} />
    {ephemeral && <EphemeralNotice message={message} />}
    {!isEditing && !deleted && !phone && (hovered || focused || popout) && <Toolbar message={message} channel={channel} popout={popout} />}
  </div>;
});
