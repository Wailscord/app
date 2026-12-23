import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject, type WheelEvent } from "react";
import { cx, springEasing, useEscapeLayer } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { ArrowSmallDownIcon, ArrowSmallUpIcon } from "@/icons";
import { useCanReadHistory } from "@/stores/channelAccess";
import type { ChannelConversation } from "@/stores/conversations";
import { compareIds } from "@/utils/snowflake";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { railKeyTarget, railLayout } from "./railLayout";
import { RailPreview } from "./RailPreview";
import "./rail.css";

interface RailProps {
  channel: Channel;
  rows: readonly ChannelConversation[];
  anchorId: string | null;
  selectedId?: string;
  focused: boolean;
  onPreview(id: string): void;
  onChoose(id: string): void;
  scroller: RefObject<HTMLDivElement | null>;
}

const position = springEasing({ tension: 240, friction: 30 });
const label = springEasing({ tension: 320, friction: 28 });
const motion = {
  "--rail-position": `${position.duration}ms ${position.easing}`,
  "--rail-label": `${label.duration}ms ${label.easing}`,
} as CSSProperties;

export function ConversationRail(props: RailProps) {
  const readable = useCanReadHistory(props.channel);
  if (!readable || !props.rows.length) return null;
  return <Chips key={props.channel.id} {...props} />;
}

function Chips({ rows, anchorId, selectedId, focused, onPreview, onChoose, scroller }: RailProps) {
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState<string>();
  const [keyboard, setKeyboard] = useState<string>();
  const tabStop = useRef<HTMLButtonElement>(null);
  const previewId = useId();
  const hideInvites = useStreamerMode(hideInstantInvites);
  const { active, items, fadeTop, fadeBottom } = useMemo(() => railLayout(rows, anchorId, selectedId, keyboard),
    [rows, anchorId, selectedId, keyboard]);
  const expanded = open || keyboard != null;
  const current = hovered ?? keyboard;
  const preview = current && current !== selectedId ? items.find((item) => item.row.id === current && !item.edge && !item.hidden)?.row : undefined;

  function leave() {
    setOpen(false);
    setHovered(undefined);
  }
  function close() {
    leave();
    if (keyboard) {
      setKeyboard(undefined);
      scroller.current?.focus({ preventScroll: true });
    }
  }
  useEscapeLayer(close, expanded);
  const activeId = rows[active].id;
  useLayoutEffect(() => {
    if (!keyboard) return;
    if (keyboard !== activeId) setKeyboard(undefined);
    else tabStop.current?.focus({ preventScroll: true });
  }, [keyboard, activeId]);

  function navigate(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const next = railKeyTarget(event.key, active, rows.length);
    if (next == null) return;
    event.preventDefault();
    event.stopPropagation();
    setHovered(undefined);
    setKeyboard(rows[next].id);
  }
  function wheel(event: WheelEvent) {
    const node = scroller.current;
    if (!node || event.ctrlKey || !event.deltaY) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? node.clientHeight : 1;
    node.scrollTop += event.deltaY * unit;
    close();
  }
  function show(id: string) {
    if (id !== selectedId) onPreview(id);
  }

  return <div className={cx("conversationRail", expanded && "railExpanded", focused && "railFocused")} style={motion}>
    <div className="conversationRailZone" onMouseEnter={() => setOpen(true)} onMouseLeave={leave} onWheel={focused ? undefined : wheel}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setKeyboard(undefined); }}>
      <div className="conversationRailMask" aria-hidden />
      <div className={cx("conversationRailList", fadeTop && "railFadeTop", fadeBottom && "railFadeBottom")} role="list" aria-label={t("Sw/4fg")} onKeyDown={navigate}>
        {items.map(({ row, index, offset, gap, hidden, edge }) => {
          const selected = row.id === selectedId;
          const highlighted = row.id === current;
          const title = hideInvites ? redactInvites(row.title) : row.title;
          const Arrow = anchorId && compareIds(row.startId, anchorId) > 0 ? ArrowSmallDownIcon : ArrowSmallUpIcon;
          return <div key={row.id} role="listitem" aria-posinset={index + 1} aria-setsize={rows.length} aria-hidden={hidden || edge}
            className={cx("conversationRailItem", hidden && "railHidden", highlighted && "railActive", current && !highlighted && "railMuted")}
            style={{ "--offset": offset, "--gap": `${gap}px` } as CSSProperties}>
            <button type="button" aria-current={selected || undefined} aria-describedby={row === preview ? previewId : undefined}
              tabIndex={active === index ? 0 : -1} ref={active === index ? tabStop : undefined}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => { setHovered(row.id); show(row.id); }} onMouseLeave={() => setHovered(undefined)}
              onFocus={() => { setKeyboard(row.id); show(row.id); }} onClick={() => { close(); onChoose(row.id); }}>
              <span className={cx("conversationRailTitle", selected ? "body-md/semibold" : "body-md/normal")}>{title}</span>
              <span className="conversationRailLine" aria-hidden style={{ width: Math.min(16, Math.max(4, Math.round(title.length * .6))) }} />
              {!selected && <Arrow size="sm" aria-hidden />}
            </button>
          </div>;
        })}
      </div>
      {preview && <RailPreview id={previewId} row={preview} />}
    </div>
  </div>;
}
