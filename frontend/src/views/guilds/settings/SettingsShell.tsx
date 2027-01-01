import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Heading, Layer, TabBar, Text, useEscapeLayer, useFocusLock, type TabBarItem } from "@/components/common";
import { closeTopLayer } from "@/components/common/layer/Layer";
import { useModalPresence } from "@/components/common/Modal";
import { shakeApp } from "@/components/common/shake";
import { t } from "@/i18n";
import { usePhone } from "@/platform/phone";
import {
  AnalyticsIcon, ArrowSmallLeftIcon, ExperimentalGameControllerLinkIcon, ListNumberedIcon, NewUserSimpleIcon, ShopIcon, SubscriptionIcon,
  AppsIcon, BadgeIcon, BoostGemIcon, ClipboardListIcon, DenyIcon, EnvelopeIcon, ForumIcon, FriendsIcon, GridHorizontalIcon,
  GroupIcon, MenuIcon, ModerationIcon, PuzzlePieceIcon, ReactionIcon, ServerGridIcon, ServerIcon, ShieldUserIcon,
  SoundboardIcon, StickerIcon, TagIcon, TrashIcon, UserIcon, UserPlusIcon, WindowLaunchIcon, XSmallIcon,
} from "@/icons";
import type { guildSettingsTabs } from "./access";
import { NoticeRegion } from "./SaveBar";

type Pages = ReturnType<typeof guildSettingsTabs>;
type Decorations = Partial<Record<Pages[number]["id"], string>>;
const icons = {
  profile: UserIcon, tag: TagIcon, engagement: FriendsIcon, "boost-perks": BoostGemIcon,
  emoji: ReactionIcon, stickers: StickerIcon, soundboard: SoundboardIcon, "official-messages": ForumIcon,
  members: GroupIcon, roles: BadgeIcon, invites: UserPlusIcon, access: EnvelopeIcon,
  integrations: PuzzlePieceIcon, APP_DIRECTORY: AppsIcon, safety: ShieldUserIcon, moderation: ShieldUserIcon,
  audit: ClipboardListIcon, bans: DenyIcon, automod: ModerationIcon, community: ServerIcon,
  "linked-game": ExperimentalGameControllerLinkIcon, onboarding: ListNumberedIcon, analytics: AnalyticsIcon, welcome: NewUserSimpleIcon,
  discovery: GridHorizontalIcon, subscriptions: SubscriptionIcon, products: ShopIcon, promo: ServerGridIcon, template: ServerGridIcon,
};

function sidebar(pages: Pages, name: string, busy: boolean, launchMembers: boolean, owner: boolean, decorations: Decorations = {}) {
  const groups = { server: name, expression: t("m6lkGy"), people: t("bMAKMK"), apps: t("wF3KJy"), moderation: t("5tbTdV"),
    community: null, actions: null };
  const items: TabBarItem[] = [];
  let previous: string | undefined;
  for (const { id, label, group } of pages) {
    if (group !== previous) {
      if (previous) items.push({ id: `line-${group}`, label: null, separator: true });
      if (groups[group]) items.push({ id: `heading-${group}`, label: groups[group], header: true });
      previous = group;
    }
    const Icon = icons[id];
    const action = id === "APP_DIRECTORY" || id === "members" && launchMembers;
    items.push({ id, action, disabled: busy, "aria-label": id === "roles" ? t("KXcEC9") : label,
      label: <span className="guildNavItem"><Icon size="sm" aria-hidden /><span>{label}</span>
        {id in decorations && <Text tag="span" variant="body-xs/medium" color="text-muted" className="guildNavStatus">{decorations[id]}</Text>}
        {action && <WindowLaunchIcon size="xs" aria-hidden />}</span> });
  }
  if (owner) items.push({ id: "delete", action: true, disabled: busy, destructive: true, "aria-label": t("l3hWP6"),
    label: <span className="guildNavItem"><TrashIcon size="sm" aria-hidden /><span>{t("l3hWP6")}</span></span> });
  return items;
}

interface LayerProps {
  title: string;
  tab: string;
  bodyRef: RefObject<HTMLDivElement | null>;
  busy: boolean;
  dirty: boolean;
  navigate: (id: string) => void;
  startOnList: boolean;
  children: ReactNode;
}

interface Props extends LayerProps {
  pages: Pages;
  decorations?: Decorations;
  launchMembers: boolean;
  owner: boolean;
}

