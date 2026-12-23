import type { ComponentPropsWithRef } from "react";
import { Layer } from "@/components/common";
import type { MainActivityPoint } from "@/discord/mainActivity";

export function AppChannelAnchor({ point, ...props }: ComponentPropsWithRef<"span"> & { point: MainActivityPoint }) {
  return <>
    <Layer><div className="appChannelTrap" aria-hidden /></Layer>
    <span {...props} className="appChannelAnchor" aria-hidden style={{ left: `min(100%, ${point.x}px)`, top: `min(100%, ${point.y}px)` }} />
  </>;
}
