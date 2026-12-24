import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { Anchor, Avatar, Button, Modal, ContextMenu, MenuItem, Popout, Layer, Scroller, SearchBar, Text, Heading, CopyTooltip, useEscapeLayer, useRestoreFocus, SPRINGS, springAnimation, springEasing, cx } from "@/components/common";
import { closeTopLayer } from "@/components/common/layer/Layer";
import { ArrowSmallLeftIcon, DoorExitIcon, PencilIcon, PuzzlePieceIcon, XLargeIcon } from "@/icons";
import { AppService, NativeEvents } from "@/platform/native";
import { isAndroid, usePhone } from "@/platform/phone";
import { useCurrentUser } from "@/stores";
import { typingExperiment } from "@/discord/typingStyle";
import { useSafetySetting } from "@/stores/actions/directSafety";
import { useExperimentBucket } from "@/stores/experiments";
import { useStickyMediaAvailable } from "@/views/chat/mediaPip/settings";
import { useSoundmojiRendering } from "@/views/expression/soundmoji";
import { useLivingRooms } from "@/views/audio/living/layout";
import { useDrawingSetting } from "@/views/audio/drawing/preferences";
import { useChannelTabs } from "@/router/channelTabs";
import { useHasLibrary } from "@/stores/library";
import { t, useLocale } from "@/i18n";
import { userAvatarURL } from "@/utils";
import { ExtensionBoundary } from "@/extensions/Boundary";
import { useContributions } from "@/extensions/registry";
import { useShowClipsSettings } from "@/views/clips/library";
import { resetSettingsDraft } from "@/stores/actions/settingsDraft";
import { useNativeAppIcon } from "./AppIcon";
import { SettingsDraftNotice, useSettingsDraftGuard } from "./SettingsDraftNotice";
import { ApplyLocalPrefs, useLocalPrefs } from "./prefs";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import { closeSettings, openSettings, setSettingsQuery, useSettingsModal } from "./store";
import { recordRelease, useSettingsRuntime } from "./runtime";
import { openChangelog } from "@/stores/changelog";
import { ChangelogHost } from "./ChangelogModal";
import { useGameModeSetting } from "@/stores/gameMode";
import { useDiscordLabs } from "./DiscordLabs";
import { usePartyMode } from "@/stores/partyMode";
import { hdrExperiment } from "./Appearance";
import { cursorExperiment } from "./shopCursor";
import { resolveSettingsSection } from "@/router/settings";
import { clientSettingsGroups, type SettingsGroup, type SettingsPage } from "./pages";
import { SettingsNavigationContext } from "./navigation";
import { searchSettings, VisibleCategories } from "./search";
import { ProfilesPage } from "./Account";
import { useAgeSection, type AgeSection } from "./AccountAgeGroup";
import { useAdTopics } from "./DataUsage";
import { Category, Panel } from "./ui";
import "./settings.css";
import { useFamilyCenter, showDowntimeSettings } from "@/stores/familyCenter";

