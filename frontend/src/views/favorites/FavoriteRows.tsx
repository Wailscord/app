import type { KeyboardEvent, MouseEvent } from "react";
import { Avatar, Badge, Clickable, TextBadge, Tooltip, cx, openContextMenu } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, PlusMediumIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import { preventTabAutoscroll, tabClick } from "@/router/channelTabs";
import { getChannelUnreadState, getStatus, getUser, isGuildOrCategoryOrChannelMuted, useGuild, usePresenceStore, useSelectedChannelId, useUser } from "@/stores";
import { collapseFavorites } from "@/stores/actions/favorites";
import { useChannelRooms } from "@/stores/channelRooms";
import { AUTO_ADDED_CATEGORY, autoAddThreads, FAVORITES, favoriteLimit, type Favorite } from "@/stores/favorites";
import type { FavoriteRow as Row } from "@/stores/favoritesSidebar";
import { channelIconURL, privateChannelName, userAvatarURL } from "@/utils";
import { channelAccessibleName } from "@/views/guilds/channelNames";
import { ChannelRow } from "@/views/guilds/ChannelRows";
import { dmRecipientIds } from "@/views/guilds/dmRecipients";
import { ChannelContextMenu } from "@/views/menus";
import { UserContextMenu } from "@/views/profile";
import { presenceToAvatarStatus } from "@/views/profile/useProfileData";
import { saveFavorite } from "./actions";
import { openFavoritePicker } from "./dialogs";
import { FavoriteCategoryMenu } from "./menus";

export function PrivateIcon({ channel }: { channel: Channel }) {
  const id = channel.type === ChannelType.DM ? dmRecipientIds(channel).values().next().value : undefined;
  const user = useUser(id) ?? channel.recipients?.find((recipient) => recipient.id === id);
  const status = usePresenceStore(() => id && !user?.system ? presenceToAvatarStatus(getStatus(id), false) : null);
  return user ? <Avatar size={20} src={userAvatarURL(user, false, 40)} status={status} aria-hidden /> : <Avatar size={20} src={channelIconURL(channel, 40)} aria-hidden />;
}

function PrivateRow({ channel, nickname }: { channel: Channel; nickname: string | null }) {
  const selected = useSelectedChannelId() === channel.id;
  const { unread: unmuted, mentionCount } = getChannelUnreadState(channel.id);
  const unread = unmuted || mentionCount > 0;
  const muted = isGuildOrCategoryOrChannelMuted(null, channel.id);
  const recipient = channel.type === ChannelType.DM ? dmRecipientIds(channel).values().next().value : undefined;
  const user = getUser(recipient) ?? channel.recipients?.find(({ id }) => id === recipient);
  const own = privateChannelName(channel, (channel.recipients ?? []).map((person) => getUser(person.id) ?? person));
  const name = channel.type === ChannelType.DM ? own : nickname ?? own;
  const path = channelPath(FAVORITES, channel.id);
  const openTab = (event: MouseEvent) => { tabClick(event, path); };
  return <li className="vc_containerDefault" data-channel-row={channel.id} data-move-row={channel.id} data-unread={unread && !selected && !muted} data-mentions={mentionCount}>
    <div className={cx("ch_wrapper", selected ? "ch_modeSelected" : muted ? "ch_modeMuted" : unread && "ch_modeUnreadImportant")}
      onContextMenu={(event) => openContextMenu(event, (close) => user ? <UserContextMenu user={user} channelId={channel.id} onClose={close} />
        : <ChannelContextMenu channel={channel} onClose={close} />)}>
      {unread && !selected && !muted && <div className="ch_unread ch_unreadImportant" />}
      <a className="ch_link" draggable href={path} role="treeitem" aria-current={selected ? "page" : undefined} aria-selected={selected}
        aria-label={channelAccessibleName(channel, name, { mentionCount, unread }).join(", ")}
        onClickCapture={openTab} onAuxClick={openTab} onMouseDown={preventTabAutoscroll}
        onClick={(event) => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey) { event.preventDefault(); navigate(path); } }}>
        <div className="ch_linkTop">
          <div className="ch_iconContainer fav_privateIcon"><PrivateIcon channel={channel} /></div>
          <div className="ch_name">{name}</div>
          {mentionCount > 0 && <div className="ch_children"><div className="vc_channelInfo mb_mentionsBadge"><Badge count={mentionCount} /></div></div>}
        </div>
      </a>
    </div>
  </li>;
}

function GuildRow({ row: { entry, channel, threads }, collapsed }: { row: Row; collapsed: boolean }) {
  const rooms = useChannelRooms(channel).get(channel.id);
  const guild = useGuild(channel.guild_id);
  return guild ? <ChannelRow channel={channel} guild={guild} rooms={rooms} collapsed={collapsed} favorite={{ threads, name: entry.nickname ?? undefined }} /> : null;
}

export function FavoriteChannelRow(props: { row: Row; collapsed: boolean }) {
  const { channel, entry } = props.row;
  return channel.guild_id ? <GuildRow {...props} /> : <PrivateRow channel={channel} nickname={entry.nickname} />;
}

function FullLabel({ category }: { category: Favorite }) {
  if (autoAddThreads() !== "own-category" || category.nickname?.trim().toLowerCase() !== AUTO_ADDED_CATEGORY.toLowerCase() || !favoriteLimit().full) return null;
  return <Tooltip text={t("dW9Kov")}><span className="fav_full"><TextBadge>{t("WsUrMD")}</TextBadge></span></Tooltip>;
}

export function FavoriteCategory({ category }: { category: Favorite }) {
  const { id, collapsed } = category;
  const name = category.nickname ?? "";
  const toggle = () => saveFavorite(collapseFavorites(!collapsed, id));
  function keyDown(event: KeyboardEvent) {
    if (event.key !== (collapsed ? "ArrowRight" : "ArrowLeft")) return;
    event.preventDefault();
    toggle();
  }
  return <li className="cat_containerDefault" data-move-row={id} draggable>
    <div className={cx("cat_wrapper cat_wrapperCommon cat_iconVisibility cat_clickable", collapsed && "cat_collapsed")}
      onContextMenu={(event) => openContextMenu(event, (close) => <FavoriteCategoryMenu id={id} onClose={close} />)}>
      <Clickable className="cat_mainContent" aria-label={t("y5l3J2", { categoryName: name })} role="treeitem" aria-expanded={!collapsed} onClick={toggle} onKeyDown={keyDown}>
        <h3 className="cat_name">{name}</h3><FullLabel category={category} /><ChevronSmallDownIcon className="cat_icon" size="xxs" />
      </Clickable>
      <div className="cat_children"><Tooltip text={t("1QJmIL")}>
        <button className="cat_addButton" aria-label={t("1QJmIL")} onClick={() => openFavoritePicker(id)}><PlusMediumIcon size="xs" className="cat_addButtonIcon" /></button>
      </Tooltip></div>
    </div>
  </li>;
}
