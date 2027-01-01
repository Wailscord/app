import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent } from "react";
import { Browser } from "@wailsio/runtime";
import { ContextMenuHost, KeyboardDragHelp, Toasts } from "@/components/common";
import { ChannelType } from "@/discord/types";
import { Part } from "@/extensions/Part";
import { ExtensionOverlays } from "@/extensions/Slot";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { dispatchHeaderShortcut, dispatchHistoryShortcut, isTabBinding, isTabShortcut, isVoiceHold, resolveKeybind, navigationBinding, shortcutFromEvent, useKeybinds, type ShortcutAction, type TabBinding, type TabShortcut, type VoiceHoldAction, type ZoomAction } from "@/keybinds";
import { useChannelTabs } from "@/router/channelTabs";
import { runTabShortcut } from "./tabShortcuts";
import { usePhone } from "@/platform/phone";
import { usePanes } from "@/router/panes";
import { installSwipePanes } from "./swipePanes";
import { installSwipeSheets } from "./swipeSheets";
import { channelPath, getRoute, goInHistory, navigate, isFavoritesRoute, navigateToGuild, openAppDirectory, routeGuildId, syncChannelSelection, useRoute, type Route } from "@/router";
import { getChannel, getSelectedChannelId, getSelectedGuildId, isForumLike, isThread, isVoiceChannel, useChannel, useSelectedGuildStore, useUserStore } from "@/stores";
import { isUnavailable, useGuildStore } from "@/stores/guild";
import { FAVORITES, favoritesVisible } from "@/stores/favorites";
import { markChannelRead, subscribeChannel, subscribeToGuild } from "@/stores/actions";
import { bulkAck, unreadChannelIds, unreadFavoriteIds } from "@/stores/actions/channels";
import { runCallShortcut } from "@/views/audio/callShortcuts";
import { saveClip, useClipCapture } from "@/views/clips/capture";
import { joinVoiceShortcut } from "@/views/audio/GuildVoiceJoin";
import { voiceShortcut } from "@/views/audio/voiceTargets";
import { IncomingCalls, incomingCallShortcut } from "@/views/audio/IncomingCalls";
import { CallPicture } from "@/views/audio/CallPicture";
import { SuppressWarning } from "@/views/audio/SuppressWarning";
import { SpotifyListeners } from "@/views/profile/SpotifyListeners";
import { CallWindows } from "@/views/audio/detached/CallWindows";
import { MediaHosts } from "@/views/chat/mediaPip/MediaSlot";
import { holdTalkKey, pushToMute, toggleVoiceMute, useLiveVoice } from "@/views/audio/liveVoice";
import { InputNotice } from "@/views/audio/InputNotice";
import { setPushToTalk, toggleDeafen, useAudio } from "@/views/audio/media";
import { ChatView } from "@/views/chat";
import { TextSelectionHost } from "@/views/chat/message/TextSelection";
import { channelBarrier, useChannelBarrier } from "@/stores/channelAccess";
import { focusComposer, runComposerShortcut } from "@/views/composer/store";
import { setDraftTime, useScheduledMessages } from "@/stores/scheduledMessages";
import { ChannelGate, ServerOutage } from "@/views/chat/ChannelGate";
import { BreathingBreak } from "@/views/chat/safety/BreathingBreak";
import { InteractionModalHost } from "@/views/chat/accessories/InteractionModalHost";
import { ForumView } from "@/views/forum";
import { useFlagAge } from "@/views/forum/flagAge";
import { offerForums } from "@/views/forum/ForumExamples";
import { FriendsPage } from "@/views/friends";
import { FriendsDockProvider } from "@/views/friends/dock/DockPlacement";
import { FriendsDockPanel } from "@/views/friends/dock/FriendsEntry";
import { EmptyNotifications, NotificationPane } from "@/views/inbox/center/NotificationPane";
import { ApplicationLibrary } from "@/views/library";
import { useLibraryConnection } from "@/stores/library";
import { useMemberActivityPreference } from "@/stores/memberActivity";
import { AccountPanel, GuildRail, GuildSidebar, PrivateSidebar } from "@/views/guilds";
import { DiscoverySidebar } from "./DiscoveryHeader";
import { ApplicationPage, MemberScreening } from "@/views/guilds/MemberScreening";
import { ApprovalNotice } from "@/views/guilds/ApplicationActions";
import { EmptyFavorites } from "@/views/favorites/EmptyFavorites";
import { FavoritesSidebar } from "@/views/favorites/FavoritesSidebar";
import { NewDMModal } from "@/views/guilds/NewDMModal";
import { MemberSafety } from "@/views/guilds/review/MemberSafety";
import { CommunityPage } from "@/views/guilds/CommunityPage";
import { GuildOnboarding } from "@/views/guilds/GuildOnboarding";
import { CommunitySafetyPrompt } from "@/views/guilds/CommunitySafetyPrompt";
import { IncidentNotice } from "@/views/guilds/IncidentNotice";
import { ServerShopPage } from "@/views/serverShop";
import { GuildSpacePage } from "@/views/guildSpace";
import "@/views/chat/autoModRemoval";
import "@/views/nitroSubscription/nitroStartup";
import { OfficialMessages } from "@/views/guilds/OfficialMessages";
import { ProjectPage, ProjectNavigation } from "@/views/conjure/ProjectPage";
import { EmbeddedActivitiesHost, launchGuildWhiteboard } from "@/views/activities";
import { AppChannel } from "@/views/activities/AppChannel";
import { ThreadPanel } from "@/views/threads";
import { openWidgetBoost } from "@/views/guildSpace/boosts";
import { GuildBoostsPage } from "@/views/guildSpace/boosts/GuildBoostsPage";
import { openServerModal } from "@/views/guilds/ServerModal";
import { GameCommunityLurkerHost } from "@/views/gameProfile/communities/LurkerHost";
import { ModViewHost } from "@/views/guilds/modView/Host";
import { RolePreviewNotice } from "@/views/guilds/RolePreviewNotice";
import { ConsoleConnectionAuthorizationHost } from "@/views/connections/ConsoleConnectionAuthorization";
import { installGameRPCConsent } from "@/stores/actions/gameRPCConsent";
import { installQuestHeartbeats } from "@/stores/questHeartbeat";
import { watchSpotifyPlayer } from "@/stores/spotifyPlayer";
import { watchCertifiedDevices } from "@/views/audio/certifiedDevices";
import { installCallTray } from "@/views/audio/callTray";
import { pauseSpotifyInCalls } from "@/views/audio/spotifyPause";
import { installRPCAuthorizations } from "@/views/connections/RPCAuthorization";
import { copyText, openModal } from "@/views/menus/shared";
import { channelLink } from "@/stores/channelLinks";
import { openSettings, SettingsModalHost } from "@/views/settings";
import { adjustZoom, getCustomColors, getDarkSidebar, getEffectiveTheme, getPreset, subscribeAppearance } from "@/views/settings/prefs";
import { setStreamerMode, useStreamerMode } from "@/views/settings/streamerMode";
import { useUIState } from "@/views/uiState";
import { navigationTarget, serverOrder } from "./keybindNavigation";
import { countTabPress } from "./KeyboardExplainer";
import { KeyboardShortcuts } from "./KeyboardShortcuts";
import { QuestHome } from "./QuestHome";
import { ClipReminders } from "@/views/clips/ClipReminders";
import { QuestBar } from "@/views/quests/QuestBar";
import { FamilyCenterPage } from "@/views/familyCenter";
import { selectFamilyTab } from "@/stores/familyCenter";
import { useCurrentUser } from "@/stores/user";
import { useAccountSecurityGeneration } from "@/stores/accountSecurity";
import { AccountNotice } from "./AccountNotice";
import { CriticalNotice } from "./notices/accountNotices";
import { CheckoutRecoveryNotice, PromotionNotice } from "./notices/offerNotices";
import { MaintenanceNotice, MentionRaidNotice, ReturnNotice, StreamerModeNotice, SystemNotice } from "./notices/serviceNotices";
import { CallStatusNotice, LastCallNotice, SpotifyPausedNotice, VideoGuardNotice } from "./notices/voiceNotices";
import { watchStartupFacts } from "@/stores/startupFacts";
import { HubDirectory } from "@/views/studentHub/HubDirectory";
import { TutorialTips } from "@/views/tutorial/TutorialTips";
import { HubNicknamePrompt } from "@/views/studentHub/HubNickname";
import { RequiredActionHost, useVerificationRequired } from "@/views/authentication/RequiredAction";
import { useRolePreview } from "@/stores/rolePreview";
import { RestrictedHoursLayer } from "@/views/familyCenter/RestrictedHoursLayer";
import { QuickSwitcherHost, openQuickSwitcher } from "./QuickSwitcher";
import { StaticPage, VoiceChannelPage } from "./StaticPages";
import { TitleBar } from "./TitleBar";
import { ExtensionUpdateNotice } from "./ExtensionUpdateNotice";
import { UpdateNotice } from "./UpdateNotice";
import { useWindowTitle } from "./windowTitle";
import { goBack } from "./back";
import "./phone.css";
import "./shell.css";
import "./frame.css";
import { ParentalConsentWarningLayer } from "@/views/familyCenter/ParentalConsentWarning";
import { RecommendationSurvey } from "@/views/surveys/RecommendationSurvey";
import { UrgentMessage } from "./UrgentMessage";
import { SDKTools } from "@/views/sdkTools";
import { ThemeEditor } from "@/views/settings/CustomThemePanel";
import { useGameModeWatcher } from "@/stores/gameMode";
import { AppIconPreview } from "@/views/settings/AppIcon";
import { PartyHost } from "@/views/party/PartyHost";
import { useThemeEditor } from "@/views/settings/themeEditor";
import { TestModeNotice } from "@/views/sdkTools/TestModeNotice";
import { StoreCrash } from "./StoreCrash";
import { MessageLabels } from "@/views/chat/message/MessageLabels";

