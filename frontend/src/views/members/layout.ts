import type { GroupRow, MemberListRow } from "@/stores";

export const MEMBER_ROW_HEIGHT = 42;
export const MEMBER_SECTION_HEIGHT = 42;
export const MEMBER_LIST_PADDING_BOTTOM = 10;

export interface SectionLayout {
  group: GroupRow;
  listIndex: number;
  top: number;
}

export interface ListLayout {
  sections: SectionLayout[];
  height: number;
  rowHeight: number;
  sectionHeight: number;
}

export type VisibleItem =
  | { kind: "section"; section: number; top: number }
  | { kind: "row"; section: number; row: number; listIndex: number; top: number };

export function buildLayout(
  groups: readonly GroupRow[],
  sectionHeight = MEMBER_SECTION_HEIGHT,
  rowHeight = MEMBER_ROW_HEIGHT,
  paddingBottom = MEMBER_LIST_PADDING_BOTTOM,
): ListLayout {
  let top = 0;
  let listIndex = 0;
  const sections = groups.map((group) => {
    const section: SectionLayout = { group, listIndex: group.index ?? listIndex, top };
    top += sectionHeight + group.count * rowHeight;
    listIndex = section.listIndex + group.count + 1;
    return section;
  });
  return { sections, height: top + paddingBottom, rowHeight, sectionHeight };
}

function lastSectionAtOrAbove(sections: readonly SectionLayout[], y: number): number {
  let lo = 0;
  let hi = sections.length - 1;
  let found = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sections[mid].top <= y) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

export function visibleItems(layout: ListLayout, scrollTop: number, height: number, overscan = 0): VisibleItem[] {
  const { sections, rowHeight, sectionHeight } = layout;
  if (sections.length === 0) return [];
  const start = Math.max(0, scrollTop - overscan);
  const end = scrollTop + height + overscan;
  const out: VisibleItem[] = [];
  for (let s = lastSectionAtOrAbove(sections, start); s < sections.length; s++) {
    const section = sections[s];
    if (section.top >= end) break;
    if (section.top + sectionHeight > start) out.push({ kind: "section", section: s, top: section.top });
    const rowsTop = section.top + sectionHeight;
    const first = Math.max(0, Math.floor((start - rowsTop) / rowHeight));
    const last = Math.min(section.group.count - 1, Math.ceil((end - rowsTop) / rowHeight) - 1);
    for (let row = first; row <= last; row++) {
      out.push({ kind: "row", section: s, row, listIndex: section.listIndex + 1 + row, top: rowsTop + row * rowHeight });
    }
  }
  return out;
}

export function memberAt(rows: readonly (MemberListRow | undefined)[], listIndex: number): string | undefined {
  const row = rows[listIndex];
  return row?.type === "MEMBER" ? row.userId : undefined;
}
