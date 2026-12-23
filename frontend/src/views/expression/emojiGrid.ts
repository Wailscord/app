import type { PickerEmoji } from "./emojiData";

export interface Section {
  id: string;
  name: string;
  guildId?: string;
  packIcon?: string;
  packId?: string;
  locked?: boolean;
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
}

export interface Position {
  sectionId: string;
  index: number;
}

export const CELL = 48;
export const HEADER = 32;

export function layout(sections: Section[], columns: number, collapsed: Set<string>, expanded: Set<string>, bannerHeight = 0, cell = CELL): Row[] {
  const rows: Row[] = [];
  let top = bannerHeight;
  for (const section of sections) {
    rows.push({ top, height: HEADER, section, start: 0, count: 0 });
    top += HEADER;
    if (collapsed.has(section.id)) continue;
    const toggle = section.locked === true && section.emojis.length > columns * 3;
    const count = toggle ? (expanded.has(section.id) ? section.emojis.length + 1 : columns * 3) : section.emojis.length;
    for (let start = 0; start < count; start += columns) {
      rows.push({ top, height: cell, section, start, count: Math.min(columns, count - start), toggle: toggle && start + columns >= count });
      top += cell;
    }
    top += 12;
  }
  return rows;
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
