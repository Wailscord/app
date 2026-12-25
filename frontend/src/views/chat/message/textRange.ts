export type TextPoint = [node: Node, offset: number];
export interface TextEdge { x: number; top: number; bottom: number; rtl: boolean }
export interface TextEdges { start: TextEdge; end: TextEdge }

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high));

function inlineNodes(range: Range): (Text | HTMLImageElement)[] {
  const root = range.commonAncestorContainer;
  if (root instanceof Text) return [root];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const nodes: (Text | HTMLImageElement)[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if ((node instanceof Text || node instanceof HTMLImageElement) && range.intersectsNode(node)) nodes.push(node);
  }
  return nodes;
}

function edgeIn(node: Text | HTMLImageElement, range: Range, end: boolean): TextEdge | undefined {
  if (!node.parentElement || getComputedStyle(node.parentElement).userSelect === "none") return;
  const probe = document.createRange();
  let rtl = false;
  if (node instanceof Text) {
    const from = node === range.startContainer ? range.startOffset : 0;
    const to = node === range.endContainer ? range.endOffset : node.length;
    if (from >= to) return;
    const at = end ? to - 1 : from;
    probe.setStart(node, at);
    probe.setEnd(node, at + 1);
    rtl = RTL.test(node.data[at]);
  } else probe.selectNode(node);
  const rect = [...probe.getClientRects()].at(end ? -1 : 0);
  return rect?.height ? { x: end === rtl ? rect.left : rect.right, top: rect.top, bottom: rect.bottom, rtl } : undefined;
}

export function textEdges(range: Range): TextEdges | undefined {
  const nodes = inlineNodes(range);
  const find = (candidates: typeof nodes, end: boolean) => {
    for (const node of candidates) {
      const edge = edgeIn(node, range, end);
      if (edge) return edge;
    }
  };
  const start = find(nodes, false);
  const end = start && find(nodes.toReversed(), true);
  return end && { start, end };
}

export function selectedRange(content: HTMLElement): Range | undefined {
  const selection = document.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed || !content.isConnected) return;
  const range = selection.getRangeAt(0);
  return content.contains(range.commonAncestorContainer) ? range : undefined;
}

export function selectAllText(content: HTMLElement): void {
  const range = document.createRange();
  range.selectNodeContents(content);
  const edited = content.querySelector(":scope > .isEdited");
  if (edited) range.setEndBefore(edited.previousSibling ?? edited);
  document.getSelection()?.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset);
}

export function textPointAt(content: HTMLElement, x: number, y: number): TextPoint | undefined {
  const box = content.getBoundingClientRect();
  const caret = document.caretRangeFromPoint(clamp(x, box.left + 1, box.right - 1), clamp(y, box.top + 1, box.bottom - 1));
  return caret && content.contains(caret.startContainer) ? [caret.startContainer, caret.startOffset] : undefined;
}

export function selectBetween(anchor: TextPoint, focus: TextPoint): void {
  const range = document.createRange();
  range.setStart(...anchor);
  range.collapse(true);
  if (range.comparePoint(...focus) < 0) range.setStart(...focus);
  else range.setEnd(...focus);
  if (textEdges(range)) document.getSelection()?.setBaseAndExtent(...anchor, ...focus);
}