function useSettingsFocus(ref: RefObject<HTMLDivElement | null>) {
  useRestoreFocus(ref);
  useEffect(() => {
    ref.current?.focus();
    const trap = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Tab" || ref.current == null || document.querySelectorAll('[role="dialog"]').length > 1) return;
      const nodes = [...ref.current.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input,select,[tabindex="0"]')];
      const first = nodes.at(0), last = nodes.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    window.addEventListener("keydown", trap);
    return () => window.removeEventListener("keydown", trap);
  }, [ref]);
}

function SidebarProfile({ active, onClick }: { active: boolean; onClick: () => void }) {
  const user = useCurrentUser();
  const hidden = useStreamerMode(hidePersonalInformation);
  const name = hidden && (!user?.global_name || user.global_name === user.username) ? t("FDIKss") : user?.global_name ?? user?.username;
  return <button type="button" className={cx("settingsSidebarItem", "settingsProfileItem", active && "active")} role="link" aria-current={active ? "page" : undefined} onClick={onClick}>
    <div className="profileCustomizationTab"><Avatar src={user && userAvatarURL(user, false, 48)} size={48} aria-label={t("lqaIxI")} /><div className="settingsProfileText"><Text variant="body-md/medium" color="text-strong" lineClamp={1}>{name}</Text><div className="editProfilesRow"><Text variant="body-sm/normal" color="currentColor">{t("Ip9nBS")}</Text><PencilIcon size="xxs" color="currentColor" /></div></div></div>
  </button>;
}

function SidebarFooter() {
  const { boot } = useSettingsRuntime();
  const b = boot?.build;
  const lines = !b ? ["Wailscord"] : isAndroid ? [
    `Discord for Android ${b.hostVersion}`,
    `Android ${b.osVersion}`,
    `Wailscord ${b.appVersion}`,
  ] : [
    `${b.releaseChannel.charAt(0).toUpperCase()}${b.releaseChannel.slice(1)} ${b.clientBuildNumber} (${b.webVersionHash.slice(0, 7)})`,
    `Host ${b.hostVersion}${b.appArch ? ` ${b.appArch.toLowerCase()}` : ""}${b.nativeBuildNumber ? ` (${b.nativeBuildNumber})` : ""}`,
    `${navigator.userAgent.includes("Mac") ? "macOS" : navigator.platform}${b.osVersion ? ` ${b.osVersion}` : ""}${b.osRelease ? ` (${b.osRelease})` : ""}`,
    `Wailscord ${b.appVersion}`,
  ];
  return <footer className="settingsSidebarFooter"><CopyTooltip text={t("9Al4Qd")} value={lines.join(" ")} labelChild={false}>{(copy) => <button type="button" className="settingsVersionInfo" onClick={copy}>{lines.map((l) => <Text key={l} tag="span" variant="footnote/normal" color="text-muted">{l}</Text>)}</button>}</CopyTooltip><div className="settingsFooterLinks"><Anchor href="https://discord.com/privacy">{t("Knf/f/")}</Anchor><span aria-hidden> · </span><Anchor href="https://discord.com/terms">{t("uFSTGq")}</Anchor><span aria-hidden> · </span><Popout position="top" align="center" spacing={0} renderPopout={({ closePopout }) => <ContextMenu onClose={closePopout} aria-label={t("UKOtz+")}><MenuItem id="changelog" label={t("LRmNAl")} action={() => openChangelog()} /><MenuItem id="acknowledgements" label={t("0nUKy3")} action={() => window.open("https://discord.com/acknowledgements", "_blank", "noopener,noreferrer")} /><MenuItem id="support" label={t("Yl/Riu")} action={() => window.open("https://support.discord.com", "_blank", "noopener,noreferrer")} /></ContextMenu>}><button type="button" className="settingsMoreButton">{t("UKOtz+")}</button></Popout></div></footer>;
}

function SidebarPage({ page, active, category, onNavigate }: { page: SettingsPage; active: boolean; category: string | null; onNavigate: (id: string, category?: string | null) => void }) {
  const Icon = page.icon;
  const PageBadge = page.badge;
  const ref = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => { if (active) ref.current?.scrollIntoView({ block: "nearest" }); }, [active]);
  return <li ref={ref} className="settingsSidebarItemContainer"><button type="button" role="link" aria-current={active ? "page" : undefined} aria-expanded={page.categories && page.categories.length > 1 ? active : undefined} className={cx("settingsSidebarItem", active && "active")} onClick={() => onNavigate(page.id)}><div className="settingsSidebarItemContent"><Icon size="refresh_sm" color="currentColor" /><Text variant="body-md/medium" color="currentColor">{page.label}</Text>{PageBadge && <PageBadge />}</div></button>
    {active && page.categories && page.categories.length > 1 && <div className="settingsSubnavContainer"><div className="settingsSubnav" role="list"><div className="settingsSubnavTrack" /><div className="settingsSubnavItems">{page.categories.map((c) => <div role="listitem" key={c.id}><button type="button" role="link" aria-current={category === c.id ? "location" : undefined} className={cx("settingsSubnavItem", category === c.id && "active")} onClick={() => onNavigate(page.id, c.id)}><Text variant="body-md/normal" color="currentColor">{c.label}</Text></button></div>)}</div></div></div>}
  </li>;
}

interface SettingsSidebarProps {
  results: ReturnType<typeof searchSettings>;
  page: string;
  category: string | null;
  onNavigate: (page: string, category?: string | null) => void;
  onLogout: () => void;
  onClose?: () => void;
}

