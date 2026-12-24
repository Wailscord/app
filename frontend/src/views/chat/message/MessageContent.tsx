import { useCallback, useMemo, useRef, useState } from "react";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { AnchoredLayer, cx, useClickOutside, useEscapeLayer } from "@/components/common";
import { Markdown, type MarkdownProps } from "@/markdown";
import { renderEmbeds, useUserSetting, type ClientMessage } from "@/stores";
import { withoutGameServerLinks, type GameServerShare } from "@/markdown/gameServers";
import { hasFlag, isHistoryMessage, MessageFlags } from "../constants";
import type { useMessageMarkup } from "./markup";
import { UserPopout } from "@/views/profile";
import { ChangelogCopy } from "@/views/settings/ChangelogCopy";
import { EditMessage } from "./EditMessage";
import { useAutoModNotices } from "@/stores/autoModNotices";
import { useChatUploads } from "@/stores/chatUploads";
import { AutoModNoticeRow, RevertedMarker } from "./AutoModNotice";
import { EditedMarker } from "./Header";
import { InteractionStatus, interactionStatus } from "./InteractionStatus";
import { MessageEmoji, MessageUnicodeEmoji } from "../EmojiSourcePopout";
import { soundRenderer } from "./MessageSoundmoji";

function ServerMarkdown({ servers, nodes, ...props }: MarkdownProps & { servers: ReadonlyMap<string, GameServerShare> }) {
  const enabled = useUserSetting(renderEmbeds);
  const content = useMemo(() => enabled ? withoutGameServerLinks(nodes, servers) : nodes, [enabled, nodes, servers]);
  return <Markdown {...props} nodes={content} />;
}

export function MessageContent({ message, channel, guildId, compact, animate, isEditing, markup }: {
  message: ClientMessage; channel: Channel; guildId?: string | null; compact: boolean; animate: boolean; isEditing?: boolean;
  markup: ReturnType<typeof useMessageMarkup>;
}) {
  const [mention, setMention] = useState<string | null>(null);
  const targetRef = useRef<HTMLElement | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const refs = useMemo(() => [targetRef, layerRef], []);
  const close = useCallback(() => setMention(null), []);
  useEscapeLayer(close, mention != null);
  useClickOutside(refs, close, mention != null, ".menuLayer");
  const notice = useAutoModNotices((s) => s[message.id]);
  const hasFiles = useChatUploads((s) => s[message.id] != null);
  if (isEditing) return <EditMessage key={message.id} message={message} channel={channel} />;
  const { nodes, gameServers, revealSpoilers } = markup;
  const props: MarkdownProps = { nodes, channelId: channel.id, guildId, animateEmoji: animate, revealSpoilers,
    CustomEmoji: isHistoryMessage(message) && message.channel_id === channel.id ? MessageEmoji : undefined,
    UnicodeEmoji: isHistoryMessage(message) && message.channel_id === channel.id ? MessageUnicodeEmoji : undefined,
    renderSound: soundRenderer(markup.soundScope, message, compact),
    onMentionClick: (userId, target) => { targetRef.current = target; setMention(userId); } };
  return <>
    <div id={`message-content-${message.id}`} className={cx("messageContent markup", message.state === "SENDING" && "isSending", message.state === "SEND_FAILED" && "isFailed")}>
      {interactionStatus(message) ? <InteractionStatus message={message} /> : markup.changelog ? <ChangelogCopy body={message.content} />
        : gameServers && isHistoryMessage(message) && !hasFlag(message.flags, MessageFlags.SUPPRESS_EMBEDS) && !hasFlag(message.flags, MessageFlags.IS_COMPONENTS_V2)
        ? <ServerMarkdown key={message.edited_timestamp} servers={gameServers} {...props} />
        : <Markdown key={message.edited_timestamp} {...props} />}
      {message.state === "SEND_FAILED" && !message.content && !message.interaction && !notice && !hasFiles && <span role="alert">{t("Q0x94X")}</span>}
      {notice?.edit ? <RevertedMarker message={message} /> : (message.content !== "" || compact) && <EditedMarker message={message} />}
    </div>
    {notice && <AutoModNoticeRow message={message} notice={notice} compact={compact} />}
    {mention != null && <AnchoredLayer target={targetRef} layerRef={layerRef} position="right" align="start" clampHeight>{() => <UserPopout userId={mention} guildId={guildId} channelId={channel.id} onClose={close} />}</AnchoredLayer>}
  </>;
}
