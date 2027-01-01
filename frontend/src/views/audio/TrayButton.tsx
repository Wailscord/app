import type { ComponentPropsWithRef, ComponentType, MouseEvent, ReactNode, Ref } from "react";
import { Popout, Tooltip, cx } from "@/components/common";
import { ChevronSmallDownIcon, type IconProps } from "@/icons";

interface TrayMenu {
  label: string;
  color?: "red" | "green";
  align?: "center" | "right";
  spacing?: number;
  render(close: () => void): ReactNode;
}

interface MainProps extends Omit<ComponentPropsWithRef<"button">, "color"> {
  icon: ComponentType<IconProps>;
  label: string;
  tip?: ReactNode;
  color?: "red" | "green" | "disconnect";
}

interface TrayButtonProps extends MainProps {
  menu?: TrayMenu;
}

function MainButton({ icon: Icon, label, tip = label, color, className, children, ...props }: MainProps) {
  return <Tooltip text={tip} shouldShow={!props["aria-expanded"]}>
    <button type="button" className={cx("trayButton wc-focus-ring", className)} data-color={color} aria-label={label} {...props}
      onMouseDown={(event) => event.preventDefault()}>
      <Icon size="refresh_sm" />{children}
    </button>
  </Tooltip>;
}

interface GroupProps {
  main: MainProps;
  menu: TrayMenu;
  ref?: Ref<HTMLDivElement>;
  onClick?(event: MouseEvent<HTMLElement>): void;
  "aria-expanded"?: boolean;
}

function TrayGroup({ main, menu, ref, onClick, "aria-expanded": open }: GroupProps) {
  return <div ref={ref} className="trayGroup" data-color={main.color} data-open={open}>
    <MainButton {...main} tip={open ? null : main.tip} onContextMenu={(event) => { event.preventDefault(); onClick?.(event); }} />
    <button type="button" className="trayNub wc-focus-ring" data-color={menu.color} aria-label={menu.label} aria-haspopup="menu"
      aria-expanded={open} onMouseDown={(event) => event.preventDefault()} onClick={onClick}>
      <ChevronSmallDownIcon size="xs" />
    </button>
  </div>;
}

export function TrayButton({ menu, ...main }: TrayButtonProps) {
  if (!menu) return <MainButton {...main} />;
  return <Popout position="top" align={menu.align} spacing={menu.spacing ?? 16} animation="fade" renderPopout={({ closePopout }) => menu.render(closePopout)}>
    <TrayGroup main={main} menu={menu} />
  </Popout>;
}