function shortcutChannel(route: Extract<Route, { name: "channel" }>, target: Element | null) {
  const { channelId, guildId, threadId } = route;
  if (!channelId || channelId !== getSelectedChannelId()) return;
  const owner = target?.closest<HTMLElement>("[data-composer-channel], [data-history-channel]")?.dataset;
  const focused = owner?.composerChannel ?? owner?.historyChannel;
  if (!focused || focused === channelId) return channelId;
  if (focused !== threadId) return;
  const thread = getChannel(threadId);
  if (thread && isThread(thread) && thread.parent_id === channelId && !channelBarrier(thread, guildId)) return threadId;
}

function readChannel(channelId: string, escape: boolean) {
  const state = useUIState.getState();
  if (escape && state.editing[channelId] != null) state.setEditing(channelId, undefined);
  else if (escape && state.replies[channelId] != null) state.setReply(channelId, undefined);
  else if (escape && useScheduledMessages.getState().drafts.has(channelId)) setDraftTime(channelId);
  else {
    markChannelRead(channelId);
    dispatchHistoryShortcut(channelId, "present");
    if (escape) focusComposer(channelId);
  }
}

function runShortcut(action: Exclude<ShortcutAction, VoiceHoldAction | "answerCall" | "switchVoice" | "saveClip" | "soundboardHold" | ZoomAction | TabShortcut>, shortcut: string, target: Element | null) {
  const route = getRoute();
  switch (action) {
    case "switcher": return openQuickSwitcher();
    case "appDirectory": return openAppDirectory(getSelectedGuildId());
    case "settings": return openSettings();
    case "shortcuts": return openModal((close) => <KeyboardShortcuts onClose={close} />);
    case "breathingBreak": return openModal((close) => <BreathingBreak onClose={close} />);
    case "createServer": return openServerModal();
    case "createGroup": return openModal((close) => <NewDMModal location="Keyboard Shortcut" onClose={close} />);
    case "mute": return toggleVoiceMute();
    case "deafen": return toggleDeafen();
    case "startCall": return dispatchHeaderShortcut(shortcut.includes("shift+") ? "startSilent" : "startCall");
    case "toggleVoiceMode": return setPushToTalk(!useAudio.getState().pushToTalk);
    case "soundboard": case "returnToVoice": case "disconnectVoice": case "toggleVoiceChat": case "toggleCamera": case "toggleScreen":
      return runCallShortcut(action);
    case "help": return void Browser.OpenURL("https://support.discord.com").catch((error: unknown) => showToast(String(error), { kind: "error" }));
    case "contextMenu": {
      if (!target || target === document.body) return;
      const rect = target.getBoundingClientRect();
      target.dispatchEvent(new MouseEvent("contextmenu", {
        bubbles: true, cancelable: true, view: window, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2,
      }));
      return;
    }
    case "jumpServer": {
      const id = serverOrder()[Number(shortcut.at(-1)) - 1];
      if (id === null && route.name === "channel" && route.guildId == null) navigate(channelPath(null));
      else if (id !== undefined) navigateToGuild(id);
      return;
    }
    case "toggleServer": {
      const last = useSelectedGuildStore.getState().lastGuildId;
      if (routeGuildId(route) || isFavoritesRoute(route)) navigateToGuild(null);
      else if (last === FAVORITES && favoritesVisible()) navigate(channelPath(FAVORITES));
      else if (last && serverOrder().includes(last)) navigateToGuild(last);
      return;
    }
    case "streamerMode": return setStreamerMode({ enabled: !useStreamerMode.getState().enabled });
    case "back": return goInHistory(-1);
    case "forward": return goInHistory(1);
    case "inbox":
    case "readTop":
    case "pins":
    case "members":
    case "search":
    case "searchChannel":
      return dispatchHeaderShortcut(action);
    case "readServer": {
      if (isFavoritesRoute(route)) {
        bulkAck(unreadFavoriteIds()).catch(() => showToast("Could not mark this server as read.", { kind: "error" }));
        return;
      }
      const guildId = routeGuildId(route);
      if (guildId != null) {
        bulkAck(unreadChannelIds(guildId)).catch(() => showToast("Could not mark this server as read.", { kind: "error" }));
      }
      return;
    }
    case "readChannel": case "pageUp": case "pageDown": case "firstUnread": case "copyChannel":
    case "emoji": case "gif": case "sticker": case "upload": case "createThread": case "recordVoice": {
      if (route.name !== "channel") return;
      const id = shortcutChannel(route, target);
      if (!id) return;
      if (action === "readChannel") return readChannel(id, shortcut === "esc");
      if (action === "copyChannel") {
        const link = channelLink(id, route.guildId);
        if (link) copyText(link, t("+5kSoW"));
        return;
      }
      if (action === "firstUnread" || action === "pageUp" || action === "pageDown") return dispatchHistoryShortcut(id, action);
      return runComposerShortcut(id, action);
    }
    default: {
      const path = navigationTarget(route, action);
      if (path != null) navigate(path, { exact: true });
    }
  }
}

