import { Fragment, memo, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { ContextMenu, Popout, Scroller, Tooltip, cx, openContextMenu } from "@/components/common";
import { ChannelType, RelationshipType, type Channel } from "@/discord/types";
import { Part } from "@/extensions/Part";
import { useHook } from "@/extensions/hooks";
import { Slot } from "@/extensions/Slot";
import { showToast } from "@/extensions/registry";
import { AtIcon, DenyIcon, EyeSlashIcon, InventoryIcon, MoreHorizontalIcon, PinIcon, PlusMediumIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { channelPath, navigate, useRoute } from "@/router";
import { animateEmoji, getChannel, isChannelMuted, isPinned, isSystemDM, setting, useIsIgnored, useMentionCount, useRelationship, useStatus, useUser, useUserGuildSettingsStore, useUserSetting } from "@/stores";
import { useHasLibrary } from "@/stores/library";
import { closePrivateChannel } from "@/stores/actions";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { usePrivateSidebar } from "@/stores/sidebar";
import { displayName } from "@/utils";
import { openQuickSwitcher } from "@/screens/AppShell/QuickSwitcher";
import { useActiveCall } from "@/views/channelHeader/CallActions";
import { ChannelContextMenu } from "@/views/menus";
import { groupDMName, openGroupDMModal } from "@/views/menus/groupDM";
import { UserContextMenu } from "@/views/profile";
import { InactiveGroupsModal } from "./InactiveGroupsModal";
import { NewDMModal } from "./NewDMModal";
import { QuestHomeEntrypoint } from "@/views/quests/QuestHomeEntrypoint";
import { FamilyCenterEntrypoint } from "@/views/familyCenter/FamilyCenterEntrypoint";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { isChangelogDM } from "@/stores/changelog";
import { DMActivity, DMCallDuration } from "./DMActivity";
import { DMAvatar } from "./DMAvatar";
import { DMIdentity, DMNameplate, useDMNameplateEligible, watchFocus } from "./DMIdentity";
import { DirectWave } from "./DirectWave";
import { dmRecipientIds } from "./dmRecipients";
import { privateTabLink } from "./privateTabLink";
import { FriendsTab, NitroTab, ShopTab, SidebarTab } from "./SidebarTab";
import "./private.css";

const statusLabels = { online: "WbGtnH", idle: "qWbtVU", dnd: "jaNpQH", offline: "Vv0abJ", invisible: "bg24HO" } as const;

function RowMenu({ open, children }: { open(value: boolean): void; children: ReactNode }) {
  useLayoutEffect(() => {
    open(true);
    return () => open(false);
  }, [open]);
  return children;
}

const DMRow = memo(function DMRow({ channel, selected, animate, emojis }: {
  channel: Channel; selected: boolean; animate: boolean; emojis: boolean;
}) {
  const group = channel.type === ChannelType.GROUP_DM;
  const id = group ? undefined : channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id;
  const user = useUser(id) ?? (group ? undefined : channel.recipients?.[0]);
  const official = isSystemDM(channel);
  const relation = useRelationship(id ?? "");
  const ignored = useIsIgnored(id ?? "") && !official;
  const blocked = !official && relation?.type === RelationshipType.BLOCKED;
  const pinned = useUserGuildSettingsStore(() => isPinned(channel));
  const muted = useUserGuildSettingsStore(() => isChannelMuted(null, channel.id));
  const unread = useMentionCount(channel.id) > 0;
  const status = useStatus(id ?? "");
  const call = useActiveCall(channel.id);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [menu, setMenu] = useState(false);
  const active = selected || hovered || menu;
  const dimmed = (muted || ignored || blocked) && !(selected || hovered);
  const plated = useDMNameplateEligible(user, active);
  const name = group ? groupDMName(channel) : displayName(user, null, relation);
  const count = group ? t("CxSA5N", { members: dmRecipientIds(channel).size + 1 }) : null;
  const Indicator = blocked ? DenyIcon : ignored ? EyeSlashIcon : pinned ? PinIcon : null;
  const label = [
    blocked ? t("dByf4y") : ignored ? t("mMCUM9") : null,
    t(group ? unread ? "fxxUo/" : "lts3Ld" : unread ? "F2MZsu" : "fYqXVY", { channelName: name }),
    count,
    call ? t(call.incoming ? "fk1/bX" : "NGg/fm") : null,
    pinned ? t("cCPjSK") : null,
    muted ? t("C4zCMb") : id && !official && !ignored && !blocked ? t(statusLabels[status]) : null,
  ].filter(Boolean).join(", ");

  function showMenu(event: MouseEvent) {
    if (!user && !group) return;
    openContextMenu(event, (close) => <RowMenu open={setMenu}>
      {user ? <UserContextMenu user={user} channelId={channel.id} onClose={close} /> : <ChannelContextMenu channel={channel} onClose={close} />}
    </RowMenu>);
  }

  function closeDM() {
    if (group) return openGroupDMModal(channel.id, "leave");
    void closePrivateChannel(channel.id).catch(() => showToast(t("ndXVI5"), { kind: "error" }));
  }
  const close = <button type="button" className={cx("dm_closeButton", plated && "dm_closeButtonPlated")} aria-label={t(group ? "26C4oi" : "jsvgc3")} onClick={closeDM}>
    <div className={cx("dm_innerCloseButton", plated && "dm_innerCloseButtonPlated")}>
      <XSmallIcon size="sm" className={cx("dm_closeIcon", plated && "dm_closeIconPlated")} />
    </div>
  </button>;
  return <li className="dm_channel dm_dm" data-user-id={user?.id} onContextMenu={showMenu}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocus={() => setFocused(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
    {unread && <div className={cx("dm_unreadPill", dimmed && "dm_muted")} />}
    <div className={cx("dm_interactive", (selected || menu) && "dm_interactiveSelected")}>
      <DMNameplate user={user} active={plated} animate={animate} />
      <a className="dm_link" href={channelPath(null, channel.id)} aria-current={selected ? "page" : undefined} aria-label={label} {...privateTabLink}
        onClick={(event) => { if (!event.metaKey && !event.ctrlKey) { event.preventDefault(); navigate(channelPath(null, channel.id)); } }}>
        <div className={cx("dmtext_layout", dimmed && "dmtext_muted", unread && !dimmed && "dmtext_highlighted")}>
          <div className="dmtext_avatar"><DMAvatar user={user} channel={channel} active={animate && (active || focused)} /></div>
          <div className="dmtext_content">
            <DMIdentity name={name} user={user} muted={dimmed} active={active} official={official} animate={animate} />
            <div className="dmtext_subText dm_subtext">
              {official ? t(isChangelogDM(channel) ? "FL5T01" : "NnY5lc") : group ? count :
                user && !blocked && !ignored && status !== "offline" && status !== "invisible" &&
                <DMActivity user={user} animate={animate && emojis && (hovered || focused || menu)} />}
            </div>
          </div>
        </div>
      </a>
      <div className={cx("dm_iconsContainer", plated && "dm_nameplated")}>
        <Slot name="dm.decorations" props={{ channel }} />
        {call?.message_id && <DMCallDuration channelId={channel.id} messageId={call.message_id} plated={plated} />}
        {Indicator && <Indicator size="xs" className="dm_favoriteIcon" aria-hidden />}
        {group || official || !user ? close : <DirectWave channel={channel} user={user} name={name} fallback={close} plated={plated} />}
      </div>
    </div>
  </li>;
});

function ConversationSearch() {
  const [cut, setCut] = useState(false);
  const label = t("LzcpeZ");
  return <Tooltip text={label} shouldShow={cut} delay={500}><button className="pc_searchBarComponent" onClick={openQuickSwitcher}
    onPointerEnter={({ currentTarget: button }) => setCut(button.scrollWidth > button.clientWidth)}>{label}</button></Tooltip>;
}

function useSections(channels: readonly Channel[]) {
  const base = useMemo(() => [{ id: "recent", channelIds: channels.map(({ id }) => id) }], [channels]);
  const sections = useHook("dms.sections", base);
  return useMemo(() => ({
    labeled: sections.filter(({ label, channelIds }) => label && channelIds.length > 0),
    rest: sections.flatMap(({ label, channelIds }) => label ? [] : channelIds),
  }), [sections]);
}

export function PrivateSidebar() {
  const focused = useSyncExternalStore(watchFocus, () => document.hasFocus(), () => false);
  const animate = !useReducedMotion() && focused;
  const emojis = useUserSetting(animateEmoji);
  const route = useRoute();
  const { channels, requests: { length: requests } } = usePrivateSidebar();
  const hasLibrary = useHasLibrary();
  const disableGamesTab = useUserSetting(() => setting("gameLibrary", "disableGamesTab") === true);
  const [creating, setCreating] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const selected = route.name === "channel" && route.guildId == null ? route.channelId : null;
  useLayoutEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const link = selected && root.querySelector('.dm_dm .dm_link[aria-current="page"]');
    if (link) link.scrollIntoView({ block: "nearest" });
    else root.scrollTop = 0;
  }, [selected]);
  const session = useUserStore(state => state.authSession);
  const generation = useLurkingStore(state => state.generation);
  const connected = useLurkingStore(state => state.connected);
  const [cleaning, setCleaning] = useState<{ session: typeof session; generation: number } | null>(null);
  const review = cleaning && session && connected && cleaning.session === session && cleaning.generation === generation;
  useLayoutEffect(() => { if (cleaning && !review) setCleaning(null); }, [cleaning, review]);
  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey ||
      !["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    const root = event.currentTarget;
    if (!root.contains(event.target as Node)) return;
    const links = root.querySelectorAll<HTMLAnchorElement>(".dm_link");
    const index = Array.prototype.indexOf.call(links, event.target);
    if (index < 0) return;
    event.preventDefault();
    const last = links.length - 1;
    const next = event.key === "Home" ? 0 : event.key === "End" ? last :
      event.key === "ArrowDown" ? Math.min(last, index + 1) : Math.max(0, index - 1);
    links[next].focus();
  }
  const home = route.name === "channel" && route.guildId == null && route.channelId == null;
  const { labeled, rest } = useSections(channels);
  const row = (id: string) => {
    const channel = getChannel(id);
    return channel && <DMRow key={id} channel={channel} selected={selected === id} animate={animate} emojis={emojis} />;
  };
  return <nav className="pc_privateChannels" aria-label={t("ZH9aP4")}><div className="pc_searchBar"><ConversationSearch /></div><Scroller type="thin" fade className="private-scroller" ref={scroller} onKeyDown={keyboard}><ul aria-label={t("YUU0RF")}>
    <FriendsTab selected={home} />
    {hasLibrary && !disableGamesTab && <Part name="dms.library"><SidebarTab path="/library" label={t("cw57ar")} icon={InventoryIcon} selected={route.name === "library"} /></Part>}
    {(requests > 0 || route.name === "message-requests") && <SidebarTab path="/message-requests" label={t("e7GWjQ")} icon={AtIcon}
      selected={route.name === "message-requests"} count={requests} />}
    <Part name="dms.nitro"><NitroTab selected={route.name === "store"} /></Part>
    <Part name="dms.shop"><ShopTab selected={route.name === "shop"} /></Part>
    <Part name="dms.familyCenter"><FamilyCenterEntrypoint selected={route.name === "family-center"} /></Part>
    <Part name="dms.quests"><QuestHomeEntrypoint selected={route.name === "quest-home"} /></Part>
    <li><div className="pc_sectionDivider" /></li>
    {labeled.map(({ id, label, channelIds }) => <Fragment key={id}>
      <li className="pc_directMessagesHeader"><h2>{label}</h2></li>
      {channelIds.map(row)}
    </Fragment>)}
    <li className="pc_directMessagesHeader">
      <h2>{t("YUU0RF")}</h2>
      <div className="pc_headerActions">
        <Popout position="bottom" align="left" renderPopout={({ closePopout }) => <ContextMenu inline onClose={closePopout}
          aria-label={t("/QQnjy")} items={[{ type: "item", id: "clean-up-inactive-gdms", label: t("RQbtb8"),
            disabled: !session || !connected, action: () => setCleaning({ session, generation }) }]} />}>
          <button type="button" title={t("FCwJId")} aria-label={t("FCwJId")} aria-haspopup="menu" className="pc_moreButton">
            <MoreHorizontalIcon size="xs" />
          </button>
        </Popout>
        <Tooltip text={t("bA875g")}><button type="button" aria-label={t("bA875g")} onClick={() => setCreating(true)}>
          <PlusMediumIcon size="xs" />
        </button></Tooltip>
      </div>
    </li>
    {rest.map(row)}
  </ul></Scroller>
    {creating && <NewDMModal location="DM List" onClose={() => setCreating(false)} />}
    {review && <InactiveGroupsModal onClose={() => setCleaning(null)} />}
  </nav>;
}
