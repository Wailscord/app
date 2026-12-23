import { memo, useMemo, type ReactNode } from "react";
import type { Message } from "@/discord/types";
import { S, t } from "@/i18n";
import { ArrowAngleRightUpIcon, ImageIcon, ImagesIcon, PollsIcon, StickerIcon, VoiceNormalIcon } from "@/icons";
import { emojiImageURL, parseMessage, type MarkdownNode } from "@/markdown";
import { GameMention } from "@/markdown/GameMention";
import {
  getChannel, getMember, getRelationship, getRole, getUser, isBlockedOrIgnored, isPrivateChannel, useRelationshipStore,
} from "@/stores";
import { canReadHistory, useAccess } from "@/stores/channelAccess";
import { getRolePreview } from "@/stores/rolePreview";
import { displayName, emojiURL, messageStickers, snowflake, TIMESTAMP_STYLES } from "@/utils";
import { hasFlag, MessageFlags, MessageType } from "@/views/chat/constants";
import { containsInvite, hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";

type Mention = Extract<MarkdownNode, { type: "mention" | "channelMention" | "roleMention" }>;

function MentionLabel({ node, guildId, message }: { node: Mention; guildId?: string; message: Message }) {
  const name = () => {
    if (node.type === "channelMention") {
      const channel = getChannel(node.channelId);
      if (!channel || isPrivateChannel(channel) || getRolePreview(channel.guild_id) || !canReadHistory(channel)) return `#${t(S.UNKNOWN_CHANNEL)}`;
      return `#${channel.name ?? t(S.UNKNOWN_CHANNEL)}`;
    }
    if (node.type === "roleMention") return `@${(guildId && getRole(guildId, node.roleId)?.name) || t(S.UNKNOWN_ROLE)}`;
    const user = getUser(node.userId) ?? message.mentions.find((mention) => mention.id === node.userId);
    if (!user || isBlockedOrIgnored(node.userId)) return `@${t(S.UNKNOWN_USER)}`;
    return `@${displayName(user, getMember(guildId, node.userId), guildId ? null : getRelationship(node.userId))}`;
  };
  useRelationshipStore(name);
  const text = useAccess(name);
  return useStreamerMode(hideInstantInvites) ? redactInvites(text) : text;
}

export function PreviewText({ text, message, guildId }: { text: string; message: Message; guildId?: string }) {
  const hide = useStreamerMode(hideInstantInvites);
  const nodes = useMemo(() => parseMessage(text, { formatInline: true }), [text]);
  function inline(nodes: MarkdownNode[]): ReactNode {
    return nodes.map((node, key) => {
      switch (node.type) {
        case "text": case "inlineCode": case "codeBlock": return hide ? redactInvites(node.content) : node.content;
        case "spoiler": return <span key={key} className="notificationRowSpoiler" role="img" aria-label={t(S.SPOILER)} />;
        case "link": return hide && containsInvite(node.target) ? `[${t("qreV25")}]` : inline(node.content);
        case "mention": case "channelMention": case "roleMention":
          return <MentionLabel key={key} node={node} message={message} guildId={guildId} />;
        case "gameMention": return <GameMention key={key} gameId={node.gameId} inert />;
        case "commandMention": return `/${hide ? redactInvites(node.commandName) : node.commandName}`;
        case "everyone": return node.text;
        case "emoji": case "customEmoji": {
          const src = node.type === "emoji" ? emojiImageURL(node.surrogate) : snowflake(node.emojiId) && emojiURL(node.emojiId, false, 48);
          const alt = node.type === "emoji" ? node.surrogate : node.name;
          return src ? <img key={key} className="emoji" alt={alt} draggable={false} src={src} /> : alt;
        }
        case "timestamp": return (TIMESTAMP_STYLES[node.format] ?? TIMESTAMP_STYLES.f)(new Date(Number(node.timestamp) * 1000));
        case "staticRouteLink": return t(node.id === "browse" ? S.STATIC_ROUTE_BROWSE : node.id === "customize" ? S.STATIC_ROUTE_CUSTOMIZE
          : node.id === "linked-roles" ? S.STATIC_ROUTE_LINKED_ROLES : S.STATIC_ROUTE_GUIDE);
        case "newline": case "br": return " ";
        case "silentPrefix": case "soundboard": return null;
        case "list": return node.items.map(inline);
        default: return inline(node.content);
      }
    });
  }
  return inline(nodes);
}

export const NotificationPreview = memo(function NotificationPreview({ message, guildId }: { message: Message; guildId?: string }) {
  const hide = useStreamerMode(hideInstantInvites);
  const gif = message.embeds.some((embed) => embed.type === "gifv");
  const images = message.attachments.length + Number(gif);
  const forwarded = message.message_reference?.type === 1;
  const pollResult = message.type === MessageType.POLL_RESULT;
  const sticker = messageStickers(message)?.[0];
  const voice = hasFlag(message.flags, MessageFlags.IS_VOICE_MESSAGE);
  const Icon = images === 1 ? ImageIcon : images > 1 ? ImagesIcon : forwarded ? ArrowAngleRightUpIcon
    : message.poll || pollResult ? PollsIcon : sticker ? StickerIcon : voice ? VoiceNormalIcon : null;
  let content: ReactNode;
  if (message.content) content = <PreviewText text={message.content} message={message} guildId={guildId} />;
  else if (!forwarded && message.poll?.question.text) content = <PreviewText text={message.poll.question.text} message={message} guildId={guildId} />;
  else {
    const description = forwarded ? t("9ddYKt") : pollResult ? t("sad2PH") : gif ? t("p0oZmy")
      : images > 1 ? t("rtfTKp", { count: images }) : images === 1 ? t("tCcq5p")
        : sticker ? t("zY4v1B", { stickerName: sticker.name }) : voice ? t("slFYgi")
          : message.type === MessageType.USER_JOIN ? t("Yvvfw9") : t("sDqZHL");
    content = <em>{hide ? redactInvites(description) : description}</em>;
  }
  return <div className="notificationRowPreview" inert>
    {Icon && <Icon size="xxs" />}<span>{content}</span>
  </div>;
});
