import { useState, type MouseEvent } from "react";
import { Clickable, Tooltip, cx, openContextMenu } from "@/components/common";
import { t } from "@/i18n";
import { StarIcon } from "@/icons";
import { channelPath, isFavoritesRoute, useRoute } from "@/router";
import { preventTabAutoscroll, tabClick } from "@/router/channelTabs";
import { getChannelUnreadState, useChannelStore, useReadStateStore, useUserGuildSettingsStore, useUserSetting } from "@/stores";
import { FAVORITES, favoritesMuted, favoritesVisible, useFavorites } from "@/stores/favorites";
import { getFavoriteGroups } from "@/stores/favoritesSidebar";
import { getActiveThreads, isThread } from "@/stores/channel";
import { useFavoriteMedia } from "@/stores/guildMedia";
import { GuildPill, RailIcon } from "@/views/guilds/RailIcon";
import { FavoritesTooltip, mediaBadge } from "@/views/guilds/RailMedia";
import { openFavorites } from "./actions";
import { FavoritesMenu } from "./menus";

function unreadState() {
  const ids = new Set<string>();
  for (const { rows } of getFavoriteGroups()) for (const { channel } of rows) {
    ids.add(channel.id);
    if (channel.guild_id && !isThread(channel)) for (const thread of getActiveThreads(channel.guild_id, channel.id)) if (thread.member) ids.add(thread.id);
  }
  let mentions = 0, important = 0, unread = false;
  for (const id of ids) {
    const state = getChannelUnreadState(id);
    mentions += state.mentionCount;
    important += state.highImportanceMentionCount;
    unread ||= state.unread || state.mentionCount > 0;
  }
  return { mentions, important, unread };
}

export function useFavoritesShown() {
  const visible = useUserSetting(favoritesVisible);
  const open = isFavoritesRoute(useRoute());
  return visible || open;
}

export function FavoriteRailItem() {
  const [hovered, setHovered] = useState(false);
  useFavorites();
  useChannelStore((s) => s.v);
  useReadStateStore((s) => s.v);
  useUserGuildSettingsStore((s) => s.v);
  const muted = useUserSetting(favoritesMuted);
  const selected = isFavoritesRoute(useRoute());
  const media = useFavoriteMedia();
  const { mentions, important, unread } = unreadState();
  const openTab = (event: MouseEvent) => { tabClick(event, channelPath(FAVORITES)); };
  return <div className="gli_listItem" data-mentions={mentions}>
    <GuildPill selected={selected} hovered={hovered} unread={unread && !muted} />
    <Tooltip text={<FavoritesTooltip />} position="right" spacing={12}><div className="gliw_listItemWrapper">
      <RailIcon count={mentions} lowImportance={important === 0} upperBadge={mediaBadge(media)}>
        <Clickable id="guildsnav___favorites" data-rail-id="favorites" role="treeitem" aria-selected={selected}
          aria-label={t("/uzRss", { guildName: t("wMWyci"), mentions })} className={cx("gic_wrapper", selected && "gic_selected")}
          onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
          onMouseDown={preventTabAutoscroll} onClickCapture={openTab} onAuxClick={openTab} onClick={openFavorites}
          onContextMenu={(event) => openContextMenu(event, (close) => <FavoritesMenu onClose={close} />)}>
          <div className="gic_childWrapper gic_childWrapperNoHoverBg"><StarIcon size="custom" width={20} height={20} /></div>
        </Clickable>
      </RailIcon>
    </div></Tooltip>
  </div>;
}
