import { t, type MessageKey } from "@/i18n";

type Names = readonly string[];

function people(names: Names, [none, one, two]: readonly [MessageKey | null, MessageKey, MessageKey], many: (a: string, b: string, n: number) => string) {
  const [a, b] = names;
  if (a === undefined) return none ? t(none) : "";
  if (b === undefined) return t(one, { a, first: a });
  if (names.length === 2) return t(two, { a, b, first: a, second: b });
  return many(a, b, names.length - 2);
}

export const speakingSummary = (names: Names) =>
  people(names, ["FUVhyC", "EQwZlN", "zBcKoA"], (a, b, n) => t("3AqFaG", { a, b, n }));

export const voiceSummary = (names: Names) =>
  people(names, ["zSqdrS", "BUyJIG", "dcyZf/"], (a, b, n) => t("44/Obu", { a, b, n }));

export const waitingSummary = (names: Names) =>
  people(names, [null, "5ULgaQ", "BHK0Op"], (first, second, numOthers) => t("T3MT4n", { first, second, numOthers }));
