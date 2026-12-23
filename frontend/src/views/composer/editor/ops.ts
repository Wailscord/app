import { atomicRanges } from "./tokens";

export interface EditResult {
  value: string;
  caret: number;
}

export function replaceRange(value: string, start: number, end: number, text: string): EditResult {
  return { value: value.slice(0, start) + text + value.slice(end), caret: start + text.length };
}

export function snapRange(value: string, start: number, end: number, ranges = atomicRanges(value)): [number, number] {
  let a = start;
  let b = end;
  for (const r of ranges) {
    if (r.start < a && r.end > a) a = r.start;
    if (r.start < b && r.end > b) b = r.end;
  }
  return [a, b];
}

export function snapCaret(value: string, caret: number, ranges = atomicRanges(value)): number {
  for (const r of ranges) if (caret > r.start && caret < r.end) return caret - r.start < r.end - caret ? r.start : r.end;
  return caret;
}

export type DeleteUnit = "char" | "word" | "line";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function overflowStart(value: string, limit: number, ranges = atomicRanges(value)) {
  const start = graphemes.segment(value).containing(limit)?.index ?? value.length;
  return snapRange(value, start, value.length, ranges)[0];
}

function graphemeBefore(value: string, caret: number): number {
  return graphemes.segment(value).containing(caret - 1)?.index ?? 0;
}

function graphemeAfter(value: string, caret: number): number {
  const next = graphemes.segment(value).containing(caret);
  return next == null ? caret : next.index + next.segment.length;
}

function wordBefore(value: string, caret: number): number {
  let i = caret;
  while (i > 0 && /\s/.test(value[i - 1]) && value[i - 1] !== "\n") i--;
  while (i > 0 && !/\s/.test(value[i - 1])) i--;
  return i === caret && caret > 0 ? caret - 1 : i;
}

function wordAfter(value: string, caret: number): number {
  let i = caret;
  while (i < value.length && /\s/.test(value[i]) && value[i] !== "\n") i++;
  while (i < value.length && !/\s/.test(value[i])) i++;
  return i === caret && caret < value.length ? caret + 1 : i;
}

export function deleteAt(value: string, caret: number, forward: boolean, unit: DeleteUnit, ranges = atomicRanges(value)): EditResult {
  let other: number;
  if (unit === "line") other = forward ? value.indexOf("\n", caret) : value.lastIndexOf("\n", caret - 1) + 1;
  else if (unit === "word") other = forward ? wordAfter(value, caret) : wordBefore(value, caret);
  else other = forward ? graphemeAfter(value, caret) : graphemeBefore(value, caret);
  if (other < 0) other = value.length;
  if (unit === "line" && other === caret) other = forward ? Math.min(value.length, caret + 1) : Math.max(0, caret - 1);
  const [a, b] = snapRange(value, Math.min(caret, other), Math.max(caret, other), ranges);
  return replaceRange(value, a, b, "");
}
