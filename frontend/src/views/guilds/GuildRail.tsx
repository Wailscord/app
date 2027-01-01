import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Anchor, Badge, Button, Clickable, Popout, Scroller, Text, Tooltip, cx, openContextMenu } from "@/components/common";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { useHook } from "@/extensions/hooks";
import { Slot } from "@/extensions/Slot";
import { CheckmarkLargeIcon, CircleErrorIcon, CirclePlusIcon, ClydeIcon, CompassIcon, FolderIcon, HourglassIcon, PauseIcon, RetryIcon, XSmallIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { channelPath, guildLandingChannel, navigate, navigateToGuild, openDiscovery, routeGuildId, useRoute } from "@/router";
import { preventTabAutoscroll, switchToOpenChannelTab, tabClick, useChannelTabs } from "@/router/channelTabs";
import { GamesDiscoveryCoachmark, dismissGamesCoachmark, useGamesCoachmark } from "./GamesDiscoveryCoachmark";
import { getGuild, getGuildFolders, getGuildPositions, getGuildUnreadState, getUser, toggleFolder, useExpandedFoldersStore, useFolderExpanded, useGuildStore, useGuilds, useGuildUnread, useMentionCount, useReadStateStore, useSelectedGuildId, useUserGuildSettingsStore, useUserSettingsStore, useVoiceStateStore } from "@/stores";
import { getLocalVoiceState } from "@/stores/actions/voiceStatus";
import { toggleDiscodo } from "@/stores/discodo";
import { useCallMedia, useFolderMedia, useGuildMedia } from "@/stores/guildMedia";
import { useActiveCall } from "@/views/channelHeader/CallActions";
import { notificationPlacement } from "@/router/notifications";
import { useExperimentStore } from "@/stores/experiments";
import { openRegionBlocked } from "./regionBlocked";
import { NotificationEntry } from "@/views/inbox/center/NotificationEntry";
import { FavoriteRailItem, useFavoritesShown } from "@/views/favorites/FavoriteRailItem";
import { ProjectRail } from "@/views/conjure/ProjectRail";
import { CheckpointRail } from "@/views/checkpoint/Entry";
import { canWriteIncident, useIncident } from "@/stores/actions/guildIncidents";
import { loadApplicationGuilds, useScreeningStore, type ApplicationGuild, type ApplicationStatus } from "@/stores/actions/memberScreening";
import { useAccess } from "@/stores/channelAccess";
import { useRolePreview } from "@/stores/rolePreview";
import { usePrivateSidebar } from "@/stores/sidebar";
import { usePendingFriendCount } from "@/stores/startupFacts";
import { useUnseenOffers } from "@/views/nitroSubscription/offers";
import { useHomeIcon } from "@/views/settings/AppIcon";
import { appIconImage } from "@/views/settings/inAppIcons";
import { channelIconURL, guildIconURL, privateChannelName, userAvatarURL } from "@/utils";
import { ChannelContextMenu, GuildContextMenu } from "@/views/menus";
import { UserContextMenu } from "@/views/profile";
import { flattenRail, folderName, guildAcronym, orderRail, type RailNode } from "./ordering";
import { GuildTooltip, PrivateTooltip, mediaBadge, mediaLabel } from "./RailMedia";
import { GuildPill, RailIcon, folderStyle } from "./RailIcon";
import { ApplicationMenu } from "./ApplicationActions";
import { FolderMenu } from "./FolderMenu";
import { useRailDrag } from "./useRailDrag";
import { AddServerMenu, openServerModal } from "./ServerModal";
import { SlidingBar } from "./SlidingBar";
import { useUnreadIndicators } from "./useUnreadIndicators";
import "./rail.css";

function useRailSelection() {
  const guild = useSelectedGuildId();
  const route = useRoute();
  return route.name === "channel" && (route.inbox || route.favorites) ? null : guild;
}

function GuildItem({ guild }: { guild: Guild }) {
  const selected = useRailSelection() === guild.id;
  const { unread, mentionCount, highImportanceMentionCount } = useGuildUnread(guild.id);
  return <ServerButton guild={guild} selected={selected} unread={unread} mentionCount={mentionCount} lowImportance={highImportanceMentionCount === 0} />;
}

const applicationLabels = { STARTED: "fjHFC8", SUBMITTED: "9KFC98", REJECTED: "TQY/Rd", APPROVED: "WXHcq5", waiting: "qv5o56" } as const;

type ServerButtonProps = { selected: boolean } & (
  | { guild: Guild; application?: never; unread: boolean; mentionCount: number; lowImportance: boolean }
  | { guild: ApplicationGuild; application: ApplicationStatus; unread?: never; mentionCount?: never; lowImportance?: never }
);

function ServerButton({ guild, application, selected, unread, mentionCount = 0, lowImportance }: ServerButtonProps) {
  const [hovered, setHovered] = useState(false);
  const status = application && t(applicationLabels[application.state]);
  const preview = useRolePreview(guild.id);
  const { invites, permanent } = useIncident(application ? undefined : guild);
  const paused = useAccess(() => (permanent || invites > 0) && canWriteIncident(guild.id));
  const detail = preview ? t("5LwN89") : paused ? t("2n0/Fk") : status;
  const media = useGuildMedia(application ? undefined : guild.id);
  const name = status ? `${guild.name}, ${status}` : mentionCount > 0 ? t("/uzRss", { guildName: guild.name, mentions: mentionCount }) : unread ? t("lzqe42", { guildName: guild.name }) : guild.name;
  const label = mediaLabel(name, media);
  const blocked = !application && guild.geo_restricted ? guild : undefined;
  const badge = blocked ? <span className="rail-paused" aria-hidden>!</span> : application?.state === "REJECTED" ? <span className="rail-rejected"><XSmallIcon size="xs" /></span>
    : application?.state === "APPROVED" ? <span className="rail-approved"><CheckmarkLargeIcon size="xs" /></span>
    : paused && mentionCount === 0 ? <span className="rail-paused"><PauseIcon size="custom" width={10} height={10} /></span> : null;
  const acronym = guildAcronym(guild.name);
  const icon = guildIconURL(guild, 80, hovered, true);
  function openTab(event: MouseEvent) {
    if (application || useChannelTabs.getState().treatment === 0) return;
    const channelId = guildLandingChannel(guild.id);
    if (channelId) tabClick(event, channelPath(guild.id, channelId));
  }
  return (
    <div className="gli_listItem" data-rail-item={application ? undefined : guild.id} data-mentions={lowImportance ? 0 : mentionCount}>
      <GuildPill selected={selected} hovered={hovered} unread={unread} />
      <Tooltip text={application && !detail ? guild.name : <GuildTooltip guild={guild} paused={paused} preview={!!preview} status={status} />} position="right" spacing={12}>
        <div className="blobc_blobContainer" draggable={!application}>
          <RailIcon count={mentionCount} lowImportance={lowImportance} badge={badge} upperBadge={mediaBadge(media)}>
            <Clickable role="treeitem" id={`guildsnav___${guild.id}`} data-rail-id={guild.id} aria-selected={selected} aria-label={label} aria-description={paused ? detail : undefined}
              className={cx("gic_wrapper", selected && "gic_selected")}
              onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
              onMouseDown={application ? undefined : preventTabAutoscroll} onClickCapture={openTab} onAuxClick={openTab}
              onClick={() => blocked ? openRegionBlocked(blocked) : navigateToGuild(guild.id)}
              onContextMenu={(event) => openContextMenu(event, (close) => application
                ? <ApplicationMenu guildId={guild.id} close={close} />
                : <GuildContextMenu guild={guild} onClose={close} />)}>
              {icon != null ? <img src={icon} alt=" " className="gic_icon" /> : <div className="gic_childWrapper gic_childWrapperNoHoverBg gic_acronym" style={{ fontSize: [18, 18, 16, 16, 14, 12, 10][Math.min(acronym.length - 1, 6)] }}>{acronym}</div>}
            </Clickable>
          </RailIcon>
        </div>
      </Tooltip>
    </div>
  );
}

function FolderItem({ node }: { node: Extract<RailNode, { type: "folder" }> }) {
  const expanded = useFolderExpanded(node.id);
  const [hovered, setHovered] = useState(false);
  const selected = node.guildIds.includes(useRailSelection() ?? "");
  const counts = node.guildIds.map(getGuildUnreadState);
  const mentions = counts.reduce((n, r) => n + r.mentionCount, 0);
  const important = counts.some((r) => r.highImportanceMentionCount > 0);
  const guilds = node.guildIds.map(getGuild).filter((g): g is Guild => g != null);
  const media = useFolderMedia(node.guildIds);
  const name = folderName(node.name, guilds.map((g) => g.name)) || t("xV9hVh");
  return (
    <div className={cx("fold_folderGroup", expanded && "fold_isExpanded")} data-folder-key={`folder:${node.id}`} style={folderStyle(node.color)}>
      <span className="fold_folderGroupBackground" />
      <div className="gli_listItem" data-rail-item={`folder:${node.id}`} data-mentions={expanded || !important ? 0 : mentions}>
        {!expanded && <GuildPill selected={selected} hovered={hovered} unread={counts.some((r) => r.unread)} />}
        <Tooltip text={name} position="right" spacing={12}>
          <div className="fold_folderHeader rail-folderHeader" draggable>
            <Clickable className="fold_folderButton" role="treeitem" id={`guildsnav___folder:${node.id}`} data-rail-id={`folder:${node.id}`} aria-expanded={expanded} aria-owns={`folder-items-${node.id}`} aria-label={t("90/DwM", { folderName: name, mentions })}
              onClick={() => toggleFolder(node.id)} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
              onContextMenu={(event) => openContextMenu(event, (close) => <FolderMenu folder={node} onClose={close} />)}
              onKeyDown={(e) => { if ((e.key === "ArrowRight" && !expanded) || (e.key === "ArrowLeft" && expanded)) { e.preventDefault(); toggleFolder(node.id); } }}>
              <div className="fold_folderButtonInner"><div className="fold_folderButtonContent">
                <div className="fold_folderIconWrapper"><div className="fold_folderIcon"><FolderIcon size="sm" /></div></div>
                <div className="fold_folderPreviewWrapper"><div className="fold_folderPreview">{guilds.slice(0, 4).map((g) => <div key={g.id} className="fold_folderPreviewGuildIcon rail-miniGuild">{g.icon != null ? <img src={guildIconURL(g, 40, hovered)} alt=" " /> : guildAcronym(g.name)}</div>)}</div></div>
              </div></div>
              {!expanded && media.connected && <div className="blob_upperBadge">{mediaBadge(media)}</div>}
              {!expanded && mentions > 0 && <Badge className="rail-folderBadge" count={mentions} lowImportance={!important} />}
            </Clickable>
          </div>
        </Tooltip>
      </div>
      <div className="fold_folderGuildsList rail-folderGuilds" id={`folder-items-${node.id}`} role="group" aria-label={name} style={{ height: expanded ? guilds.length * 48 : 0 }} aria-hidden={!expanded} inert={!expanded}>
        {guilds.map((guild) => <GuildItem key={guild.id} guild={guild} />)}
      </div>
    </div>
  );
}

function ApplicationTip({ guildId }: { guildId: string | null }) {
  const [visible, setVisible] = useState<string>();
  useEffect(() => {
    if (!guildId) return;
    const timer = window.setTimeout(() => setVisible(guildId), 200);
    return () => window.clearTimeout(timer);
  }, [guildId]);
  const dismiss = () => useScreeningStore.setState({ coachmark: null });
  return <Popout shouldShow={!!guildId && visible === guildId} onRequestClose={dismiss} position="right" align="top" spacing={16}
    renderPopout={() => <div className="rail-applicationTip" role="status">
      <Text variant="heading-sm/medium">{t("0YV0YE")}</Text>
      <Text variant="body-xs/normal" color="text-muted">{t("0UQVDL")}</Text>
      <Button fullWidth size="small" onClick={dismiss}>{t("4r+amb")}</Button>
    </div>}>
    <div className="rail-tipAnchor" />
  </Popout>;
}

function useApplicationFolder(selected?: string) {
  const { requests, guilds, v, loading, error, coachmark } = useScreeningStore();
  const joined = useGuilds();
  const [expanded, setExpanded] = useState(!!selected);
  const entries = useMemo(() => Array.from(requests).filter(([id]) => !getGuild(id)), [requests, v, joined]);
  useEffect(() => {
    if (selected || coachmark) setExpanded(true);
    else if (!entries.length) setExpanded(false);
  }, [selected, coachmark, entries.length]);
  useEffect(() => {
    if ((expanded || selected) && !loading && !error && entries.some(([id]) => !guilds.has(id))) void loadApplicationGuilds();
  }, [expanded, selected, loading, error, entries, guilds]);
  const [hovered, setHovered] = useState(false);
  if (!entries.length) return null;
  const children = [];
  const visible = [];
  for (const [id, application] of entries) {
    const guild = guilds.get(id);
    if (!guild) continue;
    visible.push(id);
    children.push(<ServerButton key={id} guild={guild} selected={selected === id} application={application} />);
  }
  if (error && visible.length < entries.length) {
    visible.push("retry-applications");
    children.push(<RailButton key="retry" id="retry-applications" label={`${error} ${t("w3ND8L")}`} icon={<RetryIcon size="sm" />} onClick={() => void loadApplicationGuilds()} />);
  }
  const name = t("scsU+l");
  const folder = <div className={cx("fold_folderGroup", expanded && "fold_isExpanded")}>
    {coachmark && <ApplicationTip key={coachmark} guildId={coachmark} />}
    <span className="fold_folderGroupBackground" />
    <div className="gli_listItem">
      {!expanded && <GuildPill selected={!!selected} hovered={hovered} />}
      <Tooltip text={name} position="right" spacing={12}>
        <div className="fold_folderHeader fold_folderHeaderSmall rail-folderHeader">
          <Clickable role="treeitem" className="fold_folderButton rail-applicationButton" id="guildsnav___applications" data-rail-id="applications"
            aria-label={name} aria-expanded={expanded} aria-owns="application-items"
            onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
            onClick={() => setExpanded(!expanded)} onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              setExpanded(e.key === "ArrowRight");
            }}>
            <span className="rail-applicationIcon"><HourglassIcon size="sm" /></span>
          </Clickable>
        </div>
      </Tooltip>
    </div>
    <div id="application-items" role="group" aria-label={name} aria-busy={loading} inert={!expanded}
      className="fold_folderGuildsList rail-folderGuilds" style={{ height: expanded ? children.length * 48 : 0 }}>
      {children}
    </div>
  </div>;
  return { folder, visible: expanded ? visible : [] };
}