function Notices() {
  const account = useUserStore((s) => s.currentUserId);
  const generation = useAccountSecurityGeneration();
  const guildId = routeGuildId(useRoute());
  const preview = useRolePreview(guildId);
  useEffect(watchStartupFacts, [generation]);
  useEffect(watchSpotifyPlayer, [generation]);
  const personal = <AccountNotice>{(rest) => <CheckoutRecoveryNotice><PromotionNotice><VideoGuardNotice>
    <StreamerModeNotice key={account}><MaintenanceNotice>{rest}</MaintenanceNotice></StreamerModeNotice>
  </VideoGuardNotice></PromotionNotice></CheckoutRecoveryNotice>}</AccountNotice>;
  const server = guildId && account ? <MentionRaidNotice key={`${guildId}:${account}:${generation}`} guildId={guildId} account={account}>
    <IncidentNotice guildId={guildId} account={account} fallback={<MemberScreening guildId={guildId} noticeFallback={personal} />} />
  </MentionRaidNotice> : personal;
  return <div className="lay_notices">
    {guildId && !preview && <CommunitySafetyPrompt key={`${guildId}:${account}`} guildId={guildId} />}
    <UpdateNotice />
    <ExtensionUpdateNotice />
    <CriticalNotice guildId={guildId}>
      {preview ? <RolePreviewNotice /> : <ReturnNotice><CallStatusNotice guildId={guildId}>
        <InputNotice key={generation}><SpotifyPausedNotice><SystemNotice><LastCallNotice>{server}</LastCallNotice></SystemNotice></SpotifyPausedNotice></InputNotice>
      </CallStatusNotice></ReturnNotice>}
    </CriticalNotice>
    <TestModeNotice />
  </div>;
}

