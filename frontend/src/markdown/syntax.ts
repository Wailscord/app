import { GRAMMARS, loadArboriumRuntime, type BundledGrammarId, type Grammar, type Runtime, type ThemedSpan } from "@discord/arborium-rt-wasm";

export type SyntaxRequest = { grammar: BundledGrammarId; text: string };

let runtime: Runtime | undefined;
const loaded = new Map<string, Grammar>();

async function load(id: BundledGrammarId) {
  const existing = loaded.get(id);
  if (existing) return existing;
  runtime ??= await loadArboriumRuntime();
  const grammar = await runtime.loadGrammar(GRAMMARS[id]);
  loaded.set(id, grammar);
  return grammar;
}

function nonOverlapping(spans: ThemedSpan[], length: number) {
  if (spans.every((s, i) => s.end <= length && s.start < s.end && (!i || s.start >= spans[i - 1].end))) return spans;
  const open: ThemedSpan[] = [];
  const result: ThemedSpan[] = [];
  let position = 0;
  function advance(to: number) {
    for (let current = open.at(-1); current; current = open.at(-1)) {
      const end = Math.min(to, current.end);
      if (end > position) {
        result.push({ start: position, end, tag: current.tag });
        position = end;
      }
      if (current.end > to) break;
      open.pop();
    }
    position = to;
  }
  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  for (const span of spans) {
    if (span.start >= length) break;
    advance(span.start);
    open.push(span);
  }
  advance(length);
  return result;
}

export async function tokenize({ grammar, text }: SyntaxRequest): Promise<ThemedSpan[]> {
  const primary = await load(grammar);
  const source = text.endsWith("\n") ? text : `${text}\n`;
  let budget = 8;
  for (let depth = 0; ; depth++) {
    const session = primary.createSession();
    let result;
    try {
      session.setText(source);
      result = session.highlightToSpans();
    } finally {
      session.free();
    }
    const before = budget;
    if (depth < 3 && budget) {
      for (const id of result.missingInjections) {
        if (loaded.has(id) || !Object.hasOwn(GRAMMARS, id)) continue;
        await load(id as BundledGrammarId);
        if (--budget === 0) break;
      }
    }
    if (budget === before) return nonOverlapping(result.spans, text.length);
  }
}
