import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { codeLanguage } from "./codeLanguages";
import type { ThemedSpan } from "@discord/arborium-rt-wasm";
import type { SyntaxRequest } from "./syntax";
import "./syntax.css";

export { languages } from "./codeLanguages";

const Ansi = lazy(() => import("./Ansi"));

type Job = { request: SyntaxRequest; paint: (spans: ThemedSpan[]) => void };
const pending = new Set<Job>();
let active: Job | undefined;
let worker: Worker | undefined;
let timeout: number;

function runNext() {
  if (active) return;
  const job = pending.values().next().value;
  if (!job) {
    worker?.terminate();
    worker = undefined;
    return;
  }
  active = job;
  try {
    worker ??= new Worker(new URL("./syntax.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<ThemedSpan[] | null>) => finish(job, data);
    worker.onerror = worker.onmessageerror = () => finish(job, null);
    timeout = window.setTimeout(() => finish(job, null), 3000);
    worker.postMessage(job.request);
  } catch {
    pending.clear();
    finish(job, null);
  }
}

function finish(job: Job, spans: ThemedSpan[] | null) {
  if (active !== job) return;
  active = undefined;
  pending.delete(job);
  window.clearTimeout(timeout);
  if (spans) job.paint(spans);
  else {
    worker?.terminate();
    worker = undefined;
  }
  queueMicrotask(runNext);
}

function Syntax({ text, grammar }: SyntaxRequest) {
  const revision = useMemo(() => Symbol(), [text, grammar]);
  const [result, setResult] = useState<{ revision: symbol; spans: ThemedSpan[] }>();
  useEffect(() => {
    const job: Job = { request: { text, grammar }, paint: (spans) => setResult({ revision, spans }) };
    pending.add(job);
    if (pending.size === 1) queueMicrotask(runNext);
    return () => {
      pending.delete(job);
      if (active === job) finish(job, null);
    };
  }, [text, grammar, revision]);

  if (result?.revision !== revision || !result.spans.length) return text;
  const children: ReactNode[] = [];
  let offset = 0;
  for (const { start, end, tag } of result.spans) {
    if (start > offset) children.push(text.slice(offset, start));
    children.push(<span key={start} className={`syntax-${tag}`}>{text.slice(start, end)}</span>);
    offset = end;
  }
  if (offset < text.length) children.push(text.slice(offset));
  return children;
}

export function Code({ text, language, className }: { text: string; language: string; className?: string }) {
  const grammar = codeLanguage(language, text);
  if (!grammar) return <code className={className}>{text}</code>;
  return (
    <code className={`${className ? `${className} ` : ""}language-${grammar}`}>
      {grammar === "ansi"
        ? <Suspense fallback={text}><Ansi text={text} /></Suspense>
        : <Syntax text={text} grammar={grammar} />}
    </code>
  );
}