function shortcutBlocked(action: ShortcutAction) {
  const dialog = action === "emoji" || action === "gif" || action === "sticker"
    ? '[role="dialog"]:not(.expressionPickerLayer [role="dialog"][data-composer-channel])'
    : action === "switcher" ? '[role="dialog"]:not([data-new-tab-picker])'
    : action === "inbox" ? '[role="dialog"]:not(.nci_popout)'
    : action === "soundboard" ? '[role="dialog"]:not(.voiceSoundboard)' : '[role="dialog"]';
  return document.querySelector(`${dialog}, [role="alertdialog"], [role="menu"]`) != null;
}

const editors = 'input, textarea, select, [contenteditable="true"], [role="textbox"]';

function listenForShortcutRelease(signal: AbortSignal) {
  type Pending = { code: string } & ({ request: NonNullable<ReturnType<typeof voiceShortcut>> } |
    { action: TabBinding; chord: string; account: string | null; bindings: ReturnType<typeof useKeybinds.getState> });
  let pending: Pending | undefined;
  function cancel() { pending = undefined; }
  window.addEventListener("keyup", (e) => {
    if (!pending || e.code !== pending.code) return;
    const saved = pending;
    cancel();
    if (e.defaultPrevented || !e.isTrusted || e.isComposing || document.hidden || !document.hasFocus() || shortcutBlocked("switchVoice")) return;
    if (e.target instanceof Element && e.target.closest(editors)) return;
    if ("request" in saved) joinVoiceShortcut(saved.request);
    else if (saved.bindings === useKeybinds.getState() && saved.account === useChannelTabs.getState().account) {
      runTabShortcut(saved.action, saved.chord);
    }
  }, { signal });
  window.addEventListener("blur", cancel, { signal });
  window.addEventListener("pointerdown", cancel, { capture: true, signal });
  document.addEventListener("visibilitychange", cancel, { signal });
  window.addEventListener("keydown", (e) => { if (!e.repeat) cancel(); }, { capture: true, signal });
  return (e: KeyboardEvent, shortcut: string, action?: TabBinding) => {
    if (!e.isTrusted || document.hidden || !document.hasFocus()) return;
    e.preventDefault();
    if (e.repeat) return;
    if (action) {
      pending = { code: e.code, action, chord: shortcut, account: useChannelTabs.getState().account, bindings: useKeybinds.getState() };
      return;
    }
    const request = voiceShortcut(shortcut);
    if (request) pending = { code: e.code, request };
  };
}

