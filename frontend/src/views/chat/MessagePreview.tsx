import type { MouseEvent } from "react";
import type { Channel, Message } from "@/discord/types";
import { messageStickers } from "@/utils/stickers";
import { cx } from "@/components/common";
import { useDisplayedMessage } from "@/extensions/useDisplayedMessage";
import { AttachmentIcon, PollsIcon, StickerIcon } from "@/icons";
import { Markdown } from "@/markdown";
import { t } from "@/i18n";
import { historyBarrier, useAccess } from "@/stores/channelAccess";
import { useRelationshipStore } from "@/stores/relationship";
import { messageRestriction, restrictionText } from "./restrictions";
import { openStickerMenu } from "@/views/menus/StickerContextMenu";
import { MessageAccessories } from "./accessories/MessageAccessories";
import { displayCompactAvatars, isCompact, useUserSetting } from "@/stores/userSettings";
import { hasFlag, isSystemMessage, MessageFlags, previewEmbed, showsEmbeds, snapshotMessage } from "./constants";
import { MessageComponents } from "./accessories/components";
import { AttachmentMessage } from "./accessories/AttachmentActions";
import { EditedMarker, MessageAvatar, MessageHeader, MessageTimestamp } from "./message/Header";
import { ReplyLine, InteractionHeader } from "./message/Reply";
import { useMessageMarkup } from "./message/markup";
import { isOfficialMessage, useOfficialMessages } from "./message/official";
import { ChangelogCopy } from "@/views/settings/ChangelogCopy";
import { SystemMessage } from "./message/system/SystemMessage";
import "./message/message.css";

interface BodyProps {
  message: Message;
  channel: Channel;
  rich?: boolean;
  onMediaMenu?: (event: MouseEvent, url: string) => void;
  resolve?: () => Message | undefined;
}

export function MessagePreview({ message, channel, className, groupStart = true, rich = false, cozy = false, revealSearchHit = false, onMediaMenu, resolve }: BodyProps & {
  className?: string; groupStart?: boolean; cozy?: boolean; revealSearchHit?: boolean;
}) {
  const compact = useUserSetting(isCompact) && !cozy;
  const avatar = useUserSetting(displayCompactAvatars) || !compact;
  const barrier = useAccess(() => message.channel_id === channel.id
    ? historyBarrier(channel, message.guild_id ?? channel.guild_id ?? null) : "denied");
  const restriction = useRelationshipStore(() => messageRestriction(message));
  const official = useOfficialMessages(!barrier && isOfficialMessage(message, channel) ? channel.guild_id : undefined);
  if (barrier === "spoiler") return <div className={cx("chatMessage messagePreview restrictedPreview", className)}>
    <strong>{message.author.global_name ?? message.author.username}</strong>{"\u00a0"}{t("5uaI/7")}
  </div>;
  if (barrier) return <div className={cx("chatMessage messagePreview restrictedPreview", className)}>
    {t(barrier === "channel" ? "ZmwvDc" : barrier === "guild" ? "xi46lg" : "/YzI63")}
  </div>;
  if (restriction && (!revealSearchHit || restriction === "suspended")) return <div className={cx("chatMessage messagePreview restrictedPreview", className)}>
    {restrictionText(restriction, 1)}
  </div>;
  const system = isSystemMessage(message.type);
  const header = groupStart || compact;
  return <div className={cx("chatMessage messagePreview", compact ? "compact" : "cozy", system && "systemMessage", !header && "continuation",
    official?.style && "guildOfficialMessage", className)} role="article" style={official?.style} aria-description={official && t("GzDTxY")}>
    {system ? <SystemMessage message={message} channel={channel} compact={compact} /> : <>
      {message.type === 19 && <ReplyLine message={message} channel={channel} compact={compact} />}
      <InteractionHeader message={message} channel={channel} />
      {avatar && header && <MessageAvatar message={message} channel={channel} animate={false} compact={compact} />}
      {header ? <MessageHeader message={message} channel={channel} compact={compact} /> : <MessageTimestamp message={message} alternate />}
      <PreviewBody message={message} channel={channel} rich={rich} compact={compact} onMediaMenu={onMediaMenu} resolve={resolve} />
      {!rich && message.message_snapshots?.map(({ message: snapshot }, index) => <div key={index} className="chatAccessories">
        <div className="forwardedMessage">
          <div className="forwardedHeader">{t("ToyvLk")}</div>
          <PreviewBody message={snapshotMessage(message, snapshot)} channel={channel} hideEmbeds={!showsEmbeds(message.flags)} />
        </div>
      </div>)}
    </>}
  </div>;
}

function PreviewBody({ message: source, channel, rich, compact, onMediaMenu, resolve, hideEmbeds }: BodyProps & { compact?: boolean; hideEmbeds?: boolean }) {
  const message = useDisplayedMessage(source);
  const { nodes, restricted, changelog, revealSpoilers, spoilerEmbeds, gameIds, shopLinks, serverShopLinks, appLinks, inviteLinks } = useMessageMarkup(message, channel);
  const content = message.content && <div className="messageContent markup">
    {changelog ? <ChangelogCopy body={message.content} /> :
      <Markdown key={message.edited_timestamp} nodes={nodes} channelId={channel.id} guildId={channel.guild_id} animateEmoji={false} revealSpoilers={revealSpoilers} />}
    <EditedMarker message={message} />
  </div>;
  if (!rich && restricted && message.message_snapshots?.length) return content;
  if (rich || restricted) return <>
    {content}
    <AttachmentMessage value={{ message: source, openLink: onMediaMenu, resolve }}>
      <MessageAccessories message={message} channel={channel} compact={compact} onStickerMenu={openStickerMenu} spoilerEmbeds={spoilerEmbeds}
        gameIds={gameIds} shopLinks={shopLinks} serverShopLinks={serverShopLinks} appLinks={appLinks} inviteLinks={inviteLinks} preview />
    </AttachmentMessage>
  </>;
  const card = hasFlag(message.flags, MessageFlags.IS_COMPONENTS_V2);
  return <>
    {content}
    {!card && message.attachments.map((attachment) => <div key={attachment.id} className="previewSummary"><AttachmentIcon size="xs" />{attachment.filename}</div>)}
    <PreviewSummary message={message} hideEmbeds={hideEmbeds || spoilerEmbeds} />
    {!!message.components?.length && <AttachmentMessage value={{ message }}>
      <div className="chatAccessories"><MessageComponents message={message} components={message.components} disabled /></div>
    </AttachmentMessage>}
  </>;
}

export function PreviewSummary({ message, hideEmbeds }: { message: Message; hideEmbeds?: boolean }) {
  return <>
    {messageStickers(message)?.map((sticker) => <div key={sticker.id} className="previewSummary"><StickerIcon size="xs" />{sticker.name}</div>)}
    {message.poll && <div className="previewSummary"><PollsIcon size="xs" />{message.poll.question.text}</div>}
    {!hideEmbeds && showsEmbeds(message.flags) && message.embeds.map((embed, index) => previewEmbed(embed) &&
      <div key={index} className="previewSummary">{embed.title ?? embed.description ?? embed.url}</div>)}
  </>;
}
