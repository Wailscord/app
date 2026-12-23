import { useMemo, type ReactNode } from "react";
import { Avatar } from "@/components/common";
import type { Message } from "@/discord/types";
import { S, t } from "@/i18n";
import { parseMessage, type MarkdownNode } from "@/markdown";
import { can, getChannel, getRole, getUser, useMember, useRelationshipStore, useUser } from "@/stores";
import type { ChannelConversation } from "@/stores/conversations";
import { Permissions, TIMESTAMP_STYLES, avatarDecorationURL, displayAvatarURL, displayName, messageStickers, messageTimestamp } from "@/utils";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { messageRestriction, restrictionText } from "../restrictions";

function inline(nodes: MarkdownNode[], guildId: string, message: Message): ReactNode {
  return nodes.map((node, key) => {
    switch (node.type) {
      case "text": return node.content;
      case "strong": case "em": case "s": case "u": {
        const Tag = node.type;
        return <Tag key={key}>{inline(node.content, guildId, message)}</Tag>;
      }
      case "codeBlock": case "inlineCode": return <code className="inline" key={key}>{node.content}</code>;
      case "link": case "blockQuote": case "heading": case "subtext": case "paragraph": return inline(node.content, guildId, message);
      case "spoiler": return <span key={key} className="conversationSpoiler">{t(S.SPOILER)}</span>;
      case "emoji": return node.surrogate;
      case "customEmoji": return node.name;
      case "mention": {
        const user = getUser(node.userId) ?? message.mentions.find((mention) => mention.id === node.userId);
        return `@${user ? displayName(user) : t(S.UNKNOWN_USER)}`;
      }
      case "channelMention": {
        const channel = getChannel(node.channelId);
        return `#${channel?.guild_id === guildId && can(Permissions.VIEW_CHANNEL, channel) ? channel.name : t(S.UNKNOWN_CHANNEL)}`;
      }
      case "roleMention": return `@${getRole(guildId, node.roleId)?.name ?? t(S.UNKNOWN_ROLE)}`;
      case "commandMention": return `/${node.commandName}`;
      case "everyone": return node.text;
      case "timestamp": return (TIMESTAMP_STYLES[node.format] ?? TIMESTAMP_STYLES.f)(new Date(Number(node.timestamp) * 1000));
      case "br": case "newline": return " ";
      default: return null;
    }
  });
}

function PreviewMessage({ message, guildId }: { message: Message; guildId: string }) {
  const restricted = useRelationshipStore(() => messageRestriction(message));
  const user = useUser(message.webhook_id == null ? message.author.id : null) ?? message.author;
  const member = useMember(guildId, user.id) ?? message.member;
  const hideInvites = useStreamerMode(hideInstantInvites);
  const text = restricted ? "" : message.content || message.poll?.question.text || messageStickers(message)?.[0]?.name;
  const nodes = useMemo(() => text && parseMessage(hideInvites ? redactInvites(text) : text,
    { formatInline: true, allowHeading: false, allowList: false }), [text, hideInvites]);
  if (restricted) return <div className="conversationPreviewRow">{restrictionText(restricted, 1)}</div>;
  const decoration = member?.avatar_decoration_data ?? user.avatar_decoration_data;
  return <div className="conversationPreviewRow">
    <Avatar aria-hidden size={32} src={displayAvatarURL(user, member, guildId, false, 32)} decoration={avatarDecorationURL(decoration?.asset, 40)} />
    <div className="conversationPreviewContent">
      <div className="conversationPreviewAuthor">
        <span className="body-sm/semibold">{message.webhook_id ? user.username : displayName(user, member)}</span>
        <time className="body-xs/medium" dateTime={message.timestamp}>{messageTimestamp(message.timestamp)}</time>
      </div>
      <div className="markup">{nodes ? inline(nodes, guildId, message) : t("51/RO8")}</div>
    </div>
  </div>;
}

function LoadingPreview() {
  return <div role="status" aria-label={t("pfChQr")}>
    {[40, 55, 30, 65].map((width) => <div key={width} className="conversationPreviewRow" aria-hidden>
      <span className="conversationLoadingAvatar" />
      <div className="conversationPreviewContent"><span className="conversationLoadingName" style={{ width: `${width}%` }} />
        <span className="conversationLoadingText" /></div>
    </div>)}
  </div>;
}

function previewContent(row: ChannelConversation) {
  if (row.failed) return t("O1iRT8");
  if (row.loading || !row.messages) return <LoadingPreview />;
  const messages = [];
  for (const message of row.messages) {
    if (message.channel_id !== row.channelId || message.guild_id != null && message.guild_id !== row.guildId) continue;
    messages.push(<PreviewMessage key={message.id} message={message} guildId={row.guildId} />);
    if (messages.length === 4) break;
  }
  return messages.length ? messages : t("SKWUaK");
}

export function RailPreview({ row, id }: { row: ChannelConversation; id: string }) {
  return <div className="conversationPreview body-sm/normal" role="tooltip" aria-live="polite" id={id}>
    <div className="conversationPreviewMask">{previewContent(row)}</div>
  </div>;
}
