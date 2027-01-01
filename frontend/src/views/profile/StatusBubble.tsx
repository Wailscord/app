import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { cx, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Emoji } from "@/discord/types";
import { ChevronSmallDownIcon } from "@/icons";
import { t } from "@/i18n";
import { StatusEmoji } from "@/views/members/ActivityStatus";
import "./statusBubble.css";

type StatusText = { emoji?: Pick<Emoji, "id" | "name" | "animated"> | null; text?: string | null; placeholder?: string };

export function StatusContent({ emoji, text, placeholder, maxHeight }: StatusText & { maxHeight?: number }) {
  return <div className="up-statusOuter"><div className="up-statusInner"><div className="up-statusContent" style={{ maxHeight }}>
    {emoji && <StatusEmoji emoji={emoji} animate className="up-statusEmoji" />}
    {text ? <Text variant="body-sm/normal" tag="span" color="none" className="up-statusText">{text}</Text> :
      !emoji && placeholder && <Text variant="body-sm/normal" tag="span" color="text-muted" className="up-statusText up-statusPrompt">{placeholder}</Text>}
  </div></div></div>;
}

function useExpansion({ emoji, text }: StatusText) {
  const reference = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const reduced = useReducedMotion();
  const [heights, setHeights] = useState<{ short: number; full: number }>();
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(true);
  useLayoutEffect(() => {
    const content = reference.current?.querySelector(".up-statusContent");
    setExpanded(false);
    setClamped(true);
    setHeights(content && content.scrollHeight > content.clientHeight + 1 ? { short: content.clientHeight, full: content.scrollHeight } : undefined);
  }, [text, emoji?.id, emoji?.name]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  function expand(open: boolean) {
    if (!heights) return;
    window.clearTimeout(timer.current);
    setExpanded(open);
    timer.current = window.setTimeout(() => setClamped(!open), reduced ? 0 : open ? 300 : 150);
  }
  return { reference, expandable: !!heights, expanded, clamped, expand, maxHeight: heights && (expanded ? heights.full : heights.short) };
}

interface BubbleProps extends StatusText {
  label: string;
  raised?: boolean;
  editable?: boolean;
  ref?: Ref<HTMLDivElement>;
  toolbar?(expandable: boolean): ReactNode;
  onVisible?(visible: boolean): void;
}

export function StatusBubble({ label, raised, editable, ref, toolbar, onVisible, emoji, text }: BubbleProps) {
  const id = useId();
  const { reference, expandable, expanded, clamped, expand, maxHeight } = useExpansion({ emoji, text });
  function hover(over: boolean) {
    onVisible?.(over);
    expand(over);
  }
  return <>
    <div ref={reference} className="up-statusReference" aria-hidden><StatusContent emoji={emoji} text={text} /></div>
    <div ref={ref} className={cx("up-statusBubble", editable && "is-editable", expandable && "is-expandable", expanded && "is-expanded", !clamped && "is-unclamped", raised && "is-raised")}
      onMouseEnter={() => hover(true)} onMouseLeave={() => hover(false)}
      onFocus={() => onVisible?.(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) onVisible?.(false); }}>
      <div id={id} role="group" aria-label={label}><StatusContent emoji={emoji} text={text} maxHeight={maxHeight} /></div>
      {toolbar?.(expandable)}
      {expandable && <button type="button" className="up-statusToggle wc-focus-ring" aria-controls={id} aria-expanded={expanded} aria-label={t(expanded ? "fFaN1b" : "xPkLPy")}
        onClick={() => expand(!expanded)}><ChevronSmallDownIcon size="xs" color="currentColor" /></button>}
    </div>
  </>;
}