function UnreadDM({ channel }: { channel: Channel }) {
  const count = useMentionCount(channel.id);
  const [hovered, setHovered] = useState(false);
  const user = getUser(channel.recipients?.[0]?.id ?? channel.recipient_ids?.[0]);
  const name = privateChannelName(channel, (channel.recipients ?? []).map((u) => getUser(u.id) ?? u));
  const media = useCallMedia(channel.id);
  const call = useActiveCall(channel.id);
  const label = [t("hKarnZ", { name, mentions: count }), call && t(call.incoming ? "fk1/bX" : "NGg/fm")].filter(Boolean).join(", ");
  function contextMenu(event: MouseEvent) {
    if (channel.type === ChannelType.GROUP_DM && useChannelTabs.getState().treatment !== 0) {
      openContextMenu(event, close => <ChannelContextMenu channel={channel} onClose={close} />);
    } else if (user) {
      openContextMenu(event, close => <UserContextMenu user={user} channelId={channel.id} onClose={close} />);
    }
  }
  return <div className="gli_listItem" data-mentions={count}><GuildPill hovered={hovered} unread={count > 0} />
    <Tooltip text={<PrivateTooltip channelId={channel.id} name={name} />} position="right" spacing={12}><div className="gliw_listItemWrapper"><RailIcon count={count} rounded upperBadge={mediaBadge(media)}>
      <Clickable className="gic_wrapper" role="treeitem" aria-label={label} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
        onClick={() => { if (!switchToOpenChannelTab(channel.id)) navigate(channelPath(null, channel.id), { exact: true }); }} onContextMenu={contextMenu}>
        <img className="gic_icon" src={user != null ? userAvatarURL(user, false, 80) : channelIconURL(channel, 80)} alt=" " />
      </Clickable>
    </RailIcon></div></Tooltip>
  </div>;
}

