import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cx, Text } from "@/components/common";
import type { Emoji } from "@/discord/types";
import { ChevronSmallDownIcon } from "@/icons";
import { t } from "@/i18n";
import { StatusEmoji } from "@/views/members/ActivityStatus";
import "./statusBubble.css";

type StatusText = { emoji?: Pick<Emoji, "id" | "name" | "animated"> | null; text?: string | null; placeholder?: string };

export function StatusContent({ emoji, text, placeholder }: StatusText) {
  return <div className="up-statusOuter"><div className="up-statusInner"><div className="up-statusContent">
    {emoji && <StatusEmoji emoji={emoji} animate className="up-statusEmoji" />}
    {text ? <Text variant="body-sm/normal" tag="span" color="none" className="up-statusText">{text}</Text> :
      !emoji && placeholder && <Text variant="body-sm/normal" tag="span" color="text-muted" className="up-statusText up-statusPrompt">{placeholder}</Text>}
  </div></div></div>;
}

export function StatusBubble({ label, raised, toolbar, onVisible, emoji, text }: StatusText & {
  label: string; raised?: boolean; toolbar?: ReactNode; onVisible?(visible: boolean): void;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [long, setLong] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    const content = root.current?.querySelector(".up-statusContent");
    setExpanded(false);
    setLong(!!content && content.scrollHeight > content.clientHeight + 1);
    return () => window.clearTimeout(timer.current);
  }, [text, emoji?.id, emoji?.name]);
  function hover(over: boolean) {
    window.clearTimeout(timer.current);
    onVisible?.(over);
    if (over && long) timer.current = window.setTimeout(() => setExpanded(true), 300);
    else setExpanded(false);
  }
  return <div ref={root} className={cx("up-statusBubble", expanded && "up-statusExpanded", raised && "up-statusRaised")} onMouseEnter={() => hover(true)} onMouseLeave={() => hover(false)}
    onFocus={() => onVisible?.(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) onVisible?.(false); }}>
    <div id={id} role="group" aria-label={label}><StatusContent emoji={emoji} text={text} /></div>
    {toolbar}
    {long && <button type="button" className="up-statusToggle wc-focus-ring" aria-controls={id} aria-expanded={expanded} aria-label={t(expanded ? "fFaN1b" : "xPkLPy")}
      onClick={() => setExpanded(!expanded)}><ChevronSmallDownIcon size="xs" color="currentColor" /></button>}
  </div>;
}
