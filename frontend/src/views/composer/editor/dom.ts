const ZW = "\u200B";

function html(node: Node | null | undefined): node is HTMLElement {
  return !!node && node instanceof (node.ownerDocument?.defaultView ?? window).HTMLElement;
}

function segOf(node: Node, root: HTMLElement): HTMLElement | null {
  const el = html(node) ? node : node.parentElement;
  const seg = el?.closest<HTMLElement>("[data-len]") ?? null;
  return seg != null && root.contains(seg) ? seg : null;
}

function segEnd(el: Element | null | undefined): number | null {
  if (!html(el) || el.dataset.start == null) return null;
  return Number(el.dataset.start) + Number(el.dataset.len ?? 0);
}

export function domToOffset(root: HTMLElement, node: Node, offset: number): number {
  const seg = segOf(node, root);
  if (seg != null && seg.dataset.line == null) {
    const start = Number(seg.dataset.start);
    const len = Number(seg.dataset.len);
    if (seg.dataset.zw != null) return start;
    if (seg.dataset.pill != null) return node === seg && offset === 0 ? start : start + len;
    if (node.nodeType === Node.TEXT_NODE) return start + Math.min(offset, len);
    return offset === 0 ? start : start + len;
  }
  const el = html(node) ? node : node.parentElement;
  const line = el?.closest<HTMLElement>("[data-line]");
  if (line != null && root.contains(line)) {
    const lineStart = Number(line.dataset.start);
    if (node !== line || offset === 0) return lineStart;
    return segEnd(line.childNodes[offset - 1] as Element) ?? lineStart;
  }
  const lines = root.querySelectorAll<HTMLElement>("[data-line]");
  if (lines.length === 0) return 0;
  const target = lines[Math.min(offset, lines.length - 1)];
  const start = Number(target.dataset.start);
  return offset >= lines.length ? start + Number(target.dataset.len) : start;
}

export function selectionRange(root: HTMLElement): [number, number] | null {
  const sel = root.ownerDocument.getSelection();
  if (sel == null || sel.rangeCount === 0 || !root.contains(sel.anchorNode) || !root.contains(sel.focusNode)) return null;
  const r = sel.getRangeAt(0);
  const a = domToOffset(root, r.startContainer, r.startOffset);
  const b = domToOffset(root, r.endContainer, r.endOffset);
  return [Math.min(a, b), Math.max(a, b)];
}

export function placeSelection(el: HTMLElement, start: number, end = start) {
  const sel = el.ownerDocument.getSelection();
  const a = offsetToDom(el, start);
  if (!sel || !a) return;
  if (start === end) return sel.collapse(a.node, a.offset);
  const b = offsetToDom(el, end);
  if (b) sel.setBaseAndExtent(a.node, a.offset, b.node, b.offset);
}

export function offsetToDom(root: HTMLElement, off: number): { node: Node; offset: number } | null {
  for (const line of root.querySelectorAll<HTMLElement>("[data-line]")) {
    const start = Number(line.dataset.start);
    if (off < start || off > start + Number(line.dataset.len)) continue;
    let fallback: { node: Node; offset: number } = { node: line, offset: 0 };
    for (const seg of line.querySelectorAll<HTMLElement>(":scope > [data-len]")) {
      const s = Number(seg.dataset.start);
      const len = Number(seg.dataset.len);
      const text = seg.firstChild?.nodeType === Node.TEXT_NODE ? seg.firstChild : null;
      if (seg.dataset.zw != null && s === off && text != null) fallback = { node: text, offset: 1 };
      else if (seg.dataset.pill == null && seg.dataset.zw == null && text != null && off >= s && off <= s + len) return { node: text, offset: off - s };
    }
    return fallback;
  }
  return null;
}

export function readValue(root: HTMLElement): string {
  const lines: string[] = [];
  for (const line of root.querySelectorAll<HTMLElement>("[data-line]")) {
    let text = "";
    for (const child of line.childNodes) {
      if (html(child) && child.dataset.raw != null) text += child.dataset.raw;
      else if (html(child) && child.dataset.zw != null) text += (child.textContent ?? "").replace(ZW, "");
      else text += child.textContent ?? "";
    }
    lines.push(text);
  }
  return lines.join("\n");
}

export function readCaret(root: HTMLElement): number | null {
  const sel = root.ownerDocument.getSelection();
  if (!sel?.focusNode || !root.contains(sel.focusNode)) return null;
  const before = root.ownerDocument.createRange();
  before.setStart(root, 0);
  before.setEnd(sel.focusNode, sel.focusOffset);
  const copy = root.ownerDocument.createElement("div");
  copy.append(before.cloneContents());
  return readValue(copy).length;
}

export const ZERO_WIDTH = ZW;
