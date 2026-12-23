import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Clickable, Heading, Popout, Scroller, Text, openContextMenu } from "@/components/common";
import { t, tx } from "@/i18n";
import { ChatIcon, ChevronSmallDownIcon, ChevronSmallUpIcon, PlusMediumIcon, StarIcon, TextIcon, VoiceNormalIcon } from "@/icons";
import { isUnavailable, useChannelStore, useGuildStore, useMemberStore, useReadStateStore, useSelectedChannelId, useUserGuildSettingsStore, useUserStore } from "@/stores";
import { favoriteThreadsLoading, loadFavoriteThreads, pruneFavoriteThreads } from "@/stores/actions/favorites";
import { prunesThreads, useFavorites } from "@/stores/favorites";
import { shownFavorites } from "@/stores/favoritesSidebar";
import { useLurkingStore } from "@/stores/lurking";
import { useUserSetting } from "@/stores/userSettings";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { UnreadBar } from "@/views/guilds/GuildSidebar";
import { useUnreadIndicators } from "@/views/guilds/useUnreadIndicators";
import { openFavoritePicker } from "./dialogs";
import { FavoriteCategory, FavoriteChannelRow } from "./FavoriteRows";
import { FavoriteSuggestions, useFavoriteSuggestions } from "./FavoriteSuggestions";
import { FavoritesAddMenu, FavoritesMenu } from "./menus";
import { useFavoriteDrag } from "./useFavoriteDrag";
import "@/views/guilds/sidebar.css";
import "./favorites.css";

function FavoritesHeader() {
  const [open, setOpen] = useState(false);
  const name = t("wMWyci");
  return <div className="gh_container">
    <header className="gh_header"><div className="gh_headerContent gh_primaryInfo">
      <Popout shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)} position="bottom" align="left"
        renderPopout={({ closePopout }) => <FavoritesMenu inline onClose={closePopout} />}>
        <Clickable className="gh_guildDropdown" aria-label={t("xMXpl3", { guildName: name })} aria-expanded={open}
          onContextMenu={(event: MouseEvent) => openContextMenu(event, (close) => <FavoritesMenu onClose={close} />)}>
          <div className="gh_guildBadgeAndName"><StarIcon size="custom" width={20} height={20} className="fav_viewIcon" /><h2 className="gh_name">{name}</h2></div>
          <div className="gh_headerChildren">{open ? <ChevronSmallUpIcon size="xs" /> : <ChevronSmallDownIcon size="xs" />}</div>
        </Clickable>
      </Popout>
      <Popout position="bottom" align="left" spacing={4} renderPopout={({ closePopout }) => <FavoritesAddMenu inline onClose={closePopout} />}>
        <button type="button" className="gh_addActionButton fav_headerAdd" aria-label={t("G9fGlP")} title={t("G9fGlP")} aria-haspopup="menu"><PlusMediumIcon size="refresh_sm" /></button>
      </Popout>
    </div></header>
  </div>;
}

const placeholders = [[TextIcon, "fav_short"], [VoiceNormalIcon, "fav_long"], [ChatIcon, "fav_short"]] as const;

function EmptySidebar({ suggested }: { suggested: boolean }) {
  return <div className="fav_emptySidebar">
    {suggested && <div className="fav_divider" />}
    <div className="fav_fill">
      <Heading level={3} variant="heading-sm/semibold">{t("1n0TGE")}</Heading>
      <Text variant="body-sm/medium" color="text-muted">{tx("LyZZLX", {
        $link: (children, key) => <button key={key} type="button" className="anchor anchorUnderlineOnHover" onClick={() => openFavoritePicker()}>{children}</button>,
      })}</Text>
    </div>
    {!suggested && <>
      <div className="fav_divider" />
      <div className="fav_placeholders" aria-hidden>{placeholders.map(([Icon, width], index) => <div key={index}><Icon size="xs" color="var(--icon-muted)" /><span className={width} /></div>)}</div>
    </>}
  </div>;
}

function useFavoriteUpkeep() {
  const connected = useLurkingStore((s) => s.connected);
  const favorites = useFavorites();
  const prune = useUserSetting(prunesThreads);
  const selected = useSelectedChannelId();
  const [, loaded] = useState(0);
  useEffect(() => {
    if (!connected) return;
    let live = true;
    void loadFavoriteThreads().catch((error: unknown) => console.error("[favorites] threads failed to load", error))
      .then(() => { if (live) loaded((n) => n + 1); return connected && prune ? pruneFavoriteThreads() : undefined; })
      .catch((error: unknown) => console.error("[favorites] cleanup failed", error));
    return () => { live = false; };
  }, [connected, favorites, prune, selected]);
}

function moveFocus(event: KeyboardEvent) {
  if ((event.key !== "ArrowUp" && event.key !== "ArrowDown") || !event.currentTarget.contains(event.target as Node)) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]')];
  const index = rows.indexOf(document.activeElement as HTMLElement);
  event.preventDefault();
  rows[Math.max(0, Math.min(rows.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)))]?.focus();
}

export function FavoritesSidebar() {
  const favorites = useFavorites();
  const channelVersion = useChannelStore((s) => s.v), readVersion = useReadStateStore((s) => s.v), settingsVersion = useUserGuildSettingsStore((s) => s.v);
  useGuildStore((s) => s.v);
  useMemberStore((s) => s.v);
  useUserStore((s) => s.v);
  const selected = useSelectedChannelId();
  const connectedVoice = useLiveVoice((s) => s.call?.channelId);
  const suggestions = useFavoriteSuggestions();
  const drag = useFavoriteDrag();
  const scroller = useRef<HTMLDivElement>(null);
  useFavoriteUpkeep();
  const groups = shownFavorites(connectedVoice);
  const bars = useUnreadIndicators(scroller, readVersion + settingsVersion + channelVersion, favorites);
  useLayoutEffect(() => {
    if (selected) scroller.current?.querySelector('[data-channel-row] .ch_link[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const empty = groups.length === 1 && !groups[0].rows.length;
  const addMenu = (event: MouseEvent) => openContextMenu(event, (close) => <FavoritesAddMenu onClose={close} />);
  return <nav className="guilds-sidebar" aria-label={t("nj5gAZ", { guildName: t("wMWyci") })} onContextMenu={addMenu}>
    <FavoritesHeader />
    {empty && !favoriteThreadsLoading() ? <Scroller type="thin" fade className="gcl_scroller">
      <FavoriteSuggestions rows={suggestions} />
      <EmptySidebar suggested={suggestions.length > 0} />
    </Scroller> : <>
      <div className="fav_above"><FavoriteSuggestions rows={suggestions} divider={!empty} /></div>
      <div className="guilds-listWrapper"><UnreadBar target={bars.top} />
        <Scroller type="thin" fade ref={scroller} className="gcl_scroller guilds-channelScroller" role="tree" onKeyDown={moveFocus}>
          <ul {...drag} aria-label={t("OGiMXJ")}>{groups.map(({ category, rows }) => <div key={category?.id ?? "uncategorized"} role="group" aria-label={category?.nickname ?? undefined}>
            {category && <FavoriteCategory category={category} />}
            {rows.map((row) => !isUnavailable(row.channel.guild_id ?? "") &&
              <FavoriteChannelRow key={row.entry.id} row={row} collapsed={category?.collapsed === true} />)}
          </div>)}</ul>
        </Scroller><UnreadBar target={bars.bottom} bottom /></div>
    </>}
  </nav>;
}