export function SettingsShell({ pages, decorations, launchMembers, owner, ...props }: Props) {
  const name = props.title || t("154/bL");
  return <SettingsLayer {...props} title={name} dialogLabel={t("154/bL")} items={sidebar(pages, name, props.busy, launchMembers, owner, decorations)} />;
}

export function SettingsLayer({ title, tab, items, dialogLabel, bodyRef, busy, dirty, navigate, startOnList, children }: LayerProps & {
  items: TabBarItem[];
  dialogLabel: string;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const [region, setRegion] = useState<HTMLElement | null>(null);
  const [refused, setRefused] = useState(0);
  const menu = useRef<HTMLButtonElement>(null);
  const restore = useRef<HTMLElement | null>(null);
  const phone = usePhone();
  const [sidebarOpen, showSidebar] = useState(phone && startOnList);
  useModalPresence();
  useFocusLock(dialog);
  useLayoutEffect(() => {
    const active = dialog.current?.querySelector<HTMLElement>('.guildSettingsNav [aria-selected="true"]');
    active?.scrollIntoView({ block: "nearest" });
    if (sidebarOpen) {
      restore.current = menu.current;
      active?.focus({ preventScroll: true });
    } else if (restore.current) {
      restore.current.focus({ preventScroll: true });
      restore.current = null;
    }
  }, [tab, sidebarOpen]);
  const refuse = useCallback((intensity = 1.4) => {
    shakeApp(300, intensity);
    setRefused((count) => count + 1);
  }, []);
  const notices = useMemo(() => ({ element: region, refused, refuse }), [region, refused, refuse]);
  function select(id: string) {
    if (busy) return;
    showSidebar(false);
    if (id === tab && !items.find(item => item.id === id)?.action) return;
    if (dirty) {
      if (!region?.firstElementChild) return;
      refuse();
      const button = region.querySelector<HTMLElement>("button:enabled");
      if (sidebarOpen) restore.current = button;
      else button?.focus({ preventScroll: true });
      return;
    }
    navigate(id);
  }
  function close() {
    if (phone && !sidebarOpen) showSidebar(true);
    else if (sidebarOpen && !phone) showSidebar(false);
    else select("close");
  }
  useEscapeLayer(close);
  const label = items.find((item) => item.id === tab)?.["aria-label"];
  return <Layer><div ref={dialog} className="guildSettings" role="dialog" aria-modal aria-label={dialogLabel} tabIndex={-1}>
    <div className="guildSettingsShell" data-nav-open={sidebarOpen}>
      <div className="guildSettingsSidebar scroller-base scroller-thin">
        <nav className="guildSettingsNav" aria-label={title}>
          <TabBar type="side" items={items} selected={tab} onSelect={select} aria-label={title} />
        </nav>
      </div>
      <div className="guildSettingsRegion"><div className="guildSettingsContent scroller-base scroller-auto" ref={bodyRef}>
        <section className="guildSettingsPane" role="tabpanel" aria-label={label} data-page={tab}>
          <NoticeRegion value={notices}>{children}</NoticeRegion>
        </section>
        {phone ? <header className="guildSettingsHeader">
          {!sidebarOpen && <button ref={menu} type="button" className="wc-focus-ring" aria-label={t("13/7kX")} onClick={closeTopLayer}><ArrowSmallLeftIcon size="md" /></button>}
          <Heading variant="heading-md/semibold" level={2} lineClamp={1}>{sidebarOpen ? title : label ?? title}</Heading>
          <button type="button" className="wc-focus-ring" aria-label={t("cpT0Cq")} onClick={() => select("close")} disabled={busy}><XSmallIcon size="md" /></button>
        </header> : <div className="guildSettingsTools">
          <button ref={menu} type="button" className="guildSettingsMenu wc-focus-ring" aria-label={dialogLabel} aria-expanded={sidebarOpen}
            onClick={() => showSidebar(!sidebarOpen)}><MenuIcon size="sm" /></button>
          <button type="button" className="guildSettingsClose wc-focus-ring" aria-label={t("cpT0Cq")} onClick={close} disabled={busy}><XSmallIcon size="sm" /></button>
          <Text tag="span" variant="body-xs/semibold" aria-hidden>ESC</Text>
        </div>}
      </div><div ref={setRegion} className="settingsNoticeRegion" /></div>
    </div>
  </div></Layer>;
}