function SettingsSidebar({ results, page, category, onNavigate, onLogout, onClose }: SettingsSidebarProps) {
  const { groups, logout } = results;
  const query = useSettingsModal((s) => s.query);
  const input = useRef<HTMLInputElement>(null);
  const clear = () => {
    setSettingsQuery("");
    input.current?.focus();
  };
  const focusNext = (e: KeyboardEvent<HTMLElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const nodes = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="link"]')];
    const index = nodes.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? nodes.length - 1 : (index + (e.key === "ArrowDown" ? 1 : -1) + nodes.length) % nodes.length;
    e.preventDefault(); nodes[next]?.focus();
  };
  return <aside className="settingsSidebar" aria-label={t("ZU3/B4")}>
    <div className="settingsFixedContent">
      {onClose && <header className="settingsListHeader">
        <Heading variant="heading-lg/semibold" level={2}>{t("3D5yo/")}</Heading>
        <Button variant="icon-only" size="small" icon={XLargeIcon} aria-label={t("cpT0Cq")} onClick={onClose} />
      </header>}
      <SidebarProfile active={page === "profiles"} onClick={() => onNavigate("profiles")} />
      <div className="settingsSearchBarContainer">
        <SearchBar inputRef={input} query={query} onChange={setSettingsQuery} onClear={clear} size="md" aria-label={t("pk9BWW")} />
      </div>
      {!groups.length && !logout && <div className="settingsEmptySearch" role="status">
        <Text variant="body-sm/semibold" color="text-strong">{t("zihbmv")}</Text>
        <Text variant="body-sm/normal" color="text-subtle">{t("XclvsB")}</Text>
      </div>}
    </div>
    <nav className="settingsNav" aria-label={t("MqTGqz")} onKeyDown={focusNext}>
      <Scroller type="thin" fade className="settingsNavScroller">
        <ul className="settingsSectionList">
          {groups.map((g, i) => <li key={g.label ?? i} className="settingsSection">
            {g.label && <div className="settingsSectionLabel"><Heading variant="heading-xs/medium" color="text-muted" className="settingsSectionLabelText" level={3}>{g.label}</Heading></div>}
            <ul className="settingsSublist">{g.pages.map((p) => <SidebarPage key={p.id} page={p} active={page === p.id} category={category} onNavigate={onNavigate} />)}</ul>
          </li>)}
          {logout && <li className="settingsSection"><button type="button" role="link" className="settingsSidebarItem destructive" onClick={onLogout}>
            <div className="settingsSidebarItemContent"><DoorExitIcon size="refresh_sm" color="currentColor" /><Text variant="body-md/medium" color="currentColor">{t("2jxGer")}</Text></div>
          </button></li>}
        </ul>
        <SidebarFooter />
      </Scroller>
    </nav>
  </aside>;
}

function useSettingsScroll(ref: RefObject<HTMLDivElement | null>, page: string, target: ReturnType<typeof resolveSettingsSection>, setCategory: (id: string) => void, visibleCategories: SettingsPage["categories"]) {
  useLayoutEffect(() => {
    const scroller = ref.current?.querySelector<HTMLElement>('[data-settings-panel-scroller]');
    if (scroller == null) return;
    if (!target.category || (visibleCategories && !visibleCategories.some((c) => c.id === target.category))) {
      scroller.scrollTop = 0;
      return;
    }
    const key = CSS.escape(target.category);
    scroller.querySelector(`[data-settings-category-key="${key}"]`)?.scrollIntoView({ block: "start" });
    const cover = scroller.querySelector<HTMLElement>(".settingsDecoration.sticky");
    if (cover) scroller.scrollTop -= cover.offsetTop - scroller.scrollTop + cover.offsetHeight;
  }, [ref, page, target, visibleCategories]);
  useEffect(() => {
    const scroller = ref.current?.querySelector<HTMLElement>('[data-settings-panel-scroller]');
    if (scroller == null) return;
    const anchors = [...scroller.querySelectorAll<HTMLElement>('[data-settings-category-key]')];
    const visible = new Set<Element>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      const first = anchors.find((a) => visible.has(a));
      const id = first?.dataset.settingsCategoryKey;
      if (id) setCategory(id);
    }, { root: scroller });
    anchors.forEach((a) => observer.observe(a));
    return () => observer.disconnect();
  }, [ref, page, setCategory, visibleCategories]);
}

