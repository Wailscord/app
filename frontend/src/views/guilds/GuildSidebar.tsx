import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Badge, ContextMenu, DiscoveryCoachmark, NewBadge, Clickable, Popout, Scroller, Text, Tooltip, cx, openContextMenu } from "@/components/common";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { openGuildSettings } from "./settings";
import { canOpenGuildTab } from "./settings/access";
import { Part } from "@/extensions/Part";
import { BoostGemIcon, ChannelListMagnifyingGlassIcon, ChevronSmallDownIcon, ChevronSmallUpIcon, GroupIcon, GroupPlusIcon, HomeIcon, PauseIcon, PlusMediumIcon, SignPostIcon, StampIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { showToast } from "@/extensions/registry";
import { Slot } from "@/extensions/Slot";
import { channelPath, navigate, useRoute } from "@/router";
import {
  can, getActiveThreads, getChannelUnreadState, getGuild, getSidebarUnread, getVoiceStatesForChannel, isCategoryCollapsed, isCategoryOrChannelMuted, isChannelMuted, isOptInEnabled, isThread, isVoiceChannel,
  useCan, useChannel, useChannelStore, useCurrentUser, useGuild, useMember, useReadStateStore,
  useSelectedChannelId, useUserGuildSettingsStore, useUserSetting, useVoiceStateStore,
} from "@/stores";
import { getLocalVoiceState, useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { isThreadListed, useAccess } from "@/stores/channelAccess";
import { noRooms, useChannelRooms, type ChannelRoom } from "@/stores/channelRooms";
import { getChannel } from "@/stores/channel";
import { canAccessMemberSafety } from "@/stores/memberSafety";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { useOfficialGuild } from "@/stores/officialMessages";
import { canUseMemberPages, canViewCommunity } from "@/stores/guildPages";
import { useCanViewGuildSpace } from "@/stores/guildSpaceAccess";
import { listedInCategory, newChannelIds, recentsDismissedAt, suggestedChannels, useVoiceCategories, voiceSection } from "@/stores/optInSections";
import { channelNotice, useHiddenNotices } from "@/stores/channelNotices";
import { hideTemplateTip, useTemplateChanged } from "@/stores/actions/guildTemplates";
import { migrateCommandScope, useCommandMigration } from "@/stores/commandMigration";
import { loadGuildSubscriptions, useExpiredSubscriptions } from "@/stores/expiredSubscriptions";
import { useGuildEvents } from "@/stores/events";
import { useStageStore } from "@/stores/stage";
import { getSidebarGroups, type SidebarGroup } from "@/stores/sidebar";
import { useMemberActionProgress } from "@/stores/actions/memberActions";
import { toggleCategoryCollapsed } from "@/stores/actions";
import { useCanReviewApplications, usePendingCount } from "@/stores/actions/applicationReview";
import { MANAGE_CHANNEL } from "@/stores/actions/channelSettings";
import { canWriteIncident, useIncident } from "@/stores/actions/guildIncidents";
import { guildBannerURL, Permissions } from "@/utils";
import { EventsRow } from "@/views/events/GuildEvents";
import { ServerShopRow } from "@/views/serverShop/ServerShopRow";
import { GuildProjects } from "@/views/conjure/GuildProjects";
import { ChannelContextMenu, ChannelListMenu, GuildContextMenu, GuildHeaderMenu, openCreateChannelModal, openInviteModal } from "@/views/menus";
import { CategoryVoiceSummary, ChannelRow } from "./ChannelRows";
import { ChannelActivityPreview, RoomBadges } from "./ChannelActivityPreview";
import { useChannelDrag } from "./ChannelMove";
import { openSecurityActions } from "./SecurityActions";
import { HubSidebarHeader } from "@/views/studentHub/HubSidebarHeader";
import { closeHubPrivacyTip, HubPrivacyTip } from "@/views/studentHub/HubPrivacyTip";
import { SlidingBar } from "./SlidingBar";
import { useOnScreen, useUnreadIndicators } from "./useUnreadIndicators";
import { InVoiceBar, SuggestedHeader, VoiceChannelSection } from "./OptInSections";
import { BoostProgress, boostGoal, GuideProgress } from "./SidebarProgress";
import { openDisableGuildSpace } from "./settings/GuildSpaceSettings";
import { dismissGuildSpaceCoachmark, GuildSpaceCoachmark, useGuildSpaceDiscovery } from "./GuildSpaceDiscovery";
import { BoostTip } from "./BoostTips";
import { SidebarNotice } from "./SidebarNotice";
import "./sidebar.css";
import "./guildSpaceNavigation.css";
import { GameShopRow } from "./GameShopRow";
import { GuildBadge } from "./GuildBadge";
import { GuildHeaderTips } from "./GuildHeaderTips";

function GuildHeader({ guild, open, setOpen, plain }: { guild: Guild; open: boolean; setOpen: (open: boolean) => void; plain: boolean }) {
  const [animate, setAnimate] = useState(false);
  const banner = plain ? null : guildBannerURL(guild, animate);
  const { invites, permanent } = useIncident(guild);
  const paused = useAccess(() => (permanent || invites > 0) && canWriteIncident(guild.id));
  const chevron = useRef<HTMLDivElement>(null);
  const changed = useTemplateChanged(guild.id), manager = useCan(Permissions.MANAGE_GUILD, guild);
  const hub = guild.features.includes("HUB");
  const pauseLabel = paused ? t(permanent ? "9GPbsV" : "2n0/Fk") : undefined;
  return <div className={cx("gh_container", banner != null && "gh_hasBanner gh_bannerVisible guilds-headerBanner")} data-has-banner={banner != null} data-banner-visible={banner != null} onMouseEnter={() => setAnimate(true)} onMouseLeave={() => setAnimate(false)}>
    <header className="gh_header" onContextMenu={(event) => openContextMenu(event, (close) => <GuildContextMenu guild={guild} onClose={close} />)}><div className="gh_headerContent gh_primaryInfo">
      <Popout shouldShow={open} onRequestOpen={() => { setOpen(true); if (hub) closeHubPrivacyTip(); }} onRequestClose={() => setOpen(false)} position="bottom" align="left" renderPopout={({ closePopout }) => <GuildHeaderMenu guild={guild} onClose={closePopout} />}>
        <Clickable className="gh_guildDropdown" aria-label={t("xMXpl3", { guildName: guild.name })} aria-expanded={open}>
          <div className="gh_guildBadgeAndName"><GuildBadge guild={guild} /><h2 className="gh_name">{guild.name}</h2></div>
          <div className="gh_headerChildren" ref={chevron}>{open ? <ChevronSmallUpIcon size="xs" /> : <ChevronSmallDownIcon size="xs" />}</div>
        </Clickable>
      </Popout>
      <DiscoveryCoachmark shown={changed && manager && !open && !plain} target={chevron} position="bottom" title={t("Rk2RJk")} body={t("sFSrFH")} onClose={() => hideTemplateTip(guild.id)} />
      {hub && !open && <HubPrivacyTip target={chevron} />}
      <GuildHeaderTips guild={guild} target={chevron} enabled={!open} />
      {pauseLabel && <Tooltip text={pauseLabel} position="bottom">
        <button className="gh_addActionButton" aria-label={t("+tSVi3")} aria-description={pauseLabel} aria-haspopup="dialog" onClick={() => openSecurityActions(guild.id)}>
          <PauseIcon size="refresh_sm" />
        </button>
      </Tooltip>}
      <Tooltip text={t("Sd8Ixw")} position="bottom"><button className="gh_inviteButton" aria-label={t("Sd8Ixw")} onClick={() => openInviteModal(guild)}><GroupPlusIcon size="refresh_sm" /></button></Tooltip>
    </div></header>
    {banner != null && <div className="gh_animatedContainer"><div className="gh_bannerImage"><img className="gh_bannerImg" src={banner} alt="" aria-hidden /></div></div>}
  </div>;
}

function PendingBadge({ guildId }: { guildId: string }) {
  const count = usePendingCount(guildId);
  return count != null && count > 0 ? <Badge count={count} aria-label={t("FQc0Ds", { count })} /> : null;
}

function MembersRow({ guildId }: { guildId: string }) {
  const route = useRoute();
  const selected = route.name === "member-safety" && route.guildId === guildId;
  const reviewer = useCanReviewApplications(guildId);
  return <li className="vc_containerDefault guilds-action">
    <div className={cx("ch_wrapper", selected && "ch_modeSelected")}>
      <Clickable className="ch_link" role="treeitem" aria-selected={selected} aria-current={selected ? "page" : undefined}
        onClick={() => navigate(channelPath(guildId, "member-safety"))}>
        <div className="ch_linkTop">
          <GroupIcon size="md" className="ch_icon" />
          <div className="ch_name">{t("oclz3Z")}</div>
          {reviewer && <PendingBadge guildId={guildId} />}
        </div>
      </Clickable>
    </div>
  </li>;
}

const pageRows = {
  "official-messages": [StampIcon, "xHEzFh"],
  boosts: [BoostGemIcon, "yv3DJJ"],
  "@home": [SignPostIcon, "VbpLyU"],
  "channel-browser": [ChannelListMagnifyingGlassIcon, "et6wav"],
  "customize-community": [ChannelListMagnifyingGlassIcon, "h9mGOP"],
} as const;

function GuildPageRow({ guildId, page }: { guildId: string; page: keyof typeof pageRows }) {
  const route = useRoute();
  const current = route.name === "community" ? route.page : route.name;
  const selected = "guildId" in route && route.guildId === guildId && (current === page ||
    current === "channel-browser" && page === "customize-community" || current === "customize-community" && page === "channel-browser");
  const [Icon, label] = pageRows[page];
  const browser = page === "channel-browser" || page === "customize-community";
  const onboarding = useAccess(() => browser && canOpenGuildTab(guildId, "onboarding"));
  const row = useRef<HTMLDivElement>(null);
  const guild = useGuild(guildId);
  const fresh = useAccess(() => browser && !!getGuild(guildId)?.features.includes("COMMUNITY") && newChannelIds(guildId).length > 2);
  return <li className="vc_containerDefault guilds-action">
    {page === "boosts" && guild && <BoostTip key={guildId} guild={guild} target={row} />}
    <div ref={row} className={cx("ch_wrapper", selected && "ch_modeSelected")}>
      <Clickable id={`${page}-page-${guildId}`} className="ch_link" role="treeitem" onContextMenu={!onboarding ? undefined : (event) => openContextMenu(event, (close) =>
        <ContextMenu aria-label={t("ogxXGq")} onClose={close} items={[{ type: "item", id: "go-to-settings", label: t("X70lV6"), action: () => openGuildSettings(guildId, "onboarding") }]} />)}
        aria-selected={selected} aria-current={selected ? "page" : undefined}
        onClick={() => navigate(channelPath(guildId, page))}>
        <div className="ch_linkTop">
          <Icon size="md" className="ch_icon" />
          <div className="ch_name">{t(label)}</div>
          {!selected && fresh && <NewBadge />}
        </div>
      </Clickable>
    </div>
  </li>;
}

function GuildSpaceRow({ guild, listing }: { guild: Guild; listing: ReadonlyMap<string, readonly ChannelRoom[]> }) {
  const route = useRoute();
  const anchor = useRef<HTMLDivElement>(null);
  const visible = useCanViewGuildSpace(guild.id);
  const manager = useCan(Permissions.MANAGE_GUILD, guild);
  const selected = route.name === "guild-space" && route.guildId === guild.id;
  const target = useRef<HTMLDivElement>(null);
  const discovery = useGuildSpaceDiscovery(visible);
  function open() {
    dismissGuildSpaceCoachmark();
    navigate(channelPath(guild.id, "guild-space"));
  }
  if (!visible) return null;
  let space: Channel | undefined;
  for (const id of listing.keys()) {
    const row = getChannel(id);
    if (row?.type === ChannelType.GUILD_SPACE) { space = row; break; }
  }
  const rooms = (space && listing.get(space.id)) ?? noRooms;
  return <li className="vc_containerDefault guilds-action">
    <div ref={anchor} className={cx("ch_wrapper vc_iconVisibility", selected && "ch_modeSelected")}>
      <Clickable ref={target} className="ch_link" role="treeitem" aria-selected={selected} aria-current={selected ? "page" : undefined} onClick={open}
        aria-description={rooms.length ? t("O6PLYd", { activitiesCount: rooms.length }) : undefined}
        aria-keyshortcuts={rooms.length && !discovery.coachmark ? "ArrowRight" : undefined}>
        <div className="ch_linkTop">
          <HomeIcon size="md" className="ch_icon" />
          <div className="ch_name">{t("04IVMq")}</div>
          <div className="guilds-hubTrailing">
          {manager && guild.guild_space_settings?.publish_status !== 1 && <Tooltip text={t("R9GHya")}>
            <button type="button" className="guilds-hubDisable" aria-label={t("R9GHya")} onClick={(event) => {
              event.stopPropagation();
              openDisableGuildSpace(guild.id);
            }}><XSmallIcon size="xs" color="currentColor" /></button>
          </Tooltip>}
          {discovery.highlight ? <NewBadge /> : rooms.length > 0 && <div className="vc_channelInfo"><RoomBadges rooms={rooms} /></div>}
          </div>
        </div>
      </Clickable>
    </div>
    {space && !discovery.coachmark && <ChannelActivityPreview channel={space} rooms={rooms} target={anchor} />}
    <GuildSpaceCoachmark guild={guild} manager={manager} shown={discovery.coachmark} target={target} onOpen={open} />
  </li>;
}

function Category({ channel, guild }: { channel: Channel; guild: Guild }) {
  const collapsed = isCategoryCollapsed(guild.id, channel.id);
  const muted = isChannelMuted(guild.id, channel.id);
  const canManage = useCan(MANAGE_CHANNEL, channel);
  return <li className="cat_containerDefault" data-move-row={channel.id} draggable={canManage}>
    <div className={cx("cat_wrapper cat_wrapperCommon cat_iconVisibility cat_clickable", collapsed && "cat_collapsed", muted && "cat_muted")}
      onContextMenu={(e) => openContextMenu(e, (close) => <ChannelContextMenu channel={channel} onClose={close} />)}>
      <Clickable className="cat_mainContent" aria-label={t("y5l3J2", { categoryName: channel.name ?? "" })} role="treeitem" aria-expanded={!collapsed}
        onClick={() => { void toggleCategoryCollapsed(guild.id, channel.id).catch((e: unknown) => showToast(String(e), { kind: "error" })); }}>
        <h3 className="cat_name">{channel.name}</h3><ChevronSmallDownIcon className="cat_icon" size="xxs" />
        <Slot name="channel.decorations" props={{ channel }} />
      </Clickable>
      {canManage && <div className="cat_children"><Tooltip text={t("fUYU+j")}>
        <button className="cat_addButton" aria-label={t("fUYU+j")} onClick={() => openCreateChannelModal(guild, false, channel.id)}>
          <PlusMediumIcon size="xs" className="cat_addButtonIcon" />
        </button>
      </Tooltip></div>}
    </div>
  </li>;
}

export function UnreadBar({ target, bottom = false, community = false, mentionCount = 0 }: {
  target: HTMLElement | null; bottom?: boolean; community?: boolean; mentionCount?: number;
}) {
  const anchor = bottom ? "guilds-unreadAnchor guilds-bottomUnread" : "guilds-unreadAnchor";
  if (community) return <div className={anchor}><div className={cx("ubar_pillContainer", !bottom && "gcl_unreadTop")}>
    <SlidingBar target={target} bottom={bottom} className="ubar_pill">{(mentions) => <>
      {!mentions && (bottom ? <ChevronSmallDownIcon size="custom" width={14} height={14} /> : <ChevronSmallUpIcon size="custom" width={14} height={14} />)}
      <Text tag="span" variant="body-xs/semibold" color="none" className={mentions ? "ubar_mentionText" : undefined}>{mentions ? t("EQcLyp", { count: mentionCount }) : t("FCRiT3")}</Text>
    </>}</SlidingBar>
  </div></div>;
  return <div className={anchor}><div className={cx("ubar_container gcl_unread", !bottom && "gcl_unreadTop")}>
    <SlidingBar target={target} bottom={bottom} className="ubar_bar gcl_unreadBar ubar_active ubar_unread">{(mentions) =>
      <span className={cx("ubar_text", mentions && "ubar_mentionText")}>{t(mentions ? "8zH0LJ" : "FCRiT3")}</span>}</SlidingBar>
  </div></div>;
}

interface ChannelGroupProps {
  guild: Guild;
  group: SidebarGroup;
  listing: ReadonlyMap<string, readonly ChannelRoom[]>;
  selectedRow: string | null | undefined;
  selectedVoice: string | null | undefined;
}

function staysListed(channel: Channel, muted: boolean) {
  return getChannelUnreadState(channel.id).mentionCount > 0 || !muted && getSidebarUnread(channel).unread;
}

function ChannelGroup({ guild, group: { category, channels, pinned }, listing, selectedRow, selectedVoice }: ChannelGroupProps) {
  const showCategory = category && can(Permissions.VIEW_CHANNEL, category);
  const collapsed = showCategory && isCategoryCollapsed(guild.id, category.id);
  const listed = channels.filter((channel) => channel.type !== ChannelType.GUILD_DIRECTORY && listedInCategory(channel, channel.id === selectedVoice ? selectedVoice : selectedRow));
  if (!listed.length && (isOptInEnabled(guild.id) || !showCategory || !can(MANAGE_CHANNEL, category))) return null;
  return <div role="group" aria-label={pinned ? t("mlPMCy") : undefined}>
    {pinned && <li className="cat_containerDefault"><div className="cat_wrapperCommon"><h3 className="cat_name">{t("mlPMCy")}</h3></div></li>}
    {showCategory && <Category channel={category} guild={guild} />}
    {listed.map((channel) => {
      if (collapsed && selectedRow !== channel.id && selectedVoice !== channel.id && !staysListed(channel, isCategoryOrChannelMuted(guild.id, channel.id)) &&
        !getActiveThreads(guild.id, channel.id).some((thread) => isThreadListed(thread) && staysListed(thread, isChannelMuted(guild.id, thread.id)))) return null;
      return <ChannelRow key={channel.id} channel={channel} guild={guild} rooms={listing.get(channel.id)} collapsed={!!collapsed} />;
    })}
    {collapsed && listed.some(isVoiceChannel) && <CategoryVoiceSummary guildId={guild.id} channels={listed} selected={selectedRow} connected={selectedVoice} />}
  </div>;
}

function moveRowFocus(e: KeyboardEvent, list: HTMLElement | null) {
  if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || !e.currentTarget.contains(e.target as Node)) return;
  const rows = [...(list?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])];
  const index = rows.indexOf(document.activeElement as HTMLElement);
  e.preventDefault();
  rows[Math.max(0, Math.min(rows.length - 1, index + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
}

export function GuildSidebar({ guildId }: { guildId: string }) {
  const guild = useGuild(guildId);
  const optInList = useUserGuildSettingsStore(() => isOptInEnabled(guildId));
  const showMembers = useAccess(() => canAccessMemberSafety(guildId));
  const showGuide = useAccess(() => canViewCommunity(guildId, "@home"));
  const showBrowser = useAccess(() => canViewCommunity(guildId, "channel-browser"));
  const showBoosts = useAccess(() => !!guild && canUseMemberPages(guildId) && can(Permissions.ADMINISTRATOR, guild));
  const official = useOfficialGuild(guildId);
  const [menuGuild, setMenuGuild] = useState<string | null>(null);
  const drag = useChannelDrag(guildId, () => setMenuGuild(guildId));
  const selected = useChannel(useSelectedChannelId());
  const selectedRow = selected && isThread(selected) ? selected.parent_id : selected?.id;
  useMember(guildId, useCurrentUser()?.id);
  const readVersion = useReadStateStore((s) => s.v), settingsVersion = useUserGuildSettingsStore((s) => s.v);
  const groups = useChannelStore(() => getSidebarGroups(guildId));
  const listing = useChannelRooms(guildId);
  useHiddenNotices();
  useExpiredSubscriptions();
  useCommandMigration();
  const administrator = useCan(Permissions.ADMINISTRATOR, guild);
  useEffect(() => { if (administrator) { void loadGuildSubscriptions(guildId); void migrateCommandScope(guildId); } }, [guildId, administrator]);
  useStageStore((s) => s.v);
  useGuildEvents(guildId);
  useVoiceSessionId();
  const localVoice = useVoiceStateStore(() => getLocalVoiceState(guildId)?.channel_id);
  const selectedVoice = useLiveVoice(s => s.call?.channelId) ?? localVoice;
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (selected?.id) {
      scroller.current?.querySelector('[data-channel-row] .ch_link[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
    }
  }, [guildId, selected?.id]);
  const previewVersion = useRolePreviewStore((s) => s.v);
  const bars = useUnreadIndicators(scroller, readVersion + settingsVersion + previewVersion, groups);
  const progress = useMemberActionProgress(guildId, selected?.id);
  useVoiceCategories((s) => s.v);
  useVoiceStateStore((s) => optInList && s.v);
  useUserSetting(() => optInList && recentsDismissedAt(guildId));
  const suggested = suggestedChannels(guildId, selected?.id);
  const voice = voiceSection(guildId);
  const voiceTarget = useRef<HTMLDivElement>(null);
  const inVoice = !!voice?.groups.some(({ channels }) => channels.some(({ id }) => getVoiceStatesForChannel(id).length > 0));
  const voiceVisible = useOnScreen(scroller, voiceTarget, inVoice);
  if (guild == null) return <nav className="guilds-sidebar" aria-label="Channels" />;
  const notice = channelNotice(guildId);
  const community = guild.features.includes("COMMUNITY");
  const renderGroup = (group: SidebarGroup) => <ChannelGroup key={group.pinned ? "pinned" : group.category?.id ?? "uncategorized"}
    guild={guild} group={group} listing={listing} selectedRow={selectedRow} selectedVoice={selectedVoice} />;
  const showVoice = !bars.bottomMentions && inVoice && !voiceVisible;
  return <nav className="guilds-sidebar" aria-label={t("nj5gAZ", { guildName: guild.name })}
    onContextMenu={(event) => openContextMenu(event, (close) => <ChannelListMenu guild={guild} onClose={close} />)}>
    <GuildHeader guild={guild} open={menuGuild === guildId} setOpen={(open) => setMenuGuild(open ? guildId : null)} plain={!!notice} />
    <SidebarNotice key={`notice-${guildId}`} guild={guild} notice={notice} />
    <span key={guildId} id={`pin-status-${guildId}`} className="hiddenVisually" role="status" />
    <div className="guilds-listWrapper"><UnreadBar target={bars.top} community={community} mentionCount={bars.topMentions} /><Scroller type="thin" fade ref={scroller} className="gcl_scroller guilds-channelScroller" role="tree" onKeyDown={(e) => moveRowFocus(e, scroller.current)}><ul {...drag} aria-label={t("OGiMXJ")}>
    {guild.features.includes("HUB") && <HubSidebarHeader guild={guild} />}
    {progress?.steps.length ? <GuideProgress guildId={guildId} actions={progress} />
      : guild.premium_progress_bar_enabled && boostGoal(guild) > 0 && <Part name="server.boostGoal"><BoostProgress guild={guild} alone={false} /></Part>}
    <GuildSpaceRow guild={guild} listing={listing} />
    {showGuide && <GuildPageRow guildId={guildId} page="@home" />}
    <EventsRow key={`events-${guildId}`} guildId={guildId} />
    {showBrowser && <GuildPageRow guildId={guildId} page={guild.features.includes("GUILD_ONBOARDING_HAS_PROMPTS") ? "customize-community" : "channel-browser"} />}
    {showMembers && <MembersRow guildId={guildId} />}
    {showBoosts && <GuildPageRow guildId={guildId} page="boosts" />}
    {official && <GuildPageRow guildId={guildId} page="official-messages" />}
    <Part name="server.shop"><ServerShopRow guild={guild} /></Part>
    {guild.features.includes("SOCIAL_LAYER_STOREFRONT") && <Part name="server.shop"><GameShopRow guildId={guildId} /></Part>}
    <GuildProjects key={guildId} guildId={guildId} />
    {groups[0]?.pinned && renderGroup(groups[0])}
    {suggested.length > 0 && <div role="group" aria-label={t("gKcrqM")}>
      <SuggestedHeader guildId={guildId} />
      {suggested.map((channel) => <ChannelRow key={channel.id} suggested channel={channel} guild={guild} rooms={listing.get(channel.id)} />)}
      <li className="gcl_sectionDivider" role="separator" />
    </div>}
    {(groups[0]?.pinned ? groups.slice(1) : groups).map(renderGroup)}
    {voice && <div ref={voiceTarget}><VoiceChannelSection guild={guild} section={voice} /></div>}
    </ul></Scroller>{showVoice && voice
      ? <div className="guilds-unreadAnchor guilds-bottomUnread"><div className="ubar_pillContainer"><InVoiceBar section={voice} onClick={() => voiceTarget.current?.scrollIntoView({ block: "center", behavior: "smooth" })} /></div></div>
      : <UnreadBar target={bars.bottom} bottom community={community} mentionCount={bars.bottomMentions} />}</div></nav>;
}
