import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { create } from "zustand";
import { Anchor, Avatar, Badge, MenuPositionContext, Modal, Scroller, Spinner, Tooltip, cx, useEscapeLayer, type MenuPosition } from "@/components/common";
import { ChannelType, type Guild } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx, type MessageKey, type TagHandler } from "@/i18n";
import { AppsIcon, ChatArrowRightIcon, LinkIcon, LockIcon, MagicDoorIcon, MagnifyingGlassIcon, NitroWheelIcon, QuestsIcon, SettingsIcon, ShopIcon, ThreadIcon, UnknownGameIcon } from "@/icons";
import { resolveKeybind, shortcutFromEvent, useKeybinds } from "@/keybinds";
import { channelPath, getRoute, navigate, onRouteChange, routeGuildId, useRoute } from "@/router";
import { dismissTabPicker, switchToOpenChannelTab, useChannelTabs } from "@/router/channelTabs";
import {
  getChannelUnreadState, getCurrentUserId, getGuildUnreadState, getStatus, getUser, getOnlineDevice, useChannelMessages,
  useChannelStore, useDraftStore, useGuildStore, useMemberStore, usePresenceStore, useReadStateStore, useRelationshipStore,
  useUserGuildSettingsStore, useUserStore, useVoiceStateStore, useVoiceStatesForChannel,
} from "@/stores";
import { openPrivateChannel } from "@/stores/actions";
import { useCachedGameVersion } from "@/stores/actions/statusGames";
import { useVoiceSessionId } from "@/stores/actions/voiceStatus";
import { on } from "@/stores/dispatcher";
import { useRolePreviewStore } from "@/stores/rolePreview";
import { useStageStore } from "@/stores/stage";
import { readJSON, writeJSON } from "@/stores/core";
import { assetURL, channelIconURL, guildIconURL, userAvatarURL, userTag } from "@/utils";
import { openVoiceChat } from "@/views/audio/callShortcuts";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { voiceJoinRequest } from "@/views/audio/voiceTargets";
import { GamePlatforms } from "@/views/gameProfile/GamePlatforms";
import { openGameProfile } from "@/views/gameProfile/open";
import { ChannelIcon } from "@/views/guilds/ChannelIcon";
import { channelTypeName } from "@/views/guilds/channelNames";
import { guildAcronym } from "@/views/guilds/ordering";
import { ChannelContextMenu, GuildContextMenu } from "@/views/menus";
import { UserContextMenu } from "@/views/profile";
import { useGamePickerSearch } from "@/views/profile/boardGameSearch";
import { boardGameAsset } from "@/views/profile/boardMedia";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { recordSwitcherVisit, useSwitcherHistory } from "./switcherHistory";
import { switcherGame, switcherGameQuery, switcherIndex, switcherResults, type SwitcherItem } from "./switcherResults";
import { createSwitcherDM, isTabResult, openSwitcherTab } from "./switcherTabs";
import "./switcher.css";

const useSwitcher = create<{ open: boolean }>(() => ({ open: false }));
export function openQuickSwitcher() {
  if (useChannelTabs.getState().picker) dismissTabPicker();
  useSwitcher.setState({ open: true });
}
const closeQuickSwitcher = () => useSwitcher.setState({ open: false });
on(["LOGOUT", "READY", "AUTH_SESSION_CHANGE"], closeQuickSwitcher);
const tutorialArrows = ["43a0c71f5cc76261.svg", "6c67a101e81dc0ad.svg"];
const helpArticle = "https://support.discord.com/hc/en-us/articles/115000070311";

export function QuickSwitcherHost() {
  const open = useSwitcher((s) => s.open);
  const account = useUserStore((s) => s.currentUserId);
  useEffect(() => {
    recordSwitcherVisit(getRoute());
    return onRouteChange((route) => {
      if (useSwitcher.getState().open) closeQuickSwitcher();
      recordSwitcherVisit(route);
    });
  }, [account]);
  return open && account ? <QuickSwitcher key={account} onClose={closeQuickSwitcher} /> : null;
}

