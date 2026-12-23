import { useState, type MouseEvent } from "react";
import { Avatar, Badge, Clickable, Tag, Tooltip, cx } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { ChannelType, type Channel, type Message } from "@/discord/types";
import { S, t } from "@/i18n";
import { AtIcon, BellIcon, BookmarkIcon, BookmarkOutlineIcon, CheckmarkLargeIcon } from "@/icons";
import {
  getCurrentUserId, getFriendNickname, getUser, isBlockedOrIgnored, isPrivateChannel,
  useGuild, useMember, useMemberColor, useRelationship, useRelationshipStore, useUser, useUserStore,
} from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { savedSession, useSavedMessages } from "@/stores/savedMessages";
import { defaultAvatarURL, displayAvatarURL, displayName, fullTimestamp, guildIconURL, isAnimatedHash, timestampFromId } from "@/utils";
import { messageTag } from "@/views/chat/message/presentation";
import { channelTypeIcon } from "@/views/guilds/ChannelIcon";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { guildAcronym } from "@/views/guilds/ordering";
import { useLocalPrefs } from "@/views/settings/prefs";
import { hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { notificationChannel } from "./notificationAccess";
import { getNotificationFeed, type NotificationItem } from "./notificationFeed";
import { NotificationPreview } from "./NotificationPreview";
import { NotificationRowMenu, type RowMenu } from "./NotificationRowMenu";
import "./notificationRow.css";

interface RowProps {
  item: NotificationItem;
  count: number;
  selected: boolean;
  onOpen: (item: NotificationItem) => void;
  onMarkRead: (item: NotificationItem) => void;
}

function NotificationTime({ message }: { message: Message }) {
  const parsed = Date.parse(message.timestamp);
  const time = Number.isFinite(parsed) ? parsed : timestampFromId(message.id);
  const age = Date.now() - time;
  const unit = age < 3_600_000 ? 60_000 : age < 86_400_000 ? 3_600_000 : age < 2_592_000_000 ? 86_400_000
    : age < 31_104_000_000 ? 2_592_000_000 : 31_104_000_000;
  const value = Math.max(1, Math.floor(age / unit));
  useDeadline(time + (value + 1) * unit);
  const short = unit === 60_000 ? t("XIGt+W", { minutes: value }) : unit === 3_600_000 ? t("rhY1Rs", { hours: value })
    : unit === 86_400_000 ? t("GBLpQ8", { days: value }) : unit === 2_592_000_000 ? t("XzBNbS", { months: value }) : t("I1E8p6", { years: value });
  const full = fullTimestamp(time);
  return <Tooltip text={full} delay={750}><time dateTime={new Date(time).toISOString()} aria-label={message.edited_timestamp ? t(S.EDITED_TOOLTIP, { timeFormatted: full }) : full}>{short}</time></Tooltip>;
}

function destination(channel: Channel) {
  if (channel.name) return channel.name;
  if (!isPrivateChannel(channel)) return t(S.UNKNOWN_CHANNEL);
  const names: string[] = [];
  for (const id of dmRecipientIds(channel)) {
    if (isBlockedOrIgnored(id)) continue;
    const user = getUser(id) ?? channel.recipients?.find((recipient) => recipient.id === id);
    const name = getFriendNickname(id) ?? displayName(user);
    if (name) names.push(name);
  }
  return names.join(", ") || t(S.UNKNOWN_USER);
}

function useRowMenu(item: NotificationItem, channel: Channel, onMarkRead: RowProps["onMarkRead"]) {
  const { message, unread } = item;
  const account = getCurrentUserId();
  const owner = useUserStore((s) => s.authSession);
  const session = useSavedMessages((s) => s.session);
  const bookmarked = useSavedMessages((s) => s.session.bookmarkIds.has(message.id));
  const [opened, setOpened] = useState<{ menu: RowMenu; message: Message; owner: typeof owner; session: typeof session }>();
  const menu = opened?.message === message && opened.owner === owner && opened.session === session ? opened.menu : undefined;

  function resolve() {
    if (session !== savedSession() || owner !== useUserStore.getState().authSession || account !== getCurrentUserId()) return;
    const { id, channel_id } = message;
    const row = session.records.get(id);
    if (row && (row.save_data.message_id !== id || row.save_data.channel_id !== channel_id ||
        row.save_data.author_id && row.save_data.author_id !== message.author.id ||
        row.save_data.guild_id && row.save_data.guild_id !== channel.guild_id)) return;
    const current = item.kind === "bookmark" ? session.bookmarkIds.has(id) && row?.message
      : getNotificationFeed().items.find((entry) => entry.message.id === id && entry.message.channel_id === channel_id)?.message;
    if (!current || current.id !== id || current.channel_id !== channel_id || current.author?.id !== message.author.id) return;
    const latest = notificationChannel(current);
    if (latest && latest.guild_id === channel.guild_id && latest.type === channel.type && latest.parent_id === channel.parent_id) return current;
  }
  function show(menu: RowMenu) {
    if (resolve()) setOpened({ menu, message, owner, session });
  }
  function action(event: MouseEvent<HTMLButtonElement>, kind: "bookmark" | "settings") {
    event.stopPropagation();
    if (menu?.kind === kind) setOpened(undefined);
    else show({ kind, anchor: { current: event.currentTarget } });
  }
  function markRead() {
    if (unread && resolve()) onMarkRead(item);
  }
  return { menu, show, action, resolve, markRead, bookmarked, close: () => setOpened(undefined) };
}

interface ActionProps {
  menu?: RowMenu;
  unread: boolean;
  bookmarked: boolean;
  action: (event: MouseEvent<HTMLButtonElement>, kind: "bookmark" | "settings") => void;
  markRead: () => void;
}

function RowActions({ menu, action, markRead, bookmarked, unread }: ActionProps) {
  const Bookmark = bookmarked ? BookmarkIcon : BookmarkOutlineIcon;
  return <div className="notificationRowActions">
    {unread && <Tooltip text={t("e6RscS")} spacing={4}><button type="button" className="notificationRowAction" onClick={(event) => { event.stopPropagation(); markRead(); }}>
      <CheckmarkLargeIcon size="xs" />
    </button></Tooltip>}
    <Tooltip text={t("9p3D9p")} spacing={4}><button type="button" className="notificationRowAction" aria-haspopup="menu" aria-expanded={menu?.kind === "bookmark"} onClick={(event) => action(event, "bookmark")}>
      <Bookmark size="xs" />
    </button></Tooltip>
    <Tooltip text={t("h850Ss")} spacing={4}><button type="button" className="notificationRowAction" aria-haspopup="menu" aria-expanded={menu?.kind === "settings"} onClick={(event) => action(event, "settings")}>
      <BellIcon size="xs" />
    </button></Tooltip>
  </div>;
}

function AccessibleRow({ item, count, selected, onOpen, onMarkRead, channel }: RowProps & { channel: Channel }) {
  const { message, unread } = item;
  const { guild_id: guildId } = channel;
  const guild = useGuild(guildId);
  const user = useUser(message.webhook_id == null ? message.author.id : null) ?? message.author;
  const member = useMember(guildId, user.id) ?? message.member;
  const relationship = useRelationship(user.id);
  const color = useMemberColor(guildId, user.id);
  const roleStyle = useLocalPrefs((s) => s.roleStyle);
  const desaturate = useLocalPrefs((s) => s.desaturateUserColors);
  const hide = useStreamerMode(hideInstantInvites);
  const [hovered, setHovered] = useState(false);
  const controls = useRowMenu(item, channel, onMarkRead);
  const { menu, show, resolve, markRead, close } = controls;
  const anonymous = useStreamerMode(hidePersonalInformation) && isPrivateChannel(channel);
  const readName = () => anonymous ? t(channel.type === ChannelType.DM ? "jN2DfZ" : "e5y+gm") : destination(channel);
  useRelationshipStore(readName);
  const channelTitle = useUserStore(readName);
  const channelName = hide ? redactInvites(channelTitle) : channelTitle;
  const author = message.webhook_id != null ? user.username : displayName(user, member, guildId ? null : relationship);
  const name = anonymous ? t("YUU0RF") : hide ? redactInvites(author) : author;
  const announcement = channel.type === ChannelType.GUILD_ANNOUNCEMENT && guild;
  const guildName = hide && guild ? redactInvites(guild.name) : guild?.name;
  const guildIcon = guild && guildIconURL(guild, announcement ? 32 : 24);
  const animate = !anonymous && !announcement && isAnimatedHash(member?.avatar ?? user.avatar);
  const avatarSrc = anonymous ? defaultAvatarURL(undefined) : displayAvatarURL(user, member, guildId, animate && hovered, announcement ? 24 : 32);
  const avatar = <Avatar size={announcement ? 16 : 32} src={avatarSrc} aria-hidden />;
  const server = guildIcon ? <img className="notificationRowServer" src={guildIcon} alt="" draggable={false} />
    : announcement && guildName ? <span className="notificationRowServer">{guildAcronym(guildName).slice(0, 4)}</span> : null;
  const tag = !anonymous && !announcement && messageTag(message, channel);
  const Icon = isPrivateChannel(channel) ? AtIcon : channelTypeIcon(channel, guild);
  const mentions = unread ? isPrivateChannel(channel) ? count : Number(item.kind === "mention") : 0;
  return <div className={cx("notificationRow", selected && "selected", unread && "unread", menu && "menuOpen")}
    onMouseEnter={animate ? () => {
      const prefs = useLocalPrefs.getState();
      setHovered(!(prefs.syncReducedMotion ? window.matchMedia("(prefers-reduced-motion: reduce)").matches : prefs.reducedMotion));
    } : undefined} onMouseLeave={animate ? () => setHovered(false) : undefined}>
    <Clickable className="notificationRowOpen" aria-current={selected || undefined} aria-label={`${name}: ${channelName}`}
      onClick={() => { if (resolve()) onOpen(item); }}
      onKeyDown={(event) => {
        if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return;
        event.preventDefault();
        event.stopPropagation();
        const { left, bottom } = event.currentTarget.getBoundingClientRect();
        show({ kind: "context", position: { x: left, y: bottom } });
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        show({ kind: "context", position: { x: event.clientX, y: event.clientY } });
      }}>
      <div className={cx("notificationRowAvatar", announcement && "announcement")} aria-hidden>
        {announcement ? server : avatar}{announcement ? avatar : server}
      </div>
      <div className="notificationRowContent">
        <div className="notificationRowHeading">
          <span className="notificationRowName" style={{ color: roleStyle === "username" ? color?.color : undefined, filter: desaturate && color ? "saturate(0)" : undefined }}>
            {roleStyle === "dot" && color && <span className="roleDot" style={{ backgroundColor: color.color }} />}
            {announcement ? guildName : name}
          </span>
          {tag && <Tag {...tag} />}
          <div className="notificationRowMeta">{mentions ? <Badge count={mentions} /> : <NotificationTime message={message} />}</div>
        </div>
        <div className="notificationRowChannel" inert><Icon size="xxs" /><span>{channelName}{announcement && ` \u00b7 ${name}`}</span></div>
        {anonymous ? <div className="notificationRowPreview" inert><span><em>{t("sDqZHL")}</em></span></div>
          : <NotificationPreview message={message} guildId={guildId} />}
      </div>
    </Clickable>
    <RowActions {...controls} unread={unread} />
    {menu && <NotificationRowMenu menu={menu} item={item} channel={channel} channelName={anonymous ? "" : channelName} resolve={resolve} markRead={markRead} close={close} />}
  </div>;
}

export function NotificationRow(props: RowProps) {
  const lookup = () => notificationChannel(props.item.message);
  useRelationshipStore(lookup);
  const channel = useAccess(lookup);
  return channel ? <AccessibleRow {...props} channel={channel} /> : null;
}