export function LogoutModal({ onClose, onLogout }: { onClose: () => void; onLogout: () => void }) {
  const user = useCurrentUser();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      if (!user) return;
      await AppService.logout(user.id);
      onLogout();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };
  return <Modal title={t("2jxGer")} size="small" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t("4gTnU0")}</Button><Button variant="danger" submitting={busy} onClick={() => void confirm()}>{t("2jxGer")}</Button></>}><Text>{t("SUnWBB")}</Text>{error && <Text color="text-feedback-critical" role="alert">{error}</Text>}</Modal>;
}

function findPage(groups: SettingsGroup[], id: string) {
  for (const group of groups) {
    const page = group.pages.find((p) => p.id === id);
    if (page) return page;
  }
}

function SettingsDialog({ groups, ageSection }: { groups: SettingsGroup[]; ageSection: AgeSection }) {
  const requested = useSettingsModal((s) => s.requested);
  const ageTarget = requested === "account-status" ? ageSection : null;
  const nonce = useSettingsModal((s) => s.nonce);
  const query = useSettingsModal((s) => s.query);
  const [target, setTarget] = useState(() => resolveSettingsSection(requested, ageTarget));
  const phone = usePhone();
  const [list, showList] = useState(requested == null);
  const [closingNonce, setClosingNonce] = useState<number>();
  const closing = closingNonce === nonce;
  const [logout, setLogout] = useState(false);
  const [visibleCategory, setVisibleCategory] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null);
  const selected = findPage(groups, target.page) ?? findPage(groups, "account");
  const pageId = target.page === "profiles" ? "profiles" : selected?.id ?? "account";
  const results = useMemo(() => searchSettings(groups, query), [groups, query]);
  const match = results.groups === groups ? undefined : findPage(results.groups, pageId);
  const categories = target.subpage || match === selected ? undefined : match?.categories;
  const navigate = useCallback((id: string, category?: string | null, subpage?: string | null) => {
    if (id !== "profiles" && results.groups !== groups) {
      const result = findPage(results.groups, id);
      if (!result || (category && !result.categories?.some((c) => c.id === category))) setSettingsQuery("");
    }
    setVisibleCategory(category ?? null);
    showList(false);
    setTarget({ page: id, category: category ?? undefined, subpage: subpage ?? undefined });
  }, [groups, results]);
  const { notice, blocksClose } = useSettingsDraftGuard();
  const close = useCallback(() => {
    if (!blocksClose()) setClosingNonce(nonce);
  }, [nonce, blocksClose]);
  const back = () => {
    if (target.subpage && !list) navigate(pageId);
    else if (phone && !list) showList(true);
    else close();
  };
  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(closeSettings, springEasing(SPRINGS.modalExit).duration);
    return () => window.clearTimeout(timer);
  }, [closing]);
  useEffect(() => { setVisibleCategory(null); setTarget(resolveSettingsSection(requested, ageTarget)); showList(requested == null); }, [requested, nonce, ageTarget]);
  useEscapeLayer(phone ? back : close);
  useSettingsFocus(ref);
  useSettingsScroll(body, `${pageId}:${target.subpage ?? ""}`, target, setVisibleCategory, categories);
  const Page = pageId === "profiles" ? ProfilesPage : selected?.component;
  const title = pageId === "profiles" ? t("vi7f+q") : selected?.label ?? t("3D5yo/");
  const subpageTitle = target.subpage === "devices" ? t("mEndXM") : target.subpage === "mfa" ? t("m0FidJ")
    : target.subpage === "account-standing" ? t("16r9jm") : target.subpage === "party-achievements" ? t("6jI0hd") : t("RZqaJn");
  return <Layer><div className="scrim settingsScrim" style={{ animation: springAnimation(closing ? "modal-scrim-out" : "modal-scrim-in", closing ? SPRINGS.modalExit : SPRINGS.modalEnter) }} onClick={close} /><div className="settingsOuterContainer"><div className={cx("settingsModal", closing && "exiting")} role="dialog" aria-modal aria-label={t("3D5yo/")} tabIndex={-1} ref={ref} style={{ animation: springAnimation(closing ? "modal-out" : "modal-in", closing ? SPRINGS.modalExit : SPRINGS.modalEnter, closing ? 0 : 64) }}>
    <SettingsNavigationContext value={{ page: pageId, category: target.category ?? null, subpage: target.subpage ?? null, navigate }}><div className="settingsModalContent"><div className="settingsContainer" data-pane={phone ? list ? "list" : "page" : undefined}>
      <SettingsSidebar results={results} page={phone ? "" : pageId} onClose={phone ? close : undefined} category={visibleCategory ?? target.category ?? selected?.categories?.[0]?.id ?? null} onNavigate={navigate} onLogout={() => setLogout(true)} />
      <div className="settingsContent"><header className={cx("settingsContentHeader", (phone || target.subpage) && "hasButton")}><div className="settingsContentHeaderLeft">{(phone || target.subpage) && <Button variant="icon-only" size="small" icon={ArrowSmallLeftIcon} aria-label={t("13/7kX")} onClick={phone ? closeTopLayer : () => navigate(pageId)} />}<nav aria-label={t("bM+M/m")}><ol className="settingsBreadcrumbs"><li><Text variant="body-md/medium" color="text-default">{title}</Text></li>{target.subpage && <li><Text variant="body-md/normal" color="text-muted">/</Text><Text variant="body-md/medium">{subpageTitle}</Text></li>}</ol></nav></div><Button variant="icon-only" size="small" icon={XLargeIcon} aria-label={t("cpT0Cq")} onClick={close} /></header><div className="settingsContentBody" ref={body}>
      <VisibleCategories value={categories}>
      {Page && (selected?.ext ? <Panel><Category>
        <ExtensionBoundary key={pageId} ext={selected.ext} fallback={<Text role="alert" color="text-feedback-critical">Could not display settings for {title}.</Text>}>
          <Page />
        </ExtensionBoundary>
      </Category></Panel> : <Page key={`${pageId}:${target.subpage ?? ""}`} />)}
      </VisibleCategories>
    </div><SettingsDraftNotice ref={notice} /></div></div></div></SettingsNavigationContext>
    {logout && <LogoutModal onClose={() => setLogout(false)} onLogout={() => { resetSettingsDraft(); close(); }} />}
  </div></div></Layer>;
}

