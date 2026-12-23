import { useEffect, useRef, useState, type RefObject } from "react";
import { Badge, Button, Clickable, ConfirmModal, DiscoveryCoachmark, Popout, TabBar, Text, Tooltip } from "@/components/common";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { showToast } from "@/extensions/registry";
import { proxied } from "@/platform/native";
import { t } from "@/i18n";
import { DoubleCheckmarkIcon, FriendsIcon, InboxIcon } from "@/icons";
import { useHeaderShortcut } from "@/keybinds";
import { channelPath, getPath, navigate, onRouteChange, viewPath } from "@/router";
import { switchToOpenChannelTab } from "@/router/channelTabs";
import {
  getChannel, isForumLike, isHiddenConversation, setting, useChannel, useMessageStore,
  useSelectedChannelId, useUserSetting, useUserStore,
} from "@/stores";
import { updateUserSettings } from "@/stores/actions/misc";
import { canReadHistory, channelBarrier } from "@/stores/channelAccess";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { usePendingFriendCount } from "@/stores/startupFacts";
import { SavedPanel, useOverdueCount } from "@/views/saved/SavedPanel";
import { settingError } from "@/views/settings/prefs";
import { useUIState } from "@/views/uiState";
import { InboxAction, type InboxJump } from "./InboxCard";
import { MentionFilter, Mentions } from "./MentionsPanel";
import { loadMentionFilters, saveMentionFilters } from "./mentions";
import { ScheduledPanel } from "./ScheduledPanel";
import { Unreads } from "./Unreads";
import "./inbox.css";

function MarkAll({ action }: { action: RefObject<(() => Promise<void>) | null> }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  async function mark() {
    if (!action.current || busy) return;
    setBusy(true);
    try {
      await action.current();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        showToast(error instanceof Error ? error.message : t("R0RpRX"), { kind: "error" });
      }
    } finally {
      setBusy(false);
    }
  }
  return <>
    <InboxAction icon={DoubleCheckmarkIcon} label="8k+6QY" disabled={busy}
      onClick={(event) => event.shiftKey ? void mark() : setConfirm(true)} />
    {confirm && <ConfirmModal title={t("h4bVZ2")} confirmText={t("e6RscS")} cancelText={t("ETE/oC")}
      onConfirm={mark} onClose={() => setConfirm(false)}>{t("0MQ0Bf")}</ConfirmModal>}
  </>;
}

function FriendRequests({ close }: { close: () => void }) {
  const pending = usePendingFriendCount();
  const label = t("lMR96+");
  return <Tooltip text={label}>
    <Clickable className="inboxFriendRequests" aria-label={`${label}, ${pending}`} onClick={() => {
      useUIState.setState({ requestedFriendsTab: "pending" });
      close();
      navigate(channelPath(null));
    }}>
      <FriendsIcon size="xs" />
      {pending > 0 && <Badge count={pending} lowImportance />}
    </Clickable>
  </Tooltip>;
}

function useInboxJump(close: () => void, tab: string): InboxJump {
  const keep = useRef(false);
  useEffect(() => onRouteChange(() => { if (!keep.current) close(); }), [close]);
  return (channel, messageId, keepOpen = false) => {
    const current = getChannel(channel.id);
    if (!current || isHiddenConversation(current)) return;
    const barrier = channelBarrier(current, channel.guild_id ?? null);
    if (barrier === "denied" || (messageId && !barrier && !canReadHistory(current))) return;
    const path = channelPath(current.guild_id ?? null, current.id, messageId);
    if (getPath() === viewPath(path)) {
      if (!barrier && messageId) document.getElementById(`chat-messages-${current.id}-${messageId}`)?.scrollIntoView({ block: "center" });
      if (!keepOpen) close();
      return;
    }
    keep.current = keepOpen;
    try {
      const reuse = tab === "INBOX_TAB_MENTIONS" || tab === "INBOX_TAB_SCHEDULED" ||
        (tab === "INBOX_TAB_UNREADS" && isForumLike(current));
      const switched = reuse && switchToOpenChannelTab(current.id);
      if (!switched || messageId) navigate(path, { direct: !switched });
    } finally {
      keep.current = false;
    }
  };
}

function useInboxTab() {
  const saved = useUserSetting(() => setting("inbox", "currentTab"));
  const [pending, setPending] = useState<string>();
  const revision = useRef(0);
  const current = pending ?? saved;
  const tab = current === "INBOX_TAB_MENTIONS" || current === "INBOX_TAB_BOOKMARKS" || current === "INBOX_TAB_REMINDERS" || current === "INBOX_TAB_SCHEDULED"
    ? current : "INBOX_TAB_UNREADS";
  useEffect(() => {
    if (saved === "INBOX_TAB_FOR_YOU" || saved === "INBOX_TAB_GAME_INVITES") {
      updateUserSettings({ inbox: { currentTab: "INBOX_TAB_UNREADS" } }).catch(settingError);
    }
  }, [saved]);
  function select(next: string) {
    if (next === tab) return;
    const request = ++revision.current;
    setPending(next);
    updateUserSettings({ inbox: { currentTab: next } }).catch(settingError).finally(() => {
      if (request === revision.current) setPending(undefined);
    });
  }
  return { tab, select };
}

