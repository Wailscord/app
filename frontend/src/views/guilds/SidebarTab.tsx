import { useRef, type ComponentType, type ReactNode, type RefObject } from "react";
import { Badge, TabTooltip, cx } from "@/components/common";
import { t } from "@/i18n";
import { FriendsIcon, NitroWheelIcon, ShopIcon, type IconProps } from "@/icons";
import { navigate } from "@/router";
import { usePendingFriendCount } from "@/stores/startupFacts";
import { useCurrentUser } from "@/stores/user";
import { AnniversaryTooltip, useAnniversaryBadge } from "@/views/friends/anniversaryBadge";
import { useNitroTab } from "@/views/nitroSubscription/NitroTab";
import { privateTabLink } from "./privateTabLink";
import { useShopTab } from "./shopTab";

export interface TabTip { title: string; body?: string; graphic?: ReactNode }
interface Props {
  path: string; label: string; icon: ComponentType<IconProps>; selected: boolean; count?: number;
  badge?: ReactNode; tip?: TabTip; celebrate?: boolean; row?: RefObject<HTMLLIElement | null>; coachmark?: ReactNode; onVisit?(): void;
}

export function SidebarTab({ path, label, icon: Icon, selected, count, badge, tip, celebrate, row, coachmark, onVisit }: Props) {
  const link = <a className="dm_link dm_linkButton" href={path} aria-current={selected ? "page" : undefined} data-anniversary={celebrate || undefined} {...privateTabLink}
    onClick={(event) => { event.preventDefault(); onVisit?.(); navigate(path); }}>
    <div className="dmtext_layout dm_avatarWithText"><div className="dmtext_avatar"><Icon size="refresh_sm" className="dm_linkButtonIcon" /></div>
      <div className="dmtext_content"><div className="dmtext_name">{label}</div></div>{badge}{!!count && <Badge count={count} />}</div>
  </a>;
  return <li className="dm_channel" ref={row}>
    <div className={cx("dm_interactive", selected && "dm_interactiveSelected")}>
      {tip && !selected ? <TabTooltip {...tip}>{link}</TabTooltip> : <AnniversaryTooltip show={!!celebrate}>{link}</AnniversaryTooltip>}
    </div>
    {coachmark}
  </li>;
}

export function FriendsTab({ selected }: { selected: boolean }) {
  const celebrate = useAnniversaryBadge(selected);
  return <SidebarTab path="/channels/@me" label={t("TdEu5X")} icon={FriendsIcon} selected={selected} count={usePendingFriendCount()}
    celebrate={!!celebrate} onVisit={celebrate} />;
}

export function NitroTab({ selected }: { selected: boolean }) {
  const row = useRef<HTMLLIElement>(null), member = useCurrentUser()?.premium_type === 2;
  const { visit, ...tab } = useNitroTab(selected, row);
  return <SidebarTab path="/store" label={t(member ? "4gwVVn" : "Ipxkog")} icon={NitroWheelIcon} selected={selected} row={row} onVisit={visit} {...tab} />;
}

export function ShopTab({ selected }: { selected: boolean }) {
  const row = useRef<HTMLLIElement>(null);
  const { visit, ...tab } = useShopTab(selected, row);
  return <SidebarTab path="/shop" label={t("pWG4ze")} icon={ShopIcon} selected={selected} row={row} onVisit={visit} {...tab} />;
}