function GuildIcon({ guild }: { guild: Guild }) {
  const src = guildIconURL(guild, 64);
  return src ? <img className="qs-guild" src={src} alt="" /> : <span className="qs-guild">{guildAcronym(guild.name).slice(0, 4)}</span>;
}

function PrivateAvatar({ item }: { item: Extract<SwitcherItem, { kind: "user" | "group" }> }) {
  const status = usePresenceStore(() => {
    if (item.kind === "user") return getStatus(item.id);
    for (const id of item.recipients) if (getStatus(id) === "online") return "online";
    return null;
  });
  return <Avatar size={32} src={item.kind === "user" ? userAvatarURL(item.user, false, 64) : channelIconURL(item.channel, 64)}
    status={status === "invisible" ? "offline" : status} device={item.kind === "user" ? getOnlineDevice(item.id) : undefined} aria-hidden />;
}

function VoiceParticipants({ channelId, limit }: { channelId: string; limit: number }) {
  const states = useVoiceStatesForChannel(channelId);
  const hidden = useStreamerMode(hidePersonalInformation);
  const tabs = useChannelTabs((s) => s.treatment !== 0);
  if (!states.length || (tabs && hidden)) return null;
  return <div className="qs-participants" aria-hidden>{states.slice(0, limit).map(({ user_id }) => {
    const user = getUser(user_id);
    return user && <Avatar key={user.id} src={userAvatarURL(user, false, 32)} size={20} />;
  })}</div>;
}

const actionIcons = {
  settings: SettingsIcon, shop: ShopIcon, nitro: NitroWheelIcon, quests: QuestsIcon, apps: AppsIcon, invite: MagicDoorIcon,
  orbsShop: ShopIcon, orbsQuests: QuestsIcon, message: ChatArrowRightIcon, link: LinkIcon, locked: LockIcon,
};

