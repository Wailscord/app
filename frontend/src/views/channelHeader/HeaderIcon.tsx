import { createContext, useContext, type ComponentType, type MouseEvent, type Ref } from "react";
import { Clickable, Tooltip, cx } from "@/components/common";
import type { IconProps } from "@/icons";

export const HeaderMenuContext = createContext<(() => void) | undefined>(undefined);

export interface HeaderIconProps {
  icon: ComponentType<IconProps>;
  label: string;
  selected?: boolean;
  disabled?: boolean;
  badge?: boolean;
  closesMenu?: boolean;
  ref?: Ref<HTMLDivElement>;
  onClick?: (event: MouseEvent<HTMLDivElement>) => void;
  "aria-expanded"?: boolean;
  "aria-haspopup"?: "menu" | "dialog";
  role?: "switch";
  "aria-checked"?: boolean;
}

export function HeaderIcon({ icon: Icon, label, selected, disabled, badge, closesMenu, ref, onClick, ...aria }: HeaderIconProps) {
  const closeMenu = useContext(HeaderMenuContext);
  if (closeMenu) return <Clickable ref={ref} className={cx("menuItem menuLabelContainer headerMenuItem colorDefault", disabled && "disabled")} disabled={disabled} {...aria}
    onClick={(event) => { onClick?.(event); if (closesMenu) closeMenu(); }}>
    <span className="menuLabel">{label}</span>{badge && <span className="iconBadge" />}<Icon size="custom" width={20} height={20} />
  </Clickable>;
  return (
    <Tooltip text={label} position="bottom" shouldShow={!selected || !aria["aria-haspopup"] && (aria["aria-expanded"] != null || aria.role === "switch")}>
      <Clickable ref={ref} className={cx("headerIconWrapper iconWrapper clickable", selected && "selected", disabled && "iconDisabled")} disabled={disabled} onClick={onClick} aria-label={label} {...aria}>
        <Icon size="refresh_sm" className="icon" style={badge ? { mask: "url(#svg-mask-header-bar-badge-bottom)" } : undefined} />
        {badge && <span className="iconBadge iconBadgeBottom iconBadgeStyleUnread" />}
      </Clickable>
    </Tooltip>
  );
}
