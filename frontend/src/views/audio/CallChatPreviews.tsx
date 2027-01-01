import { useLayoutEffect, useRef, useState } from "react";
import { Clickable, cx } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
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

interface BubbleRow {
  message: Message;
  leaving?: "slide" | "fade";
}

function mergeRows(shown: BubbleRow[], next: Message[]): BubbleRow[] {
  const leaving = next.length ? "slide" : "fade";
  const kept = shown.map((row) => {
    const message = next.find((m) => m.id === row.message.id);
    return message ? { message } : row.leaving ? row : { ...row, leaving } as const;
  });
  return [...kept, ...next.filter((m) => !shown.some((row) => row.message.id === m.id)).map((message) => ({ message }))];
}

function Bubbles({ channel }: { channel: Channel }) {
  const [rows, setRows] = useState<BubbleRow[]>([]);
  const reduced = useReducedMotion();
  const queue = useRef<ReturnType<typeof watchCallChat>>(undefined);
  const { id, guild_id } = channel;
  useLayoutEffect(() => {
    const current = watchCallChat(id, guild_id, (next) => setRows((shown) => mergeRows(shown, next)));
    queue.current = current;
    return () => current.close();
  }, [id, guild_id]);
  return <div className={cx("callChatBubbles theme-dark", channel.type === ChannelType.GUILD_STAGE_VOICE && "stageBubbles")} aria-live="polite"
    onMouseEnter={() => queue.current?.freeze(true)} onMouseLeave={() => queue.current?.freeze(false)}>
    {rows.map(({ message, leaving }) => !(leaving && reduced) && <div key={message.id} className="callChatRow" data-leaving={leaving} inert={!!leaving}
      onTransitionEnd={(event) => {
        if (leaving && event.target === event.currentTarget && event.propertyName === "opacity") setRows((shown) => shown.filter((row) => row.message.id !== message.id));
      }}><div><ChatBubble message={message} channel={channel} /></div></div>)}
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