export function ResultRow({ item, selected, id, onHover, onPick, onMenu, join }: {
  item: SwitcherItem; selected: boolean; id: string; onHover(): void; onPick(trusted: boolean): void;
  onMenu?(at: MenuPosition): void; join?: boolean;
}) {
  const { name, channel } = item;
  const picker = !onMenu;
  const row = {
    id, role: "option", "aria-selected": selected, onMouseMove: onHover,
    onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
    onClick: (e: React.MouseEvent) => onPick(e.isTrusted),
  };
  if (item.kind === "action") {
    const Icon = actionIcons[item.id];
    return <div {...row} className={cx("qs-result", selected && "qs-selected")} aria-disabled={!item.target}>
      <div className="qs-guild qs-glyph"><Icon size="sm" aria-hidden /></div>
      <div className="qs-text"><div className="qs-title"><span>{name}</span></div></div>
    </div>;
  }
  if (item.kind === "game") {
    const icon = boardGameAsset(item.id, item.game.media?.icon, 32);
    return <div {...row} className={cx("qs-result", selected && "qs-selected")}>
      {icon ? <img className="qs-guild" alt="" src={icon} loading="lazy" /> : <div className="qs-guild"><UnknownGameIcon size="custom" width={32} height={32} /></div>}
      <div className="qs-text">
        <div className="qs-title"><span>{name}</span></div>
        <div className="qs-subtitle">{t("9CHfCO")}</div>
      </div>
      <GamePlatforms available={item.game.platform_availability} preferRoblox />
    </div>;
  }
  const { unread, mentionCount, highImportanceMentionCount } = channel && !(picker && item.kind === "voice") ? getChannelUnreadState(channel.id) : item.kind === "guild"
    ? getGuildUnreadState(item.id) : { unread: false, mentionCount: 0, highImportanceMentionCount: 0 };
  const subtitle = item.kind === "user" ? userTag(item.user) : item.kind === "group" ? t("CxSA5N", { members: item.recipients.size + 1 })
    : item.kind === "guild" ? t("5qyruI") : item.subtitle;
  const action = join ? t(channel?.type === ChannelType.GUILD_STAGE_VOICE ? "7vb2cc" : "gpqgah") : null;
  const label = item.kind === "user" ? t(mentionCount ? "6b9UrR" : "GWYOAY", { name, id: subtitle, mentions: mentionCount })
    : item.kind === "group" ? t(mentionCount ? "LYdVfN" : "lLSbno", { name, mentions: mentionCount })
    : item.kind === "guild" ? t("WVq3Lr", { name })
    : t("Vw/da+", { name, type: channelTypeName(item.channel.type) ?? "", guild: item.guild.name });
  return (
    <div {...row} aria-label={action ? `${label}, ${action}` : label} aria-haspopup={onMenu && "menu"}
      className={cx("qs-result", selected && "qs-selected", (unread || mentionCount > 0) && "qs-unread")}
      onContextMenu={onMenu && ((e) => {
        e.preventDefault();
        e.stopPropagation();
        onMenu({ x: e.clientX, y: e.clientY });
      })}>
      {item.kind === "user" || item.kind === "group" ? <PrivateAvatar item={item} /> : <GuildIcon guild={item.guild} />}
      <div className="qs-text">
        <div className="qs-title">
          {(item.kind === "text" || item.kind === "voice") && (item.channel.type === ChannelType.MEDIA_THREAD
            ? <ThreadIcon size="xs" /> : <ChannelIcon channel={item.channel} guild={item.guild} />)}
          <span>{name}</span>
        </div>
        <div className="qs-subtitle">{subtitle}</div>
      </div>
      {item.kind === "voice" && <VoiceParticipants channelId={item.id} limit={picker ? 3 : 4} />}
      {mentionCount > 0 && <Badge count={mentionCount} lowImportance={highImportanceMentionCount === 0} />}
    </div>
  );
}

const noHistory: readonly string[] = [];

export function useSwitcherSource(query: string, gameVersion: number | "picker") {
  const history = useSwitcherHistory((s) => s.channels);
  const hidden = useStreamerMode(hidePersonalInformation);
  const tabs = useChannelTabs((s) => s.treatment !== 0);
  const preview = useRolePreviewStore((s) => s.v);
  const route = useRoute();
  const guildId = routeGuildId(route);
  const current = route.name === "channel" ? route.threadId ?? route.channelId : null;
  const parent = route.name === "channel" && route.threadId ? route.channelId : null;
  const guilds = useGuildStore((s) => s.v);
  const channels = useChannelStore((s) => s.v);
  const users = useUserStore((s) => s.v);
  const members = useMemberStore((s) => s.v);
  const relationships = useRelationshipStore((s) => s.v);
  const settings = useUserGuildSettingsStore((s) => s.v);
  const read = useReadStateStore((s) => s.v);
  const messages = useChannelMessages(/^@{1,2}$/.test(query.trim()) ? current : null);
  const hidePeople = tabs && hidden;
  const index = useMemo(() => switcherIndex({ hidePeople, picker: gameVersion === "picker" }),
    [guilds, channels, users, members, relationships, settings, current, read, gameVersion, preview, hidePeople]);
  return { index, history: hidden ? noHistory : history, hidden, current, guildId, parent, messages };
}

function useSwitcherSections(query: string) {
  const gameVersion = useCachedGameVersion();
  const { index, history, current, guildId, parent, messages } = useSwitcherSource(query, gameVersion);
  const drafts = useDraftStore((s) => s.v);
  const { games, loading, failed, retry } = useGamePickerSearch(switcherGameQuery(query), "profiles");
  const sections = useMemo(() => switcherResults(index, query, history, current, guildId, parent, games),
    [index, query, history, current, guildId, parent, drafts, messages, games]);
  return { sections, loading, failed, retry };
}

