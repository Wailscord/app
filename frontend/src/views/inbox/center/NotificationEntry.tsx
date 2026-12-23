import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { Clickable, Popout, Text, Tooltip, cx } from "@/components/common";
import { t } from "@/i18n";
import { BellIcon } from "@/icons";
import { useHeaderShortcut } from "@/keybinds";
import { channelPath, getRoute, navigate, onRouteChange, useRoute } from "@/router";
import { notificationPlacement } from "@/router/notifications";
import { inboxChannel } from "@/router/tabLocations";
import { useLurkingStore } from "@/stores/lurking";
import { getSelectedChannelId } from "@/stores/selected";
import { useUserStore } from "@/stores/user";
import { GuildPill, RailIcon } from "@/views/guilds/RailIcon";
import { useSettingsModal } from "@/views/settings/store";
import { NotificationPane } from "./NotificationPane";
import { notificationChannel } from "./notificationAccess";
import { getNotificationFeed, loadNotificationFeed, startNotificationFeed, useNotificationFeed } from "./notificationFeed";
import "./notificationEntry.css";

type Placement = NonNullable<ReturnType<typeof notificationPlacement>>;

function enterSidebar(toggle: boolean) {
  const route = getRoute();
  const channel = inboxChannel(getSelectedChannelId());
  if (route.name === "channel" && route.inbox) {
    navigate(channelPath(toggle ? channel?.guild_id ?? null : "@inbox", channel?.id));
    return;
  }
  const { items } = getNotificationFeed();
  const first = items.findLast((item) => item.unread) ?? items.at(-1);
  const target = first && notificationChannel(first.message);
  if (target && inboxChannel(target.id)) navigate(channelPath("@inbox", target.id, first.message.id));
  else navigate(channelPath("@inbox", channel?.id));
}

function useEntry(placement: Placement) {
  const [open, setOpen] = useState(false);
  const session = useUserStore((s) => s.authSession);
  const account = useUserStore((s) => s.currentUserId);
  const generation = useLurkingStore((s) => s.generation);
  const settings = useSettingsModal((s) => s.open);
  useEffect(() => {
    setOpen(false);
    if (!account) return;
    const stop = startNotificationFeed();
    loadNotificationFeed({ preload: true });
    return stop;
  }, [account, generation, session]);
  useEffect(() => { if (settings) setOpen(false); }, [settings]);
  useEffect(() => {
    if (open) return onRouteChange(() => setOpen(false));
  }, [open]);
  useHeaderShortcut((action) => {
    if (action === "inbox" && !settings) {
      if (placement === "sidebar") enterSidebar(true);
      else setOpen(!open);
    } else if (action !== "readTop") setOpen(false);
  });
  return { open, setOpen };
}

function badgeCount(count: number, estimated: boolean) {
  if (!count) return;
  const label = String(Math.min(count, 25)) + (estimated || count > 25 ? "+" : "");
  return { label, width: 10 + 6 * label.length, height: 16 };
}

export function NotificationEntry({ placement }: { placement: Placement }) {
  const { open, setOpen } = useEntry(placement);
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open || !panel.current || !anchor.current) return;
    const width = getComputedStyle(anchor.current).getPropertyValue("--custom-guild-sidebar-width");
    panel.current.style.setProperty("--custom-guild-sidebar-width", width);
  }, [open]);
  const route = useRoute();
  const { mentionCount, estimated, unreadChannelIds } = useNotificationFeed();
  const [hover, setHover] = useState(false);
  const sidebar = placement === "sidebar";
  const title = placement === "title";
  const selected = open || route.name === "channel" && route.inbox;
  const unread = unreadChannelIds.length;
  const label = t("HcoRu0");
  const mention = badgeCount(mentionCount, estimated);
  const count = unread >= 1000 ? `${Math.min(Math.floor(unread / 1000), 9)}k+` : String(unread);
  const metrics = mention ?? (!title && unread ? { label: count, width: 7 + 6 * count.length, height: 13 } : undefined);
  const badge = metrics ? <Text variant="body-xs/semibold" color="none" style={{ width: metrics.width, height: metrics.height }}
    className={cx("nci_badge", !mention && "nci_gray", selected && "nci_selected")}>{metrics.label}</Text> : null;
  let button: ReactElement;
  if (title) {
    button = <button className="nci_title" type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open}>
      <span className={cx("nci_icon", !!unread && !mention && "nci_dot")}><BellIcon size="sm" /></span>
      {badge ?? (!!unread && <Text variant="body-xs/semibold">{count}</Text>)}
    </button>;
  } else {
    button = <div className="gliw_listItemWrapper">
      <RailIcon badge={badge} badgeSize={metrics}>
        <Clickable id="guildsnav___notifications-inbox" data-rail-id="notifications-inbox" role="treeitem"
          aria-label={label} aria-selected={sidebar && !!selected} aria-expanded={sidebar ? undefined : open} aria-haspopup={sidebar ? undefined : "dialog"}
          className={cx("gic_wrapper", selected && "gic_selected")} onClick={sidebar ? () => enterSidebar(false) : undefined}
          onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
          <div className="gic_childWrapper gic_childWrapperNoHoverBg"><BellIcon size="custom" width={20} height={20} /></div>
        </Clickable>
      </RailIcon>
    </div>;
  }
  const trigger = <Tooltip shouldShow={!open} text={label} position={title ? "bottom" : "right"} spacing={12} labelChild={false}>{button}</Tooltip>;
  const surface = sidebar ? trigger : <Popout shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)}
    position={title ? "bottom" : "right"} align={title ? "left" : "bottom"} animation={title ? "translate" : "fade"} spacing={title ? 2 : 8}
    renderPopout={({ closePopout }) => <div ref={panel} className="nci_popout" role="dialog" aria-label={t("GSmTKJ")}>
      <NotificationPane close={closePopout} />
    </div>}><div ref={anchor} className="nci_anchor">{trigger}</div></Popout>;
  return title ? surface : <div className="gli_listItem nci_rail">
    <GuildPill selected={sidebar && !!selected} hovered={sidebar && hover} unread={unread > 0} />{surface}
  </div>;
}
