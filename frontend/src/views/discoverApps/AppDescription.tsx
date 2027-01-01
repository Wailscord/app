import { useEffect, useMemo, useRef, useState } from "react";
import { Clickable, Text } from "@/components/common";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallUpIcon } from "@/icons";
import { Markdown, parseBio } from "@/markdown";

export function AppDescription({ description, picker }: { description: string; picker?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const nodes = useMemo(() => parseBio(description), [description]);
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setOverflow(el.scrollHeight > el.clientHeight + 1));
    observer.observe(el);
    return () => observer.disconnect();
  }, [description]);
  const Chevron = expanded ? ChevronSmallUpIcon : ChevronSmallDownIcon;
  return <div className="apps-bioContainer">
    <div className="markup apps-bio" ref={body} data-expanded={expanded}><Markdown nodes={nodes} /></div>
    {(expanded || overflow) && <Clickable className="apps-bioToggle wc-focus-ring" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <Text tag="span" variant="body-sm/semibold" color="text-brand">{t(expanded ? "u4YJ8g" : "N/tajD")}</Text>{picker && <Chevron size="xs" color="var(--text-brand)" />}</Clickable>}
  </div>;
}