function useVoiceJoins(items: SwitcherItem[], chatOnly: boolean) {
  const session = useVoiceSessionId();
  const tabs = useChannelTabs((s) => s.treatment ? s.tabs : null);
  const active = useChannelTabs((s) => s.activeId);
  const call = useLiveVoice((s) => s.call);
  const voice = useVoiceStateStore((s) => s.v);
  const stages = useStageStore((s) => s.v);
  return useMemo(() => {
    if (chatOnly || !session) return;
    let joins: Map<string, NonNullable<ReturnType<typeof voiceJoinRequest>>> | undefined;
    for (const item of items) {
      if (item.kind !== "voice" || tabs?.some((tab) => tab.id !== active && tab.channelId === item.id)) continue;
      const request = voiceJoinRequest(item.id);
      if (request) (joins ??= new Map()).set(item.id, request);
    }
    return joins;
  }, [items, chatOnly, session, call, voice, stages, tabs, active]);
}

function ResultMenu({ item, onClose }: { item: SwitcherItem; onClose(): void }) {
  if (item.kind === "guild") return <GuildContextMenu guild={item.guild} onClose={onClose} />;
  if (item.kind === "user") return <UserContextMenu user={item.user} channelId={item.channel?.id} onClose={onClose} />;
  return item.channel ? <ChannelContextMenu channel={item.channel} onClose={onClose} /> : null;
}

function SwitcherTip({ id, onFilter }: { id: string; onFilter: (symbol: string) => void }) {
  function prefix(symbol: string, label: MessageKey): TagHandler {
    return (_, key) => <Tooltip key={key} text={t(label)}>
      <button type="button" className="qs-prefix" onClick={() => onFilter(symbol)}>{symbol}</button>
    </Tooltip>;
  }
  return <div className="qs-protip" id={id} onKeyDownCapture={dismissShortcut}><strong>{`${t("8tvIiN")}:`}</strong>{" "}
    {tx("BGHbLb", {
      userSymbolHook: prefix("@", "GQRCGn"), textChannelSymbolHook: prefix("#", "wrwhuZ"),
      voiceChannelSymbolHook: prefix("!", "jz+hJp"), guildSymbolHook: prefix("*", "WuwCWi"),
      gameProfileSymbolHook: prefix("$", "MfbDzS"), helpdeskArticle: helpArticle,
      $link: (text, key) => <Anchor key={key} href={helpArticle}>{text}</Anchor>,
    })}
  </div>;
}

export function resultId(item: SwitcherItem) {
  return `${item.kind}-${item.id}`;
}

function openDestination(item: SwitcherItem) {
  const account = getCurrentUserId();
  if (!account) return;
  if (item.kind === "action") {
    const { target } = item;
    if (target?.kind === "page") navigate(target.path, { direct: true });
    else if (target) {
      const session = useUserStore.getState().authSession;
      void import("@/markdown/openContentLink").then(({ openDestination }) => {
        if (useUserStore.getState().authSession === session) return openDestination(target, account);
      });
    }
  } else if (item.kind === "game") {
    const game = switcherGame(item.game);
    if (game) openGameProfile(item.id, { game });
  } else if (item.kind === "guild") navigate(channelPath(item.id, item.destination), { exact: true });
  else if (item.channel) navigate(channelPath(item.channel.guild_id ?? null, item.channel.id), { direct: true });
  else void openPrivateChannel(item.id, true, "Quickswitcher").catch(() => {
    if (getCurrentUserId() === account) showToast("Could not open this direct message.", { kind: "error" });
  });
}

