import { useContext, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { Channel, Member, Message, User } from "@/discord/types";
import { Popout, Tag, Tooltip, cx, openContextMenu } from "@/components/common";
import { BellZIcon, GameControllerIcon } from "@/icons";
import { t } from "@/i18n";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { Slot } from "@/extensions/Slot";
import { isForumPost, useChannel, useMember, useMemberColor, useMemberIconRole, useRelationship, useUser } from "@/stores";
import { avatarDecorationURL, displayAvatarURL, displayName, fullTimestamp, roleGradientCSS } from "@/utils";
import { UserServerTag } from "@/views/guilds/ServerTag";
import { UserContextMenu, UserPopout } from "@/views/profile";
import { StyledName } from "@/views/profile/StyledName";
import { useLocalPrefs } from "@/views/settings/prefs";
import { hasFlag, MessageFlags } from "../constants";
import { LeaderboardBadge, useLeaderboardStanding } from "@/views/guildSpace/LeaderboardBadge";
import { LinkedRoleBadge, NewMemberBadge, RoleIconBadge, TimedOutBadge, useVisibleTimeout } from "./HeaderBadges";
import { CommunityUpdatesCard } from "./CommunityUpdatesCard";
import { isCommunityUpdate, messageTag, timestampPresentation } from "./presentation";
import { PrivateMessageHistory } from "./privateHistory";

interface AuthorProps { user: User; channel: Channel; member?: Member; guildId?: string | null; children?: ReactNode; className?: string; prefix?: string; name?: string; active?: boolean; message?: Message }

export function Username({ user: original, channel, member: fallback, guildId = channel.guild_id, prefix = "", className, children, name: suppliedName, active, message }: AuthorProps) {
  const user = useUser(original.id) ?? original;
  const member = useMember(guildId, user.id) ?? fallback;
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const relationship = useRelationship(user.id);
  const color = useMemberColor(guildId, user.id);
  const name = suppliedName ?? displayName(user, member, guildId == null ? relationship : undefined);
  const roleStyle = useLocalPrefs((state) => state.roleStyle);
  const desaturate = useLocalPrefs((state) => state.desaturateUserColors);
  const colored = roleStyle === "username" ? color : null;
  const style: CSSProperties = { color: colored?.colors != null ? "transparent" : colored?.color, backgroundImage: colored?.colors != null ? roleGradientCSS(colored.colors) : undefined, filter: desaturate && color ? "saturate(0)" : undefined };
  const styles = member?.display_name_styles ?? user.display_name_styles;
  const privateStyle = guildId == null && styles != null;
  const trackHover = privateStyle && active == null;
  return <Popout position="right" align="top" onRequestOpen={privateStyle ? () => setOpen(true) : undefined} onRequestClose={privateStyle ? () => setOpen(false) : undefined}
    renderPopout={({ closePopout }) => message ? <AuthorPopout message={message} guildId={guildId} channelId={channel.id} onClose={closePopout} />
      : <UserPopout userId={user.id} guildId={guildId} channelId={channel.id} onClose={closePopout} />}>
    <span role="button" tabIndex={0} className={cx("username clickable", className)} style={style} data-user-id={message?.webhook_id ? undefined : user.id} data-text={name} data-username-has-gradient={colored?.colors != null || undefined}
      onMouseEnter={trackHover ? () => setHovered(true) : undefined} onMouseLeave={trackHover ? () => setHovered(false) : undefined}
      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.currentTarget.click(); } }}
      onContextMenu={(event) => { event.stopPropagation(); openContextMenu(event, (close) => <UserContextMenu user={user} guildId={guildId} channelId={channel.id} onClose={close} />); }}>
      {roleStyle === "dot" && color != null && <span className="roleDot" style={{ backgroundColor: color.color }} />}
      <StyledName name={prefix + name} styles={styles} effects={privateStyle && (open || (active ?? hovered))} animated />
      {children}
    </span>
  </Popout>;
}

export function AuthorPopout({ message, guildId, channelId, onClose }: { message: Message; guildId?: string | null; channelId: string; onClose: () => void }) {
  return isCommunityUpdate(message) ? <CommunityUpdatesCard /> : <UserPopout userId={message.author.id} guildId={guildId} channelId={channelId} onClose={onClose} />;
}

