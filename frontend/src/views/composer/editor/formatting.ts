import { markdownLeaves } from "./markdown";

const markers = {
  bold: "**", italics: "*", underline: "__", strikethrough: "~~", inlineCode: "`", spoiler: "||",
};
type InlineFormat = keyof typeof markers;
export type Format = InlineFormat | "blockQuote";
type SelectionEdit = { value: string; start: number; caret: number };
type Pair = { open: number; close: number; width: number };

const formats = new Map(Object.entries(markers).map(([format, marker]) => [marker, format as InlineFormat]));
formats.set("_", "italics");
const syntax = new Set("*_~`|");

function inlinePairs(value: string, start: number, end: number) {
  const pairs = new Map<InlineFormat, Pair>();
  let left = start;
  let right = end;
  while (left > 0 && syntax.has(value[left - 1])) left--;
  while (right < value.length && syntax.has(value[right])) right++;
  let innerStart = start;
  let innerEnd = end;
  while (innerStart < end && syntax.has(value[innerStart])) innerStart++;
  while (innerEnd > start && syntax.has(value[innerEnd - 1])) innerEnd--;
  if (left === innerStart || innerEnd === right) return pairs;

  if (start === end) {
    const char = value[start];
    if (char !== value[start - 1]) return pairs;
    let open = start - 1;
    let close = start + 1;
    while (value[open - 1] === char) open--;
    while (value[close] === char) close++;
    const width = start - open;
    if (width > 2 || width !== close - start) return pairs;
    const format = formats.get(value.slice(open, start));
    if (!format) return pairs;
    left = open;
    right = close;
    pairs.set(format, { open, close: start, width });
  }
  const stack: { marker: string; offset: number }[] = [];
  let offset = 0;
  for (const leaf of markdownLeaves(value)) {
    if (offset >= right) break;
    const marker = leaf.content;
    const at = offset;
    offset += marker.length;
    if (start === end && offset > left && leaf.literal) {
      pairs.clear();
      return pairs;
    }
    if (leaf.boundary !== "inline" && !leaf.className?.endsWith("mdSyntax")) continue;
    const format = formats.get(marker);
    if (!format) continue;
    const top = stack.at(-1);
    if (top?.marker !== marker) {
      stack.push({ marker, offset: at });
      continue;
    }
    stack.pop();
    const open = top.offset;
    if (start === end) {
      if (open < left && offset > left) pairs.clear();
      continue;
    }
    if (open < left || open + marker.length > innerStart || at < innerEnd || offset > right) continue;
    if (ambiguous(value, open) || ambiguous(value, at)) continue;
    pairs.set(format, { open, close: at, width: marker.length });
  }
  if (start === end && (stack.at(-1)?.offset ?? -1) >= left) pairs.clear();
  return pairs;
}

function ambiguous(value: string, at: number): boolean {
  const char = value[at];
  const limit = char === "*" || char === "_" ? 3 : char === "`" ? 1 : 2;
  let left = at;
  while (left > 0 && value[left - 1] === char && at - left < limit) left--;
  for (let i = at + 1; i <= left + limit; i++) if (value[i] !== char) return false;
  return true;
}

function lineStart(value: string, at: number) {
  return at === 0 ? 0 : value.lastIndexOf("\n", at - 1) + 1;
}

function allQuoted(value: string, first: number, end: number): boolean {
  for (let at = first; at <= end;) {
    if (!value.startsWith("> ", at)) return false;
    const next = value.indexOf("\n", at);
    if (next === -1) break;
    at = next + 1;
  }
  return true;
}

export function activeFormats(value: string, start: number, end: number): ReadonlySet<Format> {
  const active = new Set<Format>(inlinePairs(value, start, end).keys());
  if (allQuoted(value, lineStart(value, start), end)) active.add("blockQuote");
  return active;
}

function prefixLines(value: string, start: number, end: number, first: number, prefix: "> " | "  ", remove: boolean): SelectionEdit {
  let from = 0;
  let text = "";
  let anchor = start;
  let caret = end;
  for (let at = first; at <= end;) {
    const present = value.startsWith(prefix, at);
    if (remove ? present : prefix === "  " || !present) {
      text += value.slice(from, at);
      if (remove) {
        from = at + prefix.length;
        if (at <= start) anchor -= Math.min(prefix.length, start - at);
        caret -= Math.min(prefix.length, end - at);
      } else {
        text += prefix;
        from = at;
        if (at < start || (at === start && prefix === "> ")) anchor += prefix.length;
        if (at < end || prefix === "> ") caret += prefix.length;
      }
    }
    const next = value.indexOf("\n", at);
    if (next === -1) break;
    at = next + 1;
  }
  return { value: text + value.slice(from), start: anchor, caret };
}

export function toggleFormat(value: string, start: number, end: number, format: Format): SelectionEdit {
  if (format === "blockQuote") {
    const first = lineStart(value, start);
    return prefixLines(value, start, end, first, "> ", allQuoted(value, first, end));
  }
  const pair = inlinePairs(value, start, end).get(format);
  if (pair) {
    const { open, close, width } = pair;
    const remap = (at: number) => at - Math.min(width, Math.max(0, at - open)) - Math.min(width, Math.max(0, at - close));
    return {
      value: value.slice(0, open) + value.slice(open + width, close) + value.slice(close + width),
      start: remap(start), caret: remap(end),
    };
  }
  const marker = markers[format];
  return {
    value: value.slice(0, start) + marker + value.slice(start, end) + marker + value.slice(end),
    start: start + marker.length, caret: end + marker.length,
  };
}

function inCodeBody(value: string, first: number, end: number): boolean {
  if (!value.includes("```")) return false;
  const newline = value.indexOf("\n", end);
  let offset = 0;
  let open = false;
  for (const leaf of markdownLeaves(value)) {
    if (leaf.boundary === "block") {
      if (offset >= first) return open && newline !== -1 && offset > newline;
      open = !open;
    }
    offset += leaf.content.length;
  }
  return open;
}

export function indentCode(value: string, start: number, end: number, outdent: boolean): SelectionEdit | undefined {
  const first = lineStart(value, start);
  if (!inCodeBody(value, first, end)) return undefined;
  if (start === end && !outdent) {
    return { value: value.slice(0, start) + "  " + value.slice(start), start: start + 2, caret: start + 2 };
  }
  return prefixLines(value, start, end, first, "  ", outdent);
}
