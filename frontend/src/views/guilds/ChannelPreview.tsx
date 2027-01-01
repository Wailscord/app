import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Clickable, Text, cx, openContextMenu } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { channelPath, navigate } from "@/router";
import { readJSON, writeJSON } from "@/stores/core";
import { HeaderIcon } from "@/views/channelHeader/HeaderIcon";
import { NotificationsButton } from "@/views/channelHeader/NotificationsButton";
import { MessageList } from "@/views/chat/MessageList";
import { Composer } from "@/views/composer";
import { ChannelContextMenu } from "@/views/menus";
import { ChannelIcon } from "./ChannelIcon";

const MIN_WIDTH = 450;
const BROWSER_MAX_WIDTH = 600;
const GUIDE_RESERVED = 240 + 656;
const OVERLAY_BELOW = 790;
const GUIDE_TWO_COLUMNS = 1020;

interface PreviewSize {
  width: number;
  max: number;
  floating: boolean;
  resize(width: number, save: boolean): void;
}

export function usePreviewSize(guide: boolean) {
  const key = guide ? "home_sidebar_width" : "thread_sidebar_width";
  const [page, setPage] = useState(0);
  const [chosen, setChosen] = useState(() => Number(readJSON<unknown>(key, MIN_WIDTH)) || MIN_WIDTH);
  const measure = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setPage(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const max = Math.max(MIN_WIDTH, guide ? page - GUIDE_RESERVED : BROWSER_MAX_WIDTH);
  const width = Math.min(max, Math.max(MIN_WIDTH, chosen));
  const size: PreviewSize = {
    width, max, floating: max === MIN_WIDTH || page < OVERLAY_BELOW,
    resize(next, save) {
      const value = Math.round(Math.min(max, Math.max(MIN_WIDTH, next)));
      setChosen(value);
      if (save) writeJSON(key, value);
    },
  };
  return { measure, size, crowded: page - 240 - width < GUIDE_TWO_COLUMNS };
}

function ResizeHandle({ width, max, resize }: PreviewSize) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  function move(event: PointerEvent<HTMLDivElement>, save: boolean) {
    if (!drag.current) return;
    const step = drag.current.x - event.clientX;
    resize(drag.current.width + (document.dir === "rtl" ? -step : step), save);
    if (save) drag.current = null;
  }
  function key(event: KeyboardEvent) {
    const next = { ArrowLeft: width + 10, ArrowRight: width - 10, Home: MIN_WIDTH, End: max }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    resize(next, true);
  }
  return <div className="communityPreview-resize wc-focus-ring" role="separator" tabIndex={0} aria-label={t("9Isknj")} aria-orientation="vertical"
    aria-valuemin={MIN_WIDTH} aria-valuemax={max} aria-valuenow={width} onKeyDown={key}
    onPointerDown={(event) => {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { x: event.clientX, width };
    }} onPointerMove={(event) => move(event, false)} onPointerUp={(event) => move(event, true)} onLostPointerCapture={() => { drag.current = null; }} />;
}

export function ChannelPreview({ channel, guildId, resource, size, close }: {
  channel: Channel; guildId: string; resource?: string; size: PreviewSize; close: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const trigger = document.activeElement;
    panel.current?.focus({ preventScroll: true });
    return () => { if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true }); };
  }, []);
  const title = resource ?? channel.name ?? "";
  return <aside tabIndex={-1} ref={panel} className={cx("communityPreview", size.floating && "floating")} style={{ width: size.width }} aria-label={title}
    onKeyDown={(event) => {
      if (event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing) {
        event.stopPropagation();
        close();
      }
    }}>
    {!size.floating && <ResizeHandle {...size} />}
    <header className="communityPageHeader" aria-label={t("BIYAqa")}><ChannelIcon channel={channel} />
      <Clickable className="communityPreview-title wc-focus-ring" onClick={() => navigate(channelPath(guildId, channel.id))}
        onContextMenu={(event) => openContextMenu(event, (dismiss) => <ChannelContextMenu channel={channel} title onClose={dismiss} />)}>
        <Text variant="body-md/semibold" color="text-strong" lineClamp={1}>{title}</Text>
      </Clickable>
      <NotificationsButton channel={channel} />
      <HeaderIcon icon={XSmallIcon} label={t("cpT0Cq")} onClick={close} />
    </header>
    <MessageList channelId={channel.id} guildId={guildId} cozy={resource !== undefined} />
    {resource === undefined && <Composer channel={channel} />}
  </aside>;
}
