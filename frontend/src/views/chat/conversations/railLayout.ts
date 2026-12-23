import type { ChannelConversation } from "@/stores/conversations";
import { compareIds } from "@/utils/snowflake";

type Entry = Pick<ChannelConversation, "id" | "startId">;

export function railKeyTarget(key: string, active: number, count: number) {
  switch (key) {
    case "ArrowUp": return Math.max(0, active - 1);
    case "ArrowDown": return Math.min(count - 1, active + 1);
    case "Home": return 0;
    case "End": return count - 1;
  }
}

export function railLayout<T extends Entry>(rows: readonly T[], anchorId: string | null, selectedId?: string, keyboardId?: string) {
  const last = rows.length - 1;
  const selected = selectedId ? rows.findIndex((row) => row.id === selectedId) : -1;
  const keyboard = keyboardId ? rows.findIndex((row) => row.id === keyboardId) : -1;
  const active = keyboard >= 0 ? keyboard : selected >= 0 ? selected : anchorId == null ? last :
    Math.max(0, rows.findLastIndex((row) => compareIds(row.startId, anchorId) <= 0));
  const center = Math.max(Math.min(2, last), Math.min(active, last - 2));
  const fadeTop = center >= 3;
  const fadeBottom = center < last - 2;
  const spread = selected >= 0 && Math.abs(selected - center) <= 3;
  const items = [];
  for (let i = Math.max(0, center - 6); i <= Math.min(last, center + 6); i++) {
    const offset = i - center;
    const hidden = Math.abs(offset) > 3;
    const edge = offset === -3 && fadeTop || offset === 3 && fadeBottom;
    items.push({ row: rows[i], index: i, offset, hidden, edge, gap: spread ? Math.sign(i - selected) * 8 : 0 });
  }
  return { active, items, fadeTop, fadeBottom };
}
