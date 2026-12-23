import { useLayoutEffect, useRef, useState } from "react";
import { Clickable, cx } from "@/components/common";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { channelPath, navigate } from "@/router";
import { getCurrentUserId, mentionsUser, useMember, useRelationshipStore } from "@/stores";
import { canReadHistory, useCanReadHistory } from "@/stores/channelAccess";
import { useLurkingStore } from "@/stores/lurking";
import { animateStickers, useUserSetting } from "@/stores/userSettings";
import { displayAvatarURL } from "@/utils";
import { messageStickers, StickerFormat } from "@/utils/stickers";
import { InlinePreviewIcon, useInlinePreview } from "@/views/chat/message/inlinePreview";
import { messageRestriction } from "@/views/chat/restrictions";
import { StickerImage } from "@/views/expression/StickerImage";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { useCallChatEnabled, watchCallChat } from "./callChat";
import "./callChat.css";

function ChatBubble({ channel, message }: { channel: Channel; message: Message }) {
  const [hover, setHover] = useState(false);
  const stickers = useUserSetting(animateStickers);
  const member = useMember(channel.guild_id, message.author.id) ?? message.member;
  const restriction = useRelationshipStore(() => messageRestriction(message));
  const preview = useInlinePreview(message, channel, restriction, "reply");
  const media = restriction || message.content ? undefined : messageStickers(message);
  const me = getCurrentUserId();
  const mentioned = !!me && !restriction && mentionsUser(message, me, false, false);
  return <Clickable className="callChatBubble wc-focus-ring" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
    onClick={(event) => {
      if (event.target instanceof Element && event.target.closest("a")) return;
      if (canReadHistory(channel)) navigate(channelPath(channel.guild_id ?? null, channel.id, message.id));
    }}>
    <div className={cx("callChatContent body-md/normal", mentioned && "callChatMention")}>
      {media?.length ? media.map((sticker) => <StickerImage key={sticker.id} sticker={sticker} size={128}
        play={sticker.format_type !== StickerFormat.PNG && (stickers === "always" || (stickers === "interaction" && hover))} />) : <>
        {!restriction && <InlinePreviewIcon icon={preview.leading} className="callChatIcon" />}
        <div className="callChatText markup">{preview.body}</div>
        {!restriction && <InlinePreviewIcon icon={preview.trailing} className="callChatIcon" />}
      </>}
    </div>
    {!restriction && <img alt="" width={32} height={32} src={displayAvatarURL(message.author, member, channel.guild_id, false, 32)} />}
  </Clickable>;
}

function Bubbles({ channel }: { channel: Channel }) {
  const [rows, setRows] = useState<Message[]>([]);
  const queue = useRef<ReturnType<typeof watchCallChat>>(undefined);
  const { id, guild_id } = channel;
  useLayoutEffect(() => {
    const current = watchCallChat(id, guild_id, setRows);
    queue.current = current;
    return () => current.close();
  }, [id, guild_id]);
  return <div className={cx("callChatBubbles theme-dark", channel.type === ChannelType.GUILD_STAGE_VOICE && "stageBubbles")} aria-live="polite"
    onMouseEnter={() => queue.current?.freeze(true)} onMouseLeave={() => queue.current?.freeze(false)}>
    {rows.map((message) => <ChatBubble key={message.id} message={message} channel={channel} />)}
  </div>;
}

export function CallChat({ channel }: { channel: Channel }) {
  const enabled = useCallChatEnabled(channel.id);
  const readable = useCanReadHistory(channel);
  const generation = useLurkingStore((s) => s.connected && s.generation);
  const hidden = useStreamerMode((s) => s.enabled && (s.disableNotifications || s.hidePersonalInformation || s.hideInstantInvites));
  if (!enabled || !readable || !generation || hidden) return null;
  return <Bubbles key={`${generation}:${channel.id}`} channel={channel} />;
}