function useDiscodo() {
  const clicks = useRef({ count: 0, last: 0 });
  const [secret, setSecret] = useState<string>();
  useEffect(() => {
    if (!secret) return;
    const timer = setTimeout(() => setSecret(undefined), 1000);
    return () => clearTimeout(timer);
  }, [secret]);
  function onHomeClick() {
    const now = Date.now();
    clicks.current = { count: now - clicks.current.last < 500 ? clicks.current.count + 1 : 1, last: now };
    if (clicks.current.count < 16) return;
    clicks.current.count = 0;
    setSecret(t(toggleDiscodo() ? "nkq1l+" : "Be8Q5E"));
  }
  return { secret, onHomeClick };
}

function UnavailableGuilds() {
  const count = useGuildStore((s) => {
    let missing = 0;
    for (const id of s.unavailable) if (!s.guilds.has(id)) missing++;
    return missing;
  });
  if (!count) return null;
  return <div className="gli_listItem"><Tooltip text={tx("TnH05/", { count })} position="right" spacing={12}>
    <Anchor href="https://discordstatus.com" className="railMedia-error wc-focus-ring" aria-label={t("MEpX+2", { count })}><CircleErrorIcon aria-hidden /></Anchor>
  </Tooltip></div>;
}

export function GuildRail() {
  const guilds = useGuilds();
  const settingsVersion = useUserSettingsStore((s) => s.v);
  const readVersion = useReadStateStore((s) => s.v);
  useUserGuildSettingsStore((s) => s.v);
  const drag = useRailDrag();
  const expandedVersion = useExpandedFoldersStore((s) => s.v);
  const nodes = useMemo(() => orderRail(guilds.map((g) => g.id), getGuildFolders(), getGuildPositions()), [guilds, settingsVersion]);
  const { channels: privateChannels, requests } = usePrivateSidebar();
  const messages = usePendingFriendCount() + requests.length, offers = useUnseenOffers();
  const scroller = useRef<HTMLDivElement>(null);
  const compass = useRef<HTMLDivElement>(null);
  const gamesTip = useGamesCoachmark();
  const indicators = useUnreadIndicators(scroller, readVersion + settingsVersion, expandedVersion);
  const route = useRoute();
  const applications = useApplicationFolder(route.name === "member-verification" ? route.guildId : undefined);
  const placement = useExperimentStore(notificationPlacement);
  const notifications = placement === "rail" || placement === "sidebar";
  const favorites = useFavoritesShown();
  const home = route.name !== "guild-discovery" && route.name !== "member-verification" && route.name !== "conjure" && !(route.name === "channel" && (route.inbox || route.favorites)) && routeGuildId(route) == null;
  const [hovered, setHovered] = useState(false);
  const icon = useHomeIcon();
  const homeIcon = useHook("guilds.homeIcon", icon ? <img className="gic_homeIcon" src={appIconImage(icon)} width={48} alt={t("N4YDao")} draggable={false} /> : <ClydeIcon width={24} height={24} size="custom" />);
  const unreadDMs = useMemo(() => privateChannels.filter((c) => (useReadStateStore.getState().states.get(c.id)?.mentionCount ?? 0) > 0), [privateChannels, readVersion]);
  const ownCall = useVoiceStateStore(() => getLocalVoiceState(null)?.channel_id);
  const callDM = ownCall ? privateChannels.find((c) => c.id === ownCall) : undefined;
  const { secret, onHomeClick } = useDiscodo();
  const homeLabel = secret ?? t("YUU0RF");
  function onKeyDown(event: KeyboardEvent) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const ids = flattenRail(nodes, useExpandedFoldersStore.getState().expanded, applications?.visible);
    if (notifications) ids.splice(1, 0, "notifications-inbox");
    const entries = scroller.current?.querySelectorAll<HTMLElement>("[data-project-rail], [data-rail-id=checkpoint-intro]");
    if (favorites) ids.splice(notifications ? 2 : 1, 0, "favorites");
    if (entries?.length) ids.splice(1 + Number(notifications) + Number(favorites), 0, ...Array.from(entries, el => el.id.slice("guildsnav___".length)));
    const current = (event.target as HTMLElement).closest<HTMLElement>("[data-rail-id]")?.dataset.railId ?? "home";
    const i = ids.indexOf(current);
    const next = event.key === "Home" ? 0 : event.key === "End" ? ids.length - 1 : Math.max(0, Math.min(ids.length - 1, i + (event.key === "ArrowDown" ? 1 : -1)));
    document.getElementById(`guildsnav___${ids[next]}`)?.focus();
  }
  return <nav className="gl_wrapper lay_guilds" aria-label={t("PjnF2t")}><RailUnreadIndicator target={indicators.top} /><div className="gl_tree" role="tree" aria-multiselectable={false} onKeyDown={onKeyDown}><Scroller type="none" ref={scroller} className="gl_scroller rail-stack">
    <div className="home_tutorialContainer" data-guilds-bar-home><div className="gli_listItem"><GuildPill selected={home} hovered={hovered} /><Tooltip text={homeLabel} labelChild={false} position="right" spacing={12}><div className="gliw_listItemWrapper"><RailIcon count={messages + offers}><Clickable id="guildsnav___home" data-rail-id="home" role="treeitem" aria-label={t("YUU0RF")} aria-selected={home} className={cx("gic_wrapper", home && "gic_selected")} onClick={() => { onHomeClick(); if (offers && !messages) navigate("/store"); else navigateToGuild(null); }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}><div className="gic_childWrapper gic_childWrapperNoHoverBg">{homeIcon}</div></Clickable></RailIcon></div></Tooltip></div></div>
    {notifications && <NotificationEntry placement={placement} />}
    {favorites && <FavoriteRailItem />}
    <Slot name="guilds.top" props={{}} />
    <ProjectRail />
    <CheckpointRail />
    <div role="group" className="rail-stack" aria-label={t("YUU0RF")}>
      {callDM && <UnreadDM key={callDM.id} channel={callDM} />}
      {unreadDMs.map((c) => c === callDM ? null : <UnreadDM key={c.id} channel={c} />)}
    </div>
    <div className="gli_listItem"><div className="gsep_guildSeparator" /></div>
    {applications?.folder}
    <div role="group" aria-label={t("7hB4kg")} className="rail-stack" {...drag}>{nodes.map((node) => {
      if (node.type === "folder") return <FolderItem key={`f${node.id}`} node={node} />;
      const guild = getGuild(node.id);
      return guild == null ? null : <GuildItem key={node.id} guild={guild} />;
    })}</div>
    <UnavailableGuilds />
    <RailButton id="create-join-button" label={t("l5WIbf")} onClick={() => openServerModal()} onContextMenu={(event) => openContextMenu(event, (close) => <AddServerMenu onClose={close} />)} icon={<CirclePlusIcon size="refresh_sm" />} />
    <RailButton ref={compass} id="guild-discover-button" label={t("4nEZLk")} selected={route.name === "guild-discovery"} icon={<CompassIcon size="refresh_sm" />}
      onClick={() => { if (gamesTip) dismissGamesCoachmark(); openDiscovery(); }} />
  </Scroller></div>
    {gamesTip && <GamesDiscoveryCoachmark button={compass} scroller={scroller} />}
    <RailUnreadIndicator target={indicators.bottom} bottom />
  </nav>;
}

