export type BirthdayPart = "day" | "month" | "year";
export type Birthday = Partial<Record<BirthdayPart, string>>;

export function birthdayOptions(locale: string, year: number) {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "short", calendar: "gregory" });
  const order = date.formatToParts(new Date(year, 0, 1)).flatMap(({ type }) =>
    type === "day" || type === "month" || type === "year" ? [type] : []);
  const month = new Intl.DateTimeFormat(locale, { month: "long", calendar: "gregory" });
  return {
    order,
    day: Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })),
    month: Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: month.format(new Date(year, i, 1)) })),
    year: Array.from({ length: 101 }, (_, i) => ({ value: String(year - i), label: String(year - i) })),
  };
}

export function birthdayValue({ day, month, year }: Birthday, today = new Date()) {
  if (!day || !month || !year) return undefined;
  const d = Number(day), m = Number(month) - 1, y = Number(year);
  const born = new Date(y, m, d);
  if (born.getFullYear() !== y || born.getMonth() !== m || born.getDate() !== d || born > today) return null;
  const now = today.getFullYear();
  const anniversary = m === 1 && d === 29 ? new Date(now, 2, 0) : new Date(now, m, d);
  return { date: `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`, age: now - y - Number(today < anniversary) };
}
