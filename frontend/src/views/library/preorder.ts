import type { LibraryEntry } from "@/discord/library";
import { formatDate } from "@/utils/dates";

export function preorderDate(sku: LibraryEntry["sku"]): string | undefined {
  const { preorder_release_at: release, preorder_approximate_release_date: estimate } = sku;
  if (release != null) {
    const date = new Date(release);
    if (Number.isFinite(date.getTime())) return formatDate(date, "MMMM DD");
  }
  if (typeof estimate !== "string" || !estimate) return;
  const match = /^(?:(\d{4})-)?(\d{2})(?:-(\d{2}))?$/.exec(estimate);
  if (!match) return estimate;
  const [, year, month, day] = match;
  const date = new Date(year ? Number(year) : new Date().getFullYear(), Number(month) - 1, Number(day ?? 1), 12);
  if (date.getMonth() + 1 !== Number(month) || day && date.getDate() !== Number(day)) return estimate;
  if (day) return formatDate(date, year ? "MMMM DD, YYYY" : "MMMM DD");
  return formatDate(date, year ? "MMMM YYYY" : "MMMM");
}