function holdVoiceShortcut(e: KeyboardEvent, action: VoiceHoldAction, shortcut: string, editable: boolean, target: Element | null) {
  if (!e.isTrusted || document.hidden || !document.hasFocus() || (editable && !target?.closest("[data-composer-channel]"))) return;
  if (action === "pushToMute") {
    if (e.repeat ? useLiveVoice.getState().muteHeld : pushToMute(e)) e.preventDefault();
  } else if (holdTalkKey(action, e, shortcut)) e.preventDefault();
}

function enableShellMotion(signal: AbortSignal) {
  const media = matchMedia("(prefers-reduced-motion: reduce)");
  const root = document.documentElement;
  function motion() { root.classList.toggle("full-motion", !media.matches); root.classList.toggle("reduce-motion", media.matches); }
  motion();
  root.classList.add("mouse-mode");
  media.addEventListener("change", motion, { signal });
  window.addEventListener("pointerdown", () => { root.classList.add("mouse-mode"); root.classList.remove("keyboard-mode"); }, { signal });
}

function listenForShellKeys(onKey: (event: KeyboardEvent) => void, signal: AbortSignal) {
  window.addEventListener("keydown", onKey, { signal });
  window.addEventListener("keydown", (e) => {
    if (!e.key.startsWith("Arrow") || !(e.altKey || e.ctrlKey || e.metaKey)) return;
    if (!(e.target instanceof Element) || !e.target.closest('[role="tree"]')) return;
    onKey(e);
    if (e.defaultPrevented) e.stopPropagation();
  }, { capture: true, signal });
}

function useTabAnnouncement() {
  const [announcement, announce] = useState("");
  useEffect(() => {
    if (!announcement) return;
    const clear = () => announce("");
    const timer = setTimeout(clear, 1500);
    const offPrivacy = useStreamerMode.subscribe(clear);
    const offTabs = useChannelTabs.subscribe(clear);
    return () => { clearTimeout(timer); offPrivacy(); offTabs(); };
  }, [announcement]);
  return [announcement, announce] as const;
}

