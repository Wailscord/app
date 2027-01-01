import type { ComponentPropsWithRef, ComponentType } from "react";
import { Tooltip } from "@/components/common";
import type { IconProps } from "@/icons";
import "./tileButton.css";

interface Props extends ComponentPropsWithRef<"button"> {
  label: string;
  icon: ComponentType<IconProps>;
}

export function TileButton({ label, icon: Icon, ...props }: Props) {
  return <Tooltip text={label} hideOnClick={false}>
    <button type="button" className="tileButton wc-focus-ring" aria-label={label} {...props}><Icon size="xs" /></button>
  </Tooltip>;
}