export function useResultNavigation(items: SwitcherItem[], query: string) {
  const scroller = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [selection, setSelection] = useState<string>();
  const [menu, setMenu] = useState<{ id: string; at: MenuPosition }>();
  const active = selection == null ? 0 : Math.max(0, items.findIndex((item) => resultId(item) === selection));
  const selected = items[active];
  const optionId = selected ? `${listId}-${resultId(selected)}` : undefined;
  const menuItem = menu && selected && menu.id === resultId(selected) ? selected : undefined;
  useEffect(() => { if (menu && !menuItem) setMenu(undefined); }, [menu, menuItem]);
  useLayoutEffect(() => { if (scroller.current) scroller.current.scrollTop = 0; }, [query]);

  function showMenu(item: SwitcherItem, at: MenuPosition) {
    if (item.kind === "action" || item.kind === "game") return;
    const id = resultId(item);
    setSelection(id);
    setMenu({ id, at });
  }

  function move(e: KeyboardEvent<HTMLInputElement>) {
    const key = e.key.toLowerCase();
    const down = key === "arrowdown" || (e.ctrlKey && key === "n");
    const up = key === "arrowup" || (e.ctrlKey && key === "p");
    if (!down && !up && key !== "pageup" && key !== "pagedown") return;
    e.preventDefault();
    if (!items.length) return;
    const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? 0) / 50));
    const next = down || up ? (active + (down ? 1 : -1) + items.length) % items.length
      : Math.max(0, Math.min(items.length - 1, active + (key === "pageup" ? -page : page)));
    const id = resultId(items[next]);
    setSelection(id);
    if (next === 0 && scroller.current) scroller.current.scrollTop = 0;
    else document.getElementById(`${listId}-${id}`)?.scrollIntoView({ block: "nearest" });
  }

  const contextMenu = menu && menuItem && <MenuPositionContext.Provider value={menu.at}>
    <ResultMenu item={menuItem} onClose={() => setMenu(undefined)} />
  </MenuPositionContext.Provider>;
  return { scroller, listId, selected, optionId, setSelection, showMenu, move, contextMenu };
}

const tutorialKey = "seenQSTutorial";

function SwitcherTutorial({ ready }: { ready: boolean }) {
  const [seen] = useState(() => readJSON<unknown>(tutorialKey, false) === true);
  if (seen) return null;
  return <div className="qs-tutorial" data-ready={ready} role="note">
    {["left", "right"].map((side) => <div key={side} className={`qs-arrows qs-arrows-${side}`} aria-hidden>
      {tutorialArrows.map((file) => <img key={file} alt="" src={assetURL(file)} draggable={false} />)}
    </div>)}
    <div className="qs-tutorialSearch" aria-hidden={ready}>{t("Mp0IGK")}</div>
    <div className="qs-tutorialSelect" aria-hidden={!ready}>{t("3CbpwH")}</div>
  </div>;
}

function useSwitcherPick(items: SwitcherItem[], query: string, onClose: () => void) {
  const chatOnly = query.trimStart().startsWith("#");
  const joins = useVoiceJoins(items, chatOnly);

  function pick(item: SwitcherItem, trusted: boolean, newTab = false) {
    writeJSON(tutorialKey, true);
    if (item.kind === "action" && !item.target) return;
    if (useChannelTabs.getState().treatment !== 0) {
      if (newTab && item.kind !== "game" && item.id !== "settings" && item.id !== "orbsShop" && item.id !== "invite") {
        if (!isTabResult(item)) return;
        onClose();
        return openSwitcherTab(item, trusted);
      }
      if (item.channel && switchToOpenChannelTab(item.channel.id)) {
        onClose();
        return;
      }
      if (item.kind === "user" && !item.channel) {
        onClose();
        void createSwitcherDM(item.id, trusted, false);
        return;
      }
    }
    const join = item.kind === "voice" && joins?.get(item.id);
    if (join && (!trusted || document.hidden || !document.hasFocus())) return;
    onClose();
    if (chatOnly && item.kind === "voice") return openVoiceChat(item.channel);
    openDestination(item);
    if (join) joinVoiceShortcut(join);
  }

  return { joins, pick };
}

