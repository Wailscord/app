import { useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { AnchoredLayer, Button, KeyCombo, TextButton, Tooltip, useClickOutside, useEscapeLayer } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { WindowImage } from "@/components/common/WindowImage";
import { t } from "@/i18n";
import { ExperimentalDrawIcon, ExperimentalPingIcon, StampIcon, XSmallIcon } from "@/icons";
import { emojiImageURL } from "@/markdown/emojiImage";
import { animateEmoji, useUserSetting } from "@/stores/userSettings";
import { emojiURL } from "@/utils/cdn";
import { rgbHex } from "@/utils/profileColors";
import { EmojiPicker } from "@/views/expression";
import { ColorControls } from "@/views/settings/ProfileColorSettings";
import type { DrawingTool } from "./channel";
import { DrawingEducation } from "./Education";
import { useDrawingTools } from "./preferences";
import "./toolbar.css";

interface Props {
  active: boolean;
  disabled?: string;
  failed: boolean;
  tool: DrawingTool;
  stamps: number;
  educate: boolean;
  channelId: string;
  guildId: string;
  toggle(): void;
}

type Tool = DrawingTool["tool"];
type Picker = "pencil" | "stamp";
const tools = ["pencil", "stamp", "ping"] as const;
const label = { pencil: "MG75to", stamp: "7haKYj", ping: "eVN92/" } as const;
const keys = { pencil: "D", stamp: "S", ping: "P" };

function ToolIcon({ selected, value }: { selected: Tool; value: DrawingTool }) {
  const motion = useReducedMotion();
  const animate = useUserSetting(animateEmoji);
  if (selected === "ping") return <ExperimentalPingIcon size="sm" />;
  if (selected === "pencil") return <span className="drawingPen"><ExperimentalDrawIcon size="sm" />
    <span style={{ backgroundColor: rgbHex(value.color) }} /></span>;
  const { emoji } = value;
  const url = emoji && ("id" in emoji ? emojiURL(emoji.id, animate && !motion && emoji.animated, 32) : emojiImageURL(emoji.unicode));
  return url ? <WindowImage src={url} alt="" width={20} height={20} /> : <StampIcon size="sm" />;
}

function choose(event: KeyboardEvent<HTMLDivElement>) {
  const root = event.currentTarget;
  if (!root.contains(event.target as Node) || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
  const index = buttons.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  event.preventDefault();
  event.stopPropagation();
  const step = event.key === "ArrowLeft" ? -1 : 1;
  buttons[event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + step + buttons.length) % buttons.length]?.focus();
}

function Palette({ color, close }: { color: number; close(): void }) {
  const [revision, reset] = useState(0);
  return <div className="profileColorPicker drawingColors" role="dialog" aria-label={t("WTqQ5e")}>
    <ColorControls key={revision} color={color} onChange={value => useDrawingTools.setState({ color: value })} close={close} />
    <div><TextButton onClick={() => {
      useDrawingTools.setState({ color: undefined });
      reset(n => n + 1);
    }}>{t("Fr1ZLG")}</TextButton><Button size="small" onClick={close}>{t("3Kpyww")}</Button></div>
  </div>;
}

function useKeys(node: React.RefObject<HTMLElement | null>, active: boolean, action: (tool: Tool) => void, escape: () => void) {
  const handle = useEffectEvent((event: globalThis.KeyboardEvent) => {
    const doc = node.current?.ownerDocument;
    if (!event.isTrusted || !doc?.hasFocus() || doc.hidden || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey ||
      event.isComposing || doc.querySelector('[role="dialog"],[role="menu"],[role="alertdialog"]') ||
      doc.activeElement?.closest('input,textarea,select,[contenteditable=true],[role="textbox"]')) return;
    const target = tools.find(t => keys[t] === event.key.toUpperCase());
    if (!target && event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) target ? action(target) : escape();
  });
  useLayoutEffect(() => {
    const view = node.current?.ownerDocument.defaultView;
    if (!active || !view) return;
    view.addEventListener("keydown", handle, true);
    return () => view.removeEventListener("keydown", handle, true);
  }, [node, active]);
}

export function Toolbar({ active, disabled, failed, tool, stamps, channelId, guildId, educate, toggle }: Props) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const entry = useRef<HTMLButtonElement>(null);
  const pencil = useRef<HTMLButtonElement>(null);
  const stamp = useRef<HTMLButtonElement>(null);
  const [picker, setPicker] = useState<Picker>();
  const [inside, setInside] = useState(false);
  const [open, setOpen] = useState(false);
  const expanded = active && (open || !!picker);
  const previous = useRef(stamps);
  useLayoutEffect(() => {
    if (!active) { setPicker(undefined); setOpen(false); }
    else setOpen(true);
  }, [active]);
  useLayoutEffect(() => {
    if (previous.current !== stamps && active) setPicker("stamp");
    previous.current = stamps;
  }, [stamps, active]);
  useEffect(() => {
    if (!expanded || inside || picker) return;
    const timer = setTimeout(() => setOpen(false), 1500);
    return () => clearTimeout(timer);
  }, [expanded, inside, picker, tool]);
  const refs = useMemo(() => [root], []);
  const close = () => setPicker(undefined);
  useClickOutside(refs, close, !!picker, ".menuLayer");
  useEscapeLayer(close, !!picker);
  function select(next: Tool, force = false) {
    if (!active) return;
    setOpen(true);
    useDrawingTools.setState({ tool: next });
    if (next === "ping") close();
    else if (force || next === tool.tool || next === "stamp" && !tool.emoji) setPicker(picker === next && !force ? undefined : next);
    else close();
  }
  useKeys(root, active && !picker, select, () => {
    entry.current?.focus({ preventScroll: true });
    if (expanded) setOpen(false);
    else toggle();
  });
  const title = failed && !disabled ? t("qMPZVd") : t(expanded ? "EqYF6z" : active ? "InWDv7" : "SdXXOA");
  return <div ref={root} className="drawingToolbar" role="toolbar" aria-label={t("SdXXOA")} data-active={active}
    onPointerEnter={() => { setInside(true); if (active) setOpen(true); }} onPointerLeave={() => setInside(false)}
    onFocus={e => { if (active && e.target.matches(":focus-visible")) setOpen(true); }} onKeyDown={choose}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setInside(false); }}
    onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}
    onContextMenu={e => { e.preventDefault(); e.stopPropagation(); }}>
    {expanded && <div id={id} role="group" aria-label={t("InWDv7")} className="drawingChoices">
      {tools.map(value => <Tooltip key={value} shouldShow={!picker} text={<>{t(label[value])} <KeyCombo shortcut={keys[value]} /></>}>
        <button type="button" className="wc-focus-ring" ref={value === "pencil" ? pencil : value === "stamp" ? stamp : undefined}
          aria-label={t(label[value])} aria-keyshortcuts={keys[value]} aria-pressed={tool.tool === value}
          aria-haspopup={value === "ping" ? undefined : "dialog"} aria-expanded={value === "ping" ? undefined : picker === value}
          onClick={() => select(value)} onContextMenu={() => { if (value !== "ping") select(value, true); }}>
          <ToolIcon selected={value} value={tool} />
        </button>
      </Tooltip>)}
    </div>}
    <Tooltip text={disabled ?? title}>
      <span className="drawingEntry"><button type="button" className="wc-focus-ring" ref={entry} disabled={!!disabled}
        aria-label={title} aria-description={disabled} aria-pressed={active && !expanded} aria-expanded={expanded} aria-controls={expanded ? id : undefined}
        onClick={() => { close(); if (active && !expanded) setOpen(true); else toggle(); }}>
        {expanded ? <XSmallIcon size="sm" /> : active ? <ToolIcon selected={tool.tool} value={tool} /> : <ExperimentalDrawIcon size="sm" />}
      </button></span>
    </Tooltip>
    {picker && <AnchoredLayer target={picker === "stamp" ? stamp : pencil} position="top" align="center" spacing={8} nudgeIntoViewport>
      {() => picker === "pencil" ? <Palette color={tool.color} close={close} /> : <div role="dialog" aria-label={t("7haKYj")}>
        <EmojiPicker guildId={guildId} channelId={channelId} onClose={close} onSelect={item => {
          useDrawingTools.setState({ tool: "stamp", emoji: item.id ? { id: item.id, animated: !!item.animated } : { unicode: item.name } });
          close();
        }} />
      </div>}
    </AnchoredLayer>}
    <DrawingEducation target={entry} show={educate && !active && !failed && !disabled} />
  </div>;
}