function useShellKeys() {
  const [announcement, announce] = useTabAnnouncement();
  useEffect(() => {
    const controller = new AbortController();
    const root = document.documentElement;
    enableShellMotion(controller.signal);
    const onRelease = listenForShortcutRelease(controller.signal);
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented) return;
      const navigation = navigationBinding(e);
      if (e.key === "Tab" && !navigation) { root.classList.add("keyboard-mode"); root.classList.remove("mouse-mode"); countTabPress(e); }
      const tabCount = useChannelTabs.getState().tabs.length;
      const shortcut = navigation ?? shortcutFromEvent(e, tabCount > 0);
      const target = e.target instanceof Element ? e.target : null;
      if (shortcut == null) {
        if (target === document.body && e.key.length === 1 && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing &&
            !document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) {
          const id = getSelectedChannelId();
          if (id) focusComposer(id);
        }
        return;
      }
      const editable = target?.closest(editors) != null;
      const bindings = useKeybinds.getState();
      const action = resolveKeybind(shortcut, editable, bindings, tabCount);
      if (!action) return;
      if (action === "zoomIn" || action === "zoomOut" || action === "zoomReset") {
        e.preventDefault();
        return adjustZoom(action);
      }
      if (shortcutBlocked(action)) return;
      if ((action === "toggleCamera" || action === "toggleScreen" || action === "toggleVoiceMode") && (!e.isTrusted || !document.hasFocus())) return;
      if (action === "saveClip") {
        if (!e.isTrusted || document.hidden || !document.hasFocus() || useClipCapture.getState().phase !== "recording") return;
        e.preventDefault();
        if (!e.repeat) void saveClip();
        return;
      }
      if (action === "soundboardHold") {
        if (e.isTrusted && !e.repeat && !document.hidden && document.hasFocus() && (!editable || target?.closest("[data-composer-channel]")) &&
            runCallShortcut(action)) e.preventDefault();
        return;
      }
      if (action === "switchVoice") return onRelease(e, shortcut);
      if (isTabShortcut(action)) {
        if (!e.isTrusted || document.hidden || !document.hasFocus()) return;
        if (isTabBinding(action) && bindings.some((b) => b.shortcut === shortcut && b.action === action)) return onRelease(e, shortcut, action);
        if (!e.repeat || action === "nextTab" || action === "previousTab" || action.startsWith("moveTab")) {
          if (runTabShortcut(action, shortcut, announce)) e.preventDefault();
        }
        return;
      }
      if (action === "answerCall") {
        if (e.isTrusted && !e.repeat && document.hasFocus() && incomingCallShortcut("answer")) e.preventDefault();
        return;
      }
      if (isVoiceHold(action)) return holdVoiceShortcut(e, action, shortcut, editable, target);
      if (shortcut === "esc" && !e.repeat && incomingCallShortcut("decline")) {
        e.preventDefault();
        return;
      }
      if (e.key === "Escape" && target?.closest('input, select, [role="combobox"]')) return;
      if (action === "contextMenu" && editable) return;
      const paging = action === "pageUp" || action === "pageDown";
      if (paging && (target?.closest("[data-history-channel]") || (editable && !target?.closest("[data-composer-channel]")))) return;
      e.preventDefault();
      if (!e.repeat || paging || action.startsWith("next") || action.startsWith("previous")) runShortcut(action, shortcut, target);
    }
    listenForShellKeys(onKey, controller.signal);
    return () => controller.abort();
  }, []);
  return announcement;
}

function FamilyDestination({ route }: { route: Extract<Route, { name: "family-center" }> }) {
  const user = useCurrentUser();
  useLayoutEffect(() => selectFamilyTab(route.tab), [route.tab]);
  return <FamilyCenterPage location={route.tab === "settings" ? "settings" : "page"}
    connection={route.connectionAccount === user?.id ? route.connection : undefined} />;
}

