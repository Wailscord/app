import { createContext, useContext, useLayoutEffect, useState } from "react";
import { useStore } from "zustand";
import { Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { FullscreenEnterIcon, FullscreenExitIcon, PinUprightIcon, PinUprightSlashIcon, WindowLaunchIcon, WindowReturnIcon } from "@/icons";
import { detachCall, useDetached, useWindowAccess, type DetachedCall } from "./windows";
import type { Surface } from "./surface";
import "./windows.css";

export const CallWindowContext = createContext<DetachedCall | null>(null);

export function useCallWindow(channelId: string) {
  return useDetached(items => items.find(entry => entry.channelId === channelId && !entry.tile));
}

export function WindowToggle({ channelId }: { channelId: string }) {
  const allowed = useWindowAccess(channelId);
  const detached = useCallWindow(channelId);
  if (!allowed) return null;
  const label = t(detached ? "7Dwcnj" : "JzWezz");
  const Icon = detached ? WindowReturnIcon : WindowLaunchIcon;
  return <Tooltip text={label}><button type="button" className="wc-focus-ring callWindowButton trayEdge" aria-label={label}
    onClick={() => detached ? detached.surface.close() : detachCall({ channelId })}>
    <Icon size="md" />
  </button></Tooltip>;
}

function Pin({ surface }: { surface: Surface }) {
  const [pinned, set] = useState(false);
  useLayoutEffect(() => {
    if (surface.pinned) void surface.pin(true).then(set);
  }, [surface]);
  const Icon = pinned ? PinUprightSlashIcon : PinUprightIcon;
  const label = t(pinned ? "YdyDM9" : "ZVGHwP");
  return <Tooltip text={label}><button type="button" className="wc-focus-ring callWindowButton trayEdge" aria-label={t("ZVGHwP")}
    aria-pressed={pinned} onClick={() => void surface.pin(!pinned).then(set)}><Icon size="md" /></button></Tooltip>;
}

function Fullscreen({ surface }: { surface: Surface }) {
  const mode = useStore(surface.mode);
  const Expand = mode === "full" ? FullscreenExitIcon : FullscreenEnterIcon;
  const label = t(mode === "full" ? "Z7MyNB" : "OIDkcp");
  const disabled = mode === "unavailable";
  return <Tooltip text={disabled ? t("Yrz9rv") : label}>
    <button type="button" className="wc-focus-ring callWindowButton trayEdge" aria-label={label} aria-disabled={disabled}
      onClick={surface.toggleFullscreen}><Expand size="md" /></button>
  </Tooltip>;
}

export function WindowTools() {
  const entry = useContext(CallWindowContext);
  if (!entry) return null;
  const { surface } = entry;
  return <>
    {surface.canPin && <Pin surface={surface} />}
    <Tooltip text={t("7Dwcnj")}><button type="button" className="wc-focus-ring callWindowButton trayEdge" aria-label={t("7Dwcnj")}
      onClick={() => { surface.focus(true); surface.close(); }}><WindowReturnIcon size="md" /></button></Tooltip>
    {surface.canExpand && <Fullscreen surface={surface} />}
  </>;
}

export function WindowNotice({ entry }: { entry: DetachedCall }) {
  return <button className="callWindowNotice wc-focus-ring heading-lg/medium" onClick={() => entry.surface.focus()}>
    <WindowLaunchIcon size="lg" />{t("J5bXZU")}
  </button>;
}
