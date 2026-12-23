import type { Embed } from "@/discord/types";

type EmbedField = NonNullable<Embed["fields"]>[number];

export function embedFieldLayout(fields: readonly EmbedField[]): { field: EmbedField; gridColumn: string }[] {
  const rows: EmbedField[][] = [];
  let row: EmbedField[] = [];
  for (const field of fields) {
    if (!field.inline && row.length) { rows.push(row); row = []; }
    row.push(field);
    if (!field.inline || row.length === 3) { rows.push(row); row = []; }
  }
  if (row.length) rows.push(row);
  return rows.flatMap((fieldsInRow) => fieldsInRow.map((field, index) => {
    const width = 12 / fieldsInRow.length;
    return { field, gridColumn: `${index * width + 1} / ${(index + 1) * width + 1}` };
  }));
}