function InboxPopout({ close, overdue, account }: { close: () => void; overdue: number; account: string }) {
  const { tab, select } = useInboxTab();
  const [filters, setFilters] = useState(() => loadMentionFilters(account));
  const guildId = useChannel(useSelectedChannelId())?.guild_id;
  const markAllRef = useRef<(() => Promise<void>) | null>(null);
  const jump = useInboxJump(close, tab);
  const query = { roles: filters.roles, everyone: filters.everyone, guildId: filters.allServers ? undefined : guildId };
  const reminders = t("aUXxzT");
  return <div className="inboxPopout messagesPopoutWrap" role="region" aria-label={t("GSmTKJ")}>
    <header className="inboxHeader">
      <div className="headerTitle">
        <InboxIcon className="inboxIcon" size="md" />
        <Text variant="body-lg/semibold" color="interactive-text-active" className="inboxTitle">{t("GSmTKJ")}</Text>
        {tab === "INBOX_TAB_UNREADS" && <MarkAll action={markAllRef} />}
        {tab === "INBOX_TAB_MENTIONS" && <MentionFilter filters={filters} guildId={guildId} onChange={(next) => {
          setFilters(next);
          saveMentionFilters(account, next);
        }} />}
        <FriendRequests close={close} />
      </div>
      <TabBar type="top" className="inboxTabs" selected={tab} onSelect={select} items={[
        { id: "INBOX_TAB_UNREADS", label: t("sRUdB8") },
        { id: "INBOX_TAB_MENTIONS", label: t("GRZF96") },
        { id: "INBOX_TAB_BOOKMARKS", label: t("2pAkDA") },
        { id: "INBOX_TAB_REMINDERS", label: overdue ? t("5en8ya", { count: overdue }) : reminders, "aria-label": reminders },
        { id: "INBOX_TAB_SCHEDULED", label: t("Fn6Odn") },
      ]} />
    </header>
    {tab === "INBOX_TAB_UNREADS" ? <Unreads jump={jump} close={close} markAllRef={markAllRef} /> :
      tab === "INBOX_TAB_MENTIONS" ? <Mentions key={`${query.guildId}:${query.roles}:${query.everyone}`} query={query} jump={jump} /> :
      tab === "INBOX_TAB_SCHEDULED" ? <ScheduledPanel jump={jump} /> :
      <SavedPanel key={tab} reminders={tab === "INBOX_TAB_REMINDERS"} jump={jump} />}
  </div>;
}

const BOOKMARKS_ART = "https://cdn.discordapp.com/assets/content/bd0327359da757ec3765798e53afa43e172da33e2255bf985c3667f9ff57c8cb.svg";
function BookmarksTip({ target, shown }: { target: RefObject<HTMLElement | null>; shown: boolean }) {
  const visible = useDiscoveryContent(DiscoveryContent.FOR_LATER_POPOUT_COACHMARK, shown);
  const close = () => void dismissDiscoveryContent(DiscoveryContent.FOR_LATER_POPOUT_COACHMARK).catch(() => undefined);
  return <DiscoveryCoachmark target={target} shown={visible} position="bottom" align="end" gradient="purple" title={t("qPbFK2")} body={t("b2yxYL")}
    graphic={<img src={proxied(BOOKMARKS_ART)} alt="" />} onClose={close} actions={<Button onClick={close}>{t("NX+WJN")}</Button>} />;
}

export function InboxButton() {
  const { count, latest } = useOverdueCount();
  const account = useUserStore((s) => s.currentUserId);
  const generation = useMessageStore((s) => s.generation);
  const [lastOpened, setLastOpened] = useState(0);
  const [open, setOpen] = useState(false);
  const status = count ? t("yBmFPA", { count }) : "";
  const nudge = !open && latest > lastOpened, icon = useRef<HTMLSpanElement>(null);
  const close = () => {
    setOpen(false);
    setLastOpened(Date.now());
  };
  useHeaderShortcut((action) => {
    if (action === "inbox" && !open) setOpen(true);
    else if (open && action !== "readTop") close();
  });
  useEffect(() => {
    if (!nudge) return;
    const dismiss = (event: KeyboardEvent) => { if (event.key === "Escape") setLastOpened(Date.now()); };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [nudge]);
  const failed = <div className="inboxPopout messagesPopoutWrap inboxFailed" role="alert">
    <InboxIcon width={36} height={36} />
    <Text variant="heading-xl/semibold">{t("KG/ynf")}</Text>
    <Text variant="body-xs/normal">{t("cvcKzX")}</Text>
  </div>;
  return <><BookmarksTip target={icon} shown={!open && !nudge} />
  <Popout position="bottom" align="right" animation="none" autoInvert={false} ignoreModalClicks
    shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={close}
    renderPopout={({ closePopout }) => account && <ErrorBoundary key={`${account}:${generation}`} fallback={failed}>
      <InboxPopout account={account} close={closePopout} overdue={count} />
    </ErrorBoundary>}>
    <Clickable className="tbtn_clickable" aria-label={t("GSmTKJ")}>
      <Tooltip text={status || t("GSmTKJ")} position="bottom" align="right" shouldShow={!open} forceOpen={nudge} labelChild={false}>
        <span className="inboxTriggerIcon" ref={icon}><InboxIcon size="sm" /></span>
      </Tooltip>
      <span role="status" className="inboxReminderBadge">{status}</span>
    </Clickable>
  </Popout></>;
}