function Page() {
  const route = useRoute();
  const channel = useChannel(route.name === "channel" ? route.channelId : null);
  const barrier = useChannelBarrier(channel, route.name === "channel" ? route.guildId : null);
  const channelId = channel?.id;
  const outage = useGuildStore(() => route.name === "channel" && route.guildId != null && isUnavailable(route.guildId));
  useLayoutEffect(() => {
    if (route.name === "conjure" && route.guildId) return subscribeToGuild(route.guildId);
    if (route.name === "member-safety" || route.name === "role-subscriptions" || route.name === "server-shop" || route.name === "community" || route.name === "onboarding" ||
      route.name === "guild-space" || route.name === "official-messages" || route.name === "boosts") return subscribeToGuild(route.guildId);
    if (route.name !== "channel") return;
    syncChannelSelection(route);
    if (route.guildId == null || barrier) return;
    if (channelId) subscribeChannel(route.guildId, channelId);
    else if (!route.channelId) subscribeToGuild(route.guildId);
  }, [route, barrier, channelId]);
  const guildId = channel?.guild_id;
  useEffect(() => { if (guildId) offerForums(guildId); }, [guildId, channelId]);
  useFlagAge(channel, () => { if (guildId) navigateToGuild(guildId); });
  if (route.name === "member-verification") return <ApplicationPage guildId={route.guildId} />;
  if (route.name === "member-safety") return <MemberSafety key={route.guildId} guildId={route.guildId} />;
  if (route.name === "conjure") return <ProjectPage route={route} />;
  if (route.name === "onboarding") return <GuildOnboarding key={route.guildId} route={route} />;
  if (route.name === "community") return <CommunityPage key={route.guildId} route={route} />;
  if (route.name === "boosts") return <GuildBoostsPage key={route.guildId} route={route} />;
  if (route.name === "official-messages") return <OfficialMessages key={route.guildId} guildId={route.guildId} />;
  if (route.name === "server-shop" || route.name === "role-subscriptions") return <ServerShopPage route={route} />;
  if (route.name === "guild-space") return <GuildSpacePage key={route.guildId} guildId={route.guildId}
    launchWhiteboard={() => launchGuildWhiteboard(route.guildId)} openWidgetBoost={(skuId) => openWidgetBoost(route.guildId, skuId)} />;
  if (route.name === "quest-home") return <QuestHome questId={route.questId} search={route.search} />;
  if (route.name === "library") return <ApplicationLibrary tab={route.tab} />;
  if (route.name === "family-center") return <FamilyDestination route={route} />;
  if (route.name === "store") return <StoreCrash><StaticPage name="store" search={route.search} /></StoreCrash>;
  if (route.name !== "channel") return <StaticPage name={route.name} search={route.name === "shop" ? route.search : undefined}
    collectionId={route.name === "shop" ? route.collectionId : undefined} itemSkuId={route.name === "shop" ? route.itemSkuId : undefined} />;
  if (outage) return <ServerOutage />;
  if (route.channelId && barrier) return <ChannelGate barrier={barrier} channel={channel} guildId={route.guildId} />;
  if (channel?.type === ChannelType.GUILD_APP) return <>
    {route.threadId ? <ThreadPanel parentChannelId={channel.id} threadId={route.threadId} />
      : <AppChannel key={`${channel.id}:${channel.application_id}`} channel={channel} />}
    <FriendsDockPanel />
  </>;
  if (channel != null && isForumLike(channel)) return <><ForumView key={channel.id} channel={channel} /><FriendsDockPanel /></>;
  if (channel?.type === ChannelType.GUILD_DIRECTORY) return <><HubDirectory channel={channel} /><FriendsDockPanel /></>;
  if (channel != null && isVoiceChannel(channel)) return <VoiceChannelPage channel={channel} />;
  if (route.channelId != null) return <ChatView channelId={route.channelId} guildId={route.guildId} />;
  if (route.inbox) return <EmptyNotifications />;
  if (route.favorites) return <EmptyFavorites />;
  if (route.guildId == null) return <FriendsPage />;
  return <StaticPage name="empty-guild" />;
}

const SIDEBAR_KEY = "wailscord-sidebar-width-2";
const SIDEBAR_WIDTH = 375;
const clampSidebar = (width: number) => Math.min(432, Math.max(264, width));

