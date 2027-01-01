import type { PickerEmoji } from "./emojiData";

export interface Section {
  id: string;
  name: string;
  guildId?: string;
  packIcon?: string;
  packId?: string;
  locked?: boolean;
  trial?: boolean;
  added?: number;
  emojis: PickerEmoji[];
}

export interface Row {
  top: number;
  height: number;
  section: Section;
  start: number;
  count: number;
  toggle?: boolean;
  span: number;
  footer?: "top" | "bottom";
}

export interface Position {
  sectionId: string;
  index: number;
}

export interface GridSize {
  cell: number;
  pitch: number;
  header: number;
  gap: number;
  inset: number;
  end: number;
}

export const COMPACT: GridSize = { cell: 48, pitch: 48, header: 32, gap: 12, inset: 8, end: 8 };
export const COMFORTABLE: GridSize = { ...COMPACT, cell: 56, pitch: 56 };
export const SPACED: GridSize = { cell: 48, pitch: 50, header: 40, gap: 0, inset: 12, end: 72 };
export const NITRO_TOP = 41;
export const NITRO_BOTTOM = 33;
const SEARCH_TOP = 8;

export function layout(sections: Section[], columns: number, collapsed: Set<string>, expanded: Set<string>, bannerHeight = 0, size = COMPACT): Row[] {
  const rows: Row[] = [];
  let top = bannerHeight;
  for (const [i, section] of sections.entries()) {
    const headed = section.id !== "search";
    const header: Row = { top, height: headed ? size.header : SEARCH_TOP, section, start: 0, count: 0, span: 0 };
    rows.push(header);
    top += header.height;
    const open = !collapsed.has(section.id);
    if (open) top = addRows(rows, section, top, columns, expanded.has(section.id), size.pitch);
    const next = sections.at(i + 1);
    if (section.locked && !next?.locked) header.footer = "bottom";
    else if (!section.locked && next?.locked) header.footer = "top";
    if (header.footer) top += header.footer === "top" ? NITRO_TOP : NITRO_BOTTOM;
    else if (open && next) top += size.gap;
    header.span = top - header.top;
  }
  return rows;
}

function addRows(rows: Row[], section: Section, start: number, columns: number, expanded: boolean, cell: number): number {
  let top = start;
  const toggle = section.locked === true && section.guildId != null && section.emojis.length > columns * 3;
  const count = !toggle ? section.emojis.length : expanded ? section.emojis.length + 1 : columns * 3;
  for (let index = 0; index < count; index += columns) {
    rows.push({ top, height: cell, section, start: index, count: Math.min(columns, count - index), span: 0, toggle: toggle && index + columns >= count });
    top += cell;
  }
  return top;
}

export function rowAt(rows: Row[], position: Position | null): number {
  if (position == null) return -1;
  return rows.findIndex((r) => r.section.id === position.sectionId && position.index >= r.start && position.index < r.start + r.count);
}

export function move(rows: Row[], position: Position | null, key: string, ctrl = false): Position | null {
  let row = rowAt(rows, position);
  let column = position != null && row >= 0 ? position.index - rows[row].start : 0;
  const last = key === "End";
  if (row < 0 || (ctrl && (key === "Home" || last))) {
    row = last ? rows.findLastIndex((r) => r.count > 0) : rows.findIndex((r) => r.count > 0);
    if (row < 0) return null;
    column = last ? rows[row].count - 1 : 0;
  } else if (key === "Home" || last) {
    column = last ? rows[row].count - 1 : 0;
  } else {
    const horizontal = key === "ArrowLeft" || key === "ArrowRight";
    const direction = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
    if (horizontal) column += direction;
    if (!horizontal || column < 0 || column >= rows[row].count) {
      do row += direction; while (rows[row]?.count === 0);
      if (rows[row] == null) return position;
      column = horizontal ? (direction < 0 ? rows[row].count - 1 : 0) : Math.min(column, rows[row].count - 1);
    }
  }
  return { sectionId: rows[row].section.id, index: rows[row].start + column };
}
