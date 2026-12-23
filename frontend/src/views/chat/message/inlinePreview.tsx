import { useMemo, type ReactNode } from "react";
import type { Channel, Message } from "@/discord/types";
import { messageStickers } from "@/utils/stickers";
import { useDisplayedMessage } from "@/extensions/useDisplayedMessage";
import { ArrowAngleRightUpIcon, ImageIcon, MicrophoneIcon, SlashBoxIcon, StickerSmallIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { Markdown, parseInlineReply } from "@/markdown";
import { useMember, useUser } from "@/stores";
import { displayName } from "@/utils";
import { displayEmbed, hasFlag, MessageFlags, MessageType, previewEmbed, showsEmbeds } from "../constants";
import { restrictionText, type Restriction } from "../restrictions";
import { restrictedRequest } from "@/stores/requests";
import { useUserStore } from "@/stores/user";
import { restrictRequestMarkup } from "./requestMarkup";

const ICONS = { forward: ArrowAngleRightUpIcon, image: ImageIcon, voice: MicrophoneIcon, command: SlashBoxIcon, sticker: StickerSmallIcon };
type PreviewIcon = keyof typeof ICONS;

export function InlinePreviewIcon({ icon, className }: { icon: PreviewIcon | null; className: string }) {
  if (icon == null) return null;
  const Icon = ICONS[icon];
  return <Icon size="custom" width={icon === "voice" ? 20 * 19 / 24 : 20} height={20} className={className} aria-hidden="true" />;
}

function pollTitle(message: Message) {
  const title = message.embeds[0]?.fields?.find((field) => field.name === "poll_question_text")?.value ?? "";
  if (title.length <= 50) return title;
  let end = 0;
  let count = 0;
  for (const point of title) {
    if (count++ === 49) break;
    end += point.length;
  }
  return `${title.slice(0, end).replace(/[\s.]+$/u, "")}…`;
}

function ClosedPollPreview({ message, channel }: { message: Message; channel: Channel }) {
  const author = useUser(message.author.id) ?? message.author;
  const member = useMember(channel.guild_id, author.id) ?? message.member;
  return tx("Vn97Ka", { username: displayName(author, member), title: pollTitle(message) });
}

export function useInlinePreview(original: Message | null | undefined, channel: Channel, reason: Restriction | null, context: "thread" | "reply", contentOverride?: string) {
  const message = useDisplayedMessage(original);
  const forwarded = message?.message_reference?.type === 1;
  const snapshot = forwarded ? message.message_snapshots?.[0]?.message : undefined;
  const type = (snapshot ?? message)?.type;
  const text = !reason && contentOverride === undefined && type !== MessageType.PREMIUM_GROUP_INVITE && type !== MessageType.PREMIUM_REFERRAL &&
    message?.type !== MessageType.CHANNEL_PINNED_MESSAGE && (context === "reply" || message?.content)
    ? (snapshot ?? message)?.content ?? "" : "";
  const restricted = useUserStore(() => restrictedRequest(channel));
  const nodes = useMemo(() => {
    if (!text) return null;
    const parsed = parseInlineReply(text);
    return restricted ? restrictRequestMarkup(parsed) : parsed;
  }, [text, restricted]);
  if (!message) return { body: null, placeholder: false, leading: null, trailing: null };
  if (reason === "suspended") return { body: restrictionText(reason, 1), placeholder: true, leading: null, trailing: null };

  const source = snapshot ?? message;
  const embeds = showsEmbeds(message.flags) && showsEmbeds(source.flags) ? source.embeds : undefined;
  const sticker = !!messageStickers(source)?.length;
  const command = message.interaction != null;
  const voice = hasFlag(source.flags, MessageFlags.IS_VOICE_MESSAGE);
  const closedPoll = message.type === MessageType.POLL_RESULT;
  let body: ReactNode;
  let placeholder = false;
  let attachmentFallback = false;
  if (reason || message.type === MessageType.CHANNEL_PINNED_MESSAGE) {
    body = t(reason === "blocked" ? "XAkOo2" : reason === "ignored" ? "G7p6v/" : "sCfDDl");
    placeholder = true;
  } else if (contentOverride != null && contentOverride !== "") {
    body = contentOverride;
  } else if (nodes != null && nodes.length > 0) {
    body = <Markdown nodes={nodes} channelId={channel.id} guildId={channel.guild_id} />;
  } else if (message.poll) {
    body = message.poll.question.text;
  } else if (closedPoll) {
    body = <ClosedPollPreview message={message} channel={channel} />;
    placeholder = true;
  } else {
    const card = hasFlag(source.flags, MessageFlags.IS_COMPONENTS_V2) || embeds?.some((embed) => embed.type === "components" && displayEmbed(embed));
    body = t(sticker ? "kHdYCW" : command ? "E+6SSY" : voice ? "XC3A52" : card ? "Xxat6S" : "6hGo0c");
    placeholder = true;
    attachmentFallback = !sticker && !command && !voice && !card;
  }
  const media = !!(source.attachments?.length || embeds?.some(previewEmbed));
  const trailing: PreviewIcon | null = sticker ? "sticker" : command ? "command" : voice ? "voice" : attachmentFallback || media && !closedPoll ? "image" : null;
  const leading: PreviewIcon | null = forwarded ? "forward" : null;
  return { body, placeholder, leading, trailing };
}
