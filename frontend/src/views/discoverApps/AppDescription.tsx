import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/common";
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
    {(expanded || overflow) && <Button variant="link" size="small" aria-expanded={expanded} icon={picker ? Chevron : undefined}
      iconPosition="end" onClick={() => setExpanded(!expanded)}>{t(expanded ? "u4YJ8g" : "N/tajD")}</Button>}
  </div>;
}
