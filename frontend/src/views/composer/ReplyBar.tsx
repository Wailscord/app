import { Clickable, Text, Tooltip } from "@/components/common";
import type { Channel, DisplayNameStyles, Message } from "@/discord/types";
import { AtIcon, CircleXIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { channelPath, navigate } from "@/router";
import { getMessage, isPrivateChannel, useCurrentUser, useMember, useMemberColor, useRelationship, useUser } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { useMessageStore } from "@/stores/message";
import { displayName, roleGradientCSS } from "@/utils";
import { MessageType } from "@/views/chat/constants";
import { openMessageThread } from "@/views/chat/message/dialogs";
import { threadCreationRights } from "@/views/threads/browser";
import { StyledName } from "@/views/profile/StyledName";
import { useLocalPrefs } from "@/views/settings/prefs";
import { useUIState, type PendingReply } from "@/views/uiState";

interface ReplyBarProps {
  channel: Channel;
  reply: PendingReply;
}

function replyChain(channelId: string, id: string) {
  let next: string | undefined = id;
  for (let count = 0; count < 10; count++) {
    const message: Message | undefined = next ? getMessage(channelId, next) : undefined;
    if (message?.type !== MessageType.REPLY || !message.message_reference) return count;
    next = message.message_reference.message_id;
  }
  return 10;
}

function ReplyName({ name, color, styles }: { name: string; color: ReturnType<typeof useMemberColor>; styles?: DisplayNameStyles | null }) {
  const roleStyle = useLocalPrefs((s) => s.roleStyle);
  const colored = roleStyle === "username" ? color : null;
  const style = colored?.colors ? { backgroundClip: "text", backgroundImage: roleGradientCSS(colored.colors), color: "transparent" } : { color: colored?.color };
  return <span className="replyName" style={style}>
    {roleStyle === "dot" && color && <span className="roleDot" style={{ backgroundColor: color.color }} />}
    <StyledName name={name} styles={styles} />
  </span>;
}

export function ReplyBar({ channel, reply }: ReplyBarProps) {
  const { id: channelId, guild_id: guildId = null } = channel;
  const { author: { id: authorId }, messageId, mention } = reply;
  const author = useUser(authorId) ?? reply.author;
  const relationship = useRelationship(authorId);
  const member = useMember(guildId, authorId);
  const color = useMemberColor(guildId, authorId);
  const setReply = useUIState((s) => s.setReply);
  const me = useCurrentUser();
  const name = displayName(author, member, guildId == null ? relationship : undefined);
  const chain = useMessageStore(() => replyChain(channelId, messageId));
  const canThread = useAccess(() => !!threadCreationRights(channel, true));
  const nudge = chain >= 2 && canThread && !getMessage(channelId, messageId)?.thread;
  const showMention = !isPrivateChannel(channel) && authorId !== me?.id;
  return (
    <div className="clipContainer">
      <div className="replyContainer">
        <div className="replyBar">
          <span id="channel-reply-bar-a11y-description" className="typingAnnouncer">
            {t("EpJL4E", { username: name })}
          </span>
          <Clickable className="replyText" onClick={() => navigate(channelPath(guildId, channelId, messageId))}>
            <div className="replyLabel body-sm/normal" style={{ color: "var(--text-default)" }}>
              {tx("8E4GxS", {
                userHook: (_children, key) => (
                  <ReplyName key={key} name={name} color={color} styles={member?.display_name_styles ?? author.display_name_styles} />
                ),
              })}
            </div>
          </Clickable>
          <div className="replyActions">
            {showMention && (
              <>
                <Tooltip text={mention ? t("DH2o6R") : t("utGGIY")}>
                  <Clickable
                    role="switch"
                    aria-checked={mention}
                    className="mentionButton body-sm/semibold"
                    style={{ color: mention ? "var(--text-link)" : "var(--text-muted)" }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setReply(channelId, { ...reply, mention: !mention });
                    }}
                  >
                    <AtIcon size="md" color="currentColor" aria-label={t("P8tvKG")} className="mentionIcon" />
                    {mention ? t("p9jC2r") : t("U7f3bK")}
                  </Clickable>
                </Tooltip>
                <div className="replySeparator" aria-hidden />
              </>
            )}
            <Clickable
              className="replyClose"
              aria-label={t("jSnJGT")}
              onClick={(e) => {
                e.stopPropagation();
                setReply(channelId, undefined);
              }}
            >
              <CircleXIcon size="md" color="currentColor" className="replyCloseIcon" />
            </Clickable>
          </div>
        </div>
        {nudge && <Clickable className="threadNudge" onClick={() => {
          const message = getMessage(channelId, messageId);
          setReply(channelId, undefined);
          if (message) openMessageThread(message, channel);
        }}>
          <Text tag="span" variant="body-sm/normal">{t("B3V0FM", { count: Math.min(10, chain + 1) })}</Text>
          <Text tag="span" variant="body-sm/semibold" color="text-link">{t("rBIGBL")}</Text>
        </Clickable>}
      </div>
    </div>
  );
}