export default function AppShell() {
  useLibraryConnection();
  useMemberActivityPreference();
  const verificationRequired = useVerificationRequired();
  const route = useRoute();
  const guildId = routeGuildId(route);
  const application = route.name === "member-verification" || route.name === "onboarding" || route.name === "conjure" && !!route.pinned;
  const inbox = route.name === "channel" && route.inbox;
  const favorites = isFavoritesRoute(route);
  const hideAccount = useLiveVoice((s) => application && !s.call);
  const previewing = useThemeEditor((s) => !!(s.draft || s.preview));
  const darkSidebar = useSyncExternalStore(subscribeAppearance, () => !previewing && getEffectiveTheme() === "light" && getDarkSidebar() && !getPreset() && !getCustomColors());
  const [sidebarWidth, setSidebarWidth] = useState(() => clampSidebar(Number(localStorage.getItem(SIDEBAR_KEY)) || SIDEBAR_WIDTH));
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => { if (inbox) setCollapsed(false); }, [inbox]);
  const sidebar = useRef<HTMLDivElement>(null);
  const tabAnnouncement = useShellKeys();
  const activeTab = useChannelTabs((s) => s.activeId);
  useEffect(installGameRPCConsent, []);
  useEffect(installRPCAuthorizations, []);
  useEffect(installQuestHeartbeats, []);
  useEffect(pauseSpotifyInCalls, []);
  useEffect(installCallTray, []);
  useEffect(watchCertifiedDevices, []);
  useGameModeWatcher();
  useWindowTitle();
  useEffect(() => {
    window.wailscordBack = goBack;
    return () => { delete window.wailscordBack; };
  }, []);
  function resize(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    const start = e.clientX;
    const initial = sidebarWidth;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    function move(event: globalThis.PointerEvent) { setSidebarWidth(clampSidebar(initial + event.clientX - start)); }
    function stop() { target.removeEventListener("pointermove", move); target.removeEventListener("pointerup", stop); }
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", stop, { once: true });
  }
  useEffect(() => {
    if (sidebarWidth === SIDEBAR_WIDTH) localStorage.removeItem(SIDEBAR_KEY);
    else localStorage.setItem(SIDEBAR_KEY, String(sidebarWidth));
  }, [sidebarWidth]);
  const phone = usePhone();
  const pane = usePanes((s) => phone ? s.pane : undefined);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => phone && content.current ? installSwipePanes(content.current) : undefined, [phone]);
  useEffect(() => phone ? installSwipeSheets() : undefined, [phone]);
  const compact = !phone && (collapsed || application);
  const style = { "--custom-guild-sidebar-width": `${compact ? 76 : sidebarWidth}px`, "--custom-app-panels-height": "58px" } as CSSProperties;
  return <div className="root_app" style={style}><RestrictedHoursLayer><div className="root_layers"><IncomingCalls><div className="shell-layer baseLayer" inert={verificationRequired}><div className="lay_container"><div className="lay_base">
    {activeTab && <span className="hiddenVisually" aria-live="polite" aria-atomic>{tabAnnouncement}</span>}
    <FriendsDockProvider>
    <TitleBar /><Notices /><div className="lay_content" data-pane={pane} ref={content}><div inert={pane === "page"} className={`lay_sidebar${darkSidebar ? " theme-dark images-dark" : ""}${hideAccount ? " lay_channelListHidden" : ""}`} ref={sidebar} data-collapsed={compact}>
      <GuildRail />
      {!application && <div className="lay_sidebarList lay_sidebarListRounded">{inbox ? <NotificationPane sidebar />
        : route.name === "guild-discovery" ? <DiscoverySidebar /> : route.name === "conjure" && !guildId ? <ProjectNavigation projectId={route.projectId} />
        : favorites ? <FavoritesSidebar /> : guildId == null ? <PrivateSidebar /> : <GuildSidebar guildId={guildId} />}</div>}
      {!hideAccount && <section className="lay_panels" aria-label={t("vTl6Lk")}><Part name="quests.bar"><QuestBar /></Part><ClipReminders /><SpotifyListeners /><AccountPanel /></section>}
      {!application &&
      <div className="lay_sidebarResizeHandle" role="separator" tabIndex={0} aria-label="Resize Sidebar" aria-orientation="vertical" aria-valuenow={sidebarWidth} aria-valuemin={264} aria-valuemax={432} onPointerDown={resize} onDoubleClick={() => setCollapsed((v) => !v)} onKeyDown={(e) => { if (e.key === "Enter") setCollapsed((v) => !v); else if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) { e.preventDefault(); setSidebarWidth((v) => e.key === "Home" ? 264 : e.key === "End" ? 432 : clampSidebar(v + (e.key === "ArrowLeft" ? -10 : 10))); } }} />
      }
    </div><main className="lay_page" inert={pane === "list"}><GameCommunityLurkerHost><Page key={activeTab} /></GameCommunityLurkerHost><ModViewHost /></main></div>
    </FriendsDockProvider>
    {guildId && route.name !== "onboarding" && <ApprovalNotice key={guildId} guildId={guildId} />}
  </div><ThemeEditor /><AppIconPreview /><PartyHost channelId={route.name === "channel" ? route.channelId : null} /><SDKTools /></div><SuppressWarning /><CallPicture /><CallWindows /><MediaHosts /></div></IncomingCalls><EmbeddedActivitiesHost /><ConsoleConnectionAuthorizationHost /><ParentalConsentWarningLayer /><TutorialTips /><RequiredActionHost />{route.name === "channel" && route.guildId && <HubNicknamePrompt key={route.guildId} guildId={route.guildId} />}<UrgentMessage /><RecommendationSurvey /><SettingsModalHost /><QuickSwitcherHost /><InteractionModalHost /><ExtensionOverlays /><ContextMenuHost /><TextSelectionHost /><KeyboardDragHelp /><MessageLabels /><Toasts /></div></RestrictedHoursLayer></div>;
}