export function MessageAvatar({ message, channel, guildId = channel.guild_id, animate, compact = false }: { message: Message; channel: Channel; guildId?: string | null; animate: boolean; compact?: boolean }) {
  const storedUser = useUser(message.author.id);
  const user = message.webhook_id == null ? storedUser ?? message.author : message.author;
  const member = useMember(guildId, user.id) ?? message.member;
  const timedOut = useVisibleTimeout(guildId, user.id);
  const decoration = member?.avatar_decoration_data ?? user.avatar_decoration_data;
  return <>
    <Popout position="right" align="top" renderPopout={({ closePopout }) => <AuthorPopout message={message} guildId={guildId} channelId={channel.id} onClose={closePopout} />}>
      <img className={cx("avatar clickable", compact && "compactAvatar", timedOut && "communicationDisabledOpacity")} src={displayAvatarURL(user, member, guildId, animate, compact ? 32 : 80)} alt={displayName(user, member)} draggable={false} data-user-id={message.webhook_id ? undefined : user.id} role="button" tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.currentTarget.click(); } }} onContextMenu={(event) => { event.stopPropagation(); openContextMenu(event, (close) => <UserContextMenu user={user} guildId={guildId} channelId={channel.id} onClose={close} />); }} />
    </Popout>
    {!compact && decoration != null && <img className="avatarDecoration" src={avatarDecorationURL(decoration.asset, 96, animate)} alt="" />}
  </>;
}

function useSourceGame(message: Message) {
  const id = hasFlag(message.flags, MessageFlags.SENT_BY_SOCIAL_LAYER_INTEGRATION) ? message.application_id : undefined;
  useEffect(() => {
    if (id) void loadApplication(id).catch(() => { });
  }, [id]);
  return useApplications(() => id ? getApplication(id)?.name : undefined);
}

export function MessageTimestamp({ message, compact = false, alternate = false }: { message: Message; compact?: boolean; alternate?: boolean }) {
  const game = useSourceGame(message);
  const { text, widthClass } = timestampPresentation(message.timestamp, compact, alternate);
  const privateHistory = useContext(PrivateMessageHistory);
  return <Tooltip text={game ? t("J3s8JP", { applicationName: game }) : fullTimestamp(message.timestamp)} delay={game ? undefined : 750} aria-label={game ? t("5nMcv1") : undefined} tooltipClassName="chatTimestampTooltip">
    <span className={cx("timestamp", compact ? widthClass : "timestampInline", alternate && "alt timestampVisibleOnHover")}>
      {game && !compact && <GameControllerIcon className="timestampGame" size="custom" width={14} height={14} />}
      <time id={privateHistory ? undefined : `message-timestamp-${message.id}`} dateTime={message.timestamp}>{compact ? <><i className="separator">[</i>{text}<i className="separator">] </i></> : <><i className="separator" aria-hidden> - </i>{text}</>}</time>
    </span>
  </Tooltip>;
}

export function EditedMarker({ message }: { message: Message }) {
  return message.edited_timestamp == null ? null : <> <Tooltip text={t("CDzOFd", { timeFormatted: fullTimestamp(message.edited_timestamp) })} delay={750}><span className="timestamp isEdited"><span className="edited">{t("C8sXIM")}</span></span></Tooltip></>;
}

export function MessageHeader({ message, channel, guildId = channel.guild_id, compact, active }: { message: Message; channel: Channel; guildId?: string | null; compact: boolean; active?: boolean }) {
  const parent = useChannel(channel.parent_id);
  const member = useMember(guildId, message.author.id) ?? message.member;
  const role = useMemberIconRole(guildId, message.author.id, member?.roles);
  const tag = messageTag(message, channel, isForumPost(channel, parent));
  const author = useUser(message.webhook_id == null ? message.author.id : null) ?? message.author;
  const tagNode = tag == null ? null : <Tag {...tag} className={cx("botTag", compact ? "botTagCompact" : "botTagCozy")} />;
  const privateHistory = useContext(PrivateMessageHistory);
  const timestamp = <><MessageTimestamp message={message} compact={compact} />
    {!privateHistory && <Slot name="message.decorations" props={{ message, channel, guildId: guildId ?? undefined }} />}</>;
  const timedOut = useVisibleTimeout(guildId, author.id);
  const standing = useLeaderboardStanding(guildId, author.id);
  const badges = guildId != null && <>
    <NewMemberBadge message={message} channel={channel} guildId={guildId} />
    <LinkedRoleBadge message={message} channel={channel} guildId={guildId} />
  </>;
  return <h3 className="header">
    {compact && timestamp}
    <span className={cx("headerText", role != null && "hasRoleIcon")} id={privateHistory ? undefined : `message-username-${message.id}`}>
      {timedOut && <TimedOutBadge />}{compact && tagNode}<Username user={message.author} message={message} channel={channel} guildId={guildId} member={member} active={active} name={message.webhook_id != null ? message.author.username : undefined} />
      <UserServerTag user={author} member={member} message />
      {guildId && standing ? <LeaderboardBadge guildId={guildId} userId={author.id} /> : role != null && <RoleIconBadge role={role} guildId={guildId} />}
      {badges}
      {!compact && tagNode}
    </span>
    {!compact && timestamp}
    {hasFlag(message.flags, MessageFlags.SUPPRESS_NOTIFICATIONS) && <Tooltip text={t("RO/KYj")}><span className="badgesContainer"><BellZIcon size="xs" /></span></Tooltip>}
    {compact && <><i className="separator">:</i>{" "}</>}
  </h3>;
}