function dismissShortcut(e: KeyboardEvent) {
  if (e.nativeEvent.isComposing || e.defaultPrevented) return;
  const shortcut = shortcutFromEvent(e.nativeEvent);
  if ((shortcut && resolveKeybind(shortcut, false, useKeybinds.getState()) === "switcher")
    || ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "t")) {
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) closeQuickSwitcher();
  }
}

function QuickSwitcher({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const { sections, loading, failed, retry } = useSwitcherSections(query);
  const items = useMemo(() => sections.flatMap((section) => section.items), [sections]);
  const { joins, pick } = useSwitcherPick(items, query, onClose);
  const { scroller, listId, selected, optionId, setSelection, showMenu, move, contextMenu } = useResultNavigation(items, query);

  function search(value: string) {
    setQuery(value);
    setSelection(undefined);
  }
  useEffect(() => { input.current?.focus(); }, []);
  useEscapeLayer((event) => {
    if (!event.isComposing) {
      search("");
      input.current?.focus();
    }
  }, query.length > 0);

  function keyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.defaultPrevented) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (!selected || e.repeat) return;
      if (e.altKey) {
        const bounds = optionId && document.getElementById(optionId)?.getBoundingClientRect();
        if (bounds) showMenu(selected, { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 });
      } else pick(selected, e.isTrusted, e.metaKey || e.ctrlKey);
    } else move(e);
  }

  return (
    <Modal onClose={onClose} size="large" className="quickswitcher" aria-label={t("ZvKwYa")}>
      <div className="qs-inputWrapper" onKeyDownCapture={dismissShortcut}>
        <MagnifyingGlassIcon size="refresh_sm" />
        <input ref={input} className="qs-input" role="combobox" aria-label={t("ZvKwYa")} aria-expanded={items.length > 0}
          aria-autocomplete="list" aria-controls={listId} aria-activedescendant={optionId} aria-describedby={`${listId}-tip`}
          placeholder={t("VtvewW")} autoComplete="off" spellCheck={false} value={query} onChange={(e) => search(e.target.value)} onKeyDown={keyDown} />
      </div>
      <div className="qs-area" onKeyDownCapture={dismissShortcut}>
        <Scroller ref={scroller} className="qs-results" type="thin" role="listbox" tabIndex={-1} aria-label={t("Wef5Do")} id={listId} hidden={!items.length}>
          {sections.map(({ label, items: rows }) => <div key={label} role="group" aria-label={label} className="qs-section">
            <div className="qs-header" aria-hidden>{label}</div>
            {rows.map((item) => <ResultRow key={resultId(item)} item={item} id={`${listId}-${resultId(item)}`} selected={item === selected}
              join={item.kind === "voice" && !!joins?.has(item.id)} onMenu={(at) => showMenu(item, at)}
              onHover={() => { if (!contextMenu) setSelection(resultId(item)); }} onPick={(trusted) => pick(item, trusted)} />)}
          </div>)}
        </Scroller>
        {!items.length && <div className="qs-empty">
          {loading ? <Spinner /> : failed ? <>
            <div role="alert">{t("F8FvUy")}</div>
            <button type="button" className="qs-prefix" onClick={() => { input.current?.focus(); retry(); }}>{t("w3ND8L")}</button>
          </> : <><div>{t("bpbATE")}</div><Anchor href={helpArticle}>{t("4iPfEO")}</Anchor></>}
        </div>}
        <span className="qs-status" role="status">{loading ? t("gEp2SG") : t("xIWGxu", { count: items.length })}</span>
      </div>
      <SwitcherTip id={`${listId}-tip`} onFilter={(symbol) => {
        search(symbol + query.trimStart().replace(/^(@@|[@#!*$])/, ""));
        input.current?.focus();
      }} />
      <SwitcherTutorial ready={query.length > 0 && items.length > 0} />
      {contextMenu}
    </Modal>
  );
}
