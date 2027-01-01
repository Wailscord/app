import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Anchor, Heading, Text, TextButton, cx } from "@/components/common";
import { t } from "@/i18n";
import { contentLink } from "@/markdown/links";
import { descriptionRuns, type DescriptionHeading, type DescriptionRun } from "./descriptionRuns";

const headings: Record<DescriptionHeading, { level: 2 | 3 | 4 | 5; variant: "heading-lg/semibold" | "heading-sm/semibold" | "heading-xs/semibold" }> = {
  h1: { level: 2, variant: "heading-lg/semibold" }, h2: { level: 3, variant: "heading-sm/semibold" },
  h3: { level: 4, variant: "heading-xs/semibold" }, h4: { level: 5, variant: "heading-xs/semibold" },
};

function Run({ run }: { run: DescriptionRun }) {
  let text = run.italic ? <em>{run.text}</em> : <>{run.text}</>;
  if (run.underline) text = <u>{text}</u>;
  if (run.link) text = <Anchor {...contentLink(run.link)}>{text}</Anchor>;
  if (run.heading) return <Heading {...headings[run.heading]}>{text}</Heading>;
  return run.bold ? <Text tag="strong" variant="body-md/semibold" color="currentColor">{text}</Text> : text;
}

export function GameDescription({ description, lines }: { description: string; lines: number }) {
  const runs = useMemo(() => descriptionRuns(description), [description]);
  const text = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"full" | "collapsed" | "expanded">("full");
  useEffect(() => {
    const node = text.current;
    if (!node) return;
    const observer = new ResizeObserver(() => {
      const overflows = node.scrollHeight - node.clientHeight > 1;
      setState((current) => current === "expanded" ? current : overflows ? "collapsed" : "full");
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [description, lines]);
  if (!runs.length) return null;
  const expanded = state === "expanded";
  return <div className="gameProfileDescription" onFocusCapture={({ target }) => {
    const box = text.current?.getBoundingClientRect(), link = target.getBoundingClientRect();
    if (state === "collapsed" && box && target.matches("a:focus-visible") && link.bottom > box.bottom + 1) setState("expanded");
  }}>
    <div ref={text} className={cx("body-md/medium", "gameProfileDescriptionText", !expanded && "gameProfileDescriptionClamped")} style={{ "--description-lines": lines } as CSSProperties}>
      {runs.map((run, index) => <Run key={index} run={run} />)}
    </div>
    {state !== "full" && <TextButton aria-expanded={expanded} onClick={() => {
      setState(expanded ? "collapsed" : "expanded");
      if (expanded) text.current?.scrollIntoView({ block: "nearest" });
    }}>{t(expanded ? "6MwJo/" : "lBeKY2")}</TextButton>}
  </div>;
}