function RailUnreadIndicator({ target, bottom = false }: { target: HTMLElement | null; bottom?: boolean }) {
  return <div className={bottom ? "gl_unreadMentionsIndicatorBottom" : "gl_unreadMentionsIndicatorTop"}>
    <SlidingBar target={target} bottom={bottom} className="gl_unreadMentionsBar ubar_bar ubar_mention ubar_active" label={t("8zH0LJ")}>{() => <span className="ubar_text">{t("y2b7CA")}</span>}</SlidingBar>
  </div>;
}

function RailButton({ id, label, icon, selected, onClick, onContextMenu, ref }: {
  id: string; label: string; icon: React.ReactNode; selected?: boolean; onClick: () => void; onContextMenu?: React.MouseEventHandler; ref?: React.Ref<HTMLDivElement>;
}) {
  return <div ref={ref} className="gli_listItem" onContextMenu={onContextMenu}><Tooltip text={label} position="right" spacing={12}><div className="gliw_listItemWrapper"><RailIcon><Clickable id={`guildsnav___${id}`} data-rail-id={id} role="treeitem" aria-label={label} aria-selected={selected} className={cx("circ_circleIconButton", selected && "circ_selected")} onClick={onClick}>{icon}</Clickable></RailIcon></div></Tooltip></div>;
}