export function useSettingsGroups(open: boolean) {
  const settings = useContributions((s) => s.settings);
  const showDowntime = useFamilyCenter(showDowntimeSettings);
  const hasLibrary = useHasLibrary();
  const showClips = useShowClipsSettings(open);
  const customize = useExperimentBucket("2026-06-chat-bar-customization") === 1;
  const typingIndicator = useExperimentBucket(typingExperiment) === 1;
  const soundmoji = useSoundmojiRendering();
  const rooms = useLivingRooms(open);
  const drawing = useDrawingSetting(open);
  const hdr = useExperimentBucket(hdrExperiment) === 1;
  const cursor = useExperimentBucket(cursorExperiment) === 1;
  const safetyAlerts = useSafetySetting();
  const tabs = useChannelTabs((s) => !!s.treatment);
  const sticky = useStickyMediaAvailable();
  const pickerFormat = useLocalPrefs((s) => open && customize ? s.expressionPickerFormat : undefined);
  const ageSection = useAgeSection();
  const topics = useAdTopics();
  const gameMode = useGameModeSetting();
  const labs = useDiscordLabs();
  const party = usePartyMode((s) => s.settingsVisible);
  const locale = useLocale();
  return useMemo(() => {
    if (!open) return [];
    const list = clientSettingsGroups(showDowntime, ageSection, hasLibrary, showClips, pickerFormat, typingIndicator, soundmoji, safetyAlerts, tabs, sticky, rooms, drawing, hdr, cursor, topics, { gameMode, labs, party });
    if (settings.length) list.splice(list.length - 1, 0, { label: "Extensions", pages: settings.map((s) => ({ id: s.id, label: s.label, icon: PuzzlePieceIcon, component: s.component, ext: s.ext })) });
    return list;
  }, [open, settings, locale, showDowntime, ageSection, hasLibrary, showClips, pickerFormat, typingIndicator, soundmoji, safetyAlerts, tabs, sticky, rooms, drawing, hdr, cursor, topics, gameMode, labs, party]);
}

export function SettingsModalHost() {
  const open = useSettingsModal((s) => s.open);
  const ageSection = useAgeSection();
  const groups = useSettingsGroups(open);
  useNativeAppIcon();
  useEffect(() => NativeEvents.onOpenSettings(({ section, update }) => {
    if (update) recordRelease(update);
    openSettings(section || undefined);
  }), []);
  return <><ApplyLocalPrefs />{open && <SettingsDialog groups={groups} ageSection={ageSection} />}<ChangelogHost /></>;
}
