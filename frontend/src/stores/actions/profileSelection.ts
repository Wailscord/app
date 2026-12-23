import { snowflake } from "@/utils/snowflake";

export const wearFields = ["decorationSkuId", "effectSkuId", "nameplateSkuId", "frameSkuId"] as const;
export type WearChanges = Partial<Record<typeof wearFields[number], string | null>>;
export type ProfileSelection = { type: number; sku_id: string }[];

function selections(rows: unknown): ProfileSelection {
  if (!Array.isArray(rows) || rows.some((row) => !snowflake(row?.sku_id) || !Number.isSafeInteger(row.type) || row.type < 0)) {
    throw new Error("Discord returned incomplete profile selections.");
  }
  return rows;
}

export function profileSelection(scope: Record<string, unknown> | undefined, changes: WearChanges): ProfileSelection {
  if (!scope || typeof scope !== "object" || Array.isArray(scope)) throw new Error("Missing profile selections.");
  const rows = scope.collectibles == null ? [] : selections(scope.collectibles);
  const selected: ProfileSelection = [];
  const seen = new Map<string, number>();
  function add(row: ProfileSelection[number]) {
    const prev = seen.get(row.sku_id);
    if (prev === row.type) return;
    if (prev !== undefined) throw new Error("Conflicting profile selections.");
    seen.set(row.sku_id, row.type);
    selected.push({ type: row.type, sku_id: row.sku_id });
  }
  for (const row of rows) {
    if (row.type === 1 && changes.effectSkuId !== undefined || row.type === 3 && changes.frameSkuId !== undefined) continue;
    add(row);
  }
  for (const [type, field] of [[1, "profile_effect"], [3, "profile_frame"]] as const) {
    const id = changes[wearFields[type]];
    if (id != null) add({ type, sku_id: id });
    if (id === undefined && scope.collectibles == null && scope[field] != null) {
      const legacy = scope[field] as { sku_id?: unknown };
      if (!snowflake(legacy.sku_id)) throw new Error("Missing profile selection ID.");
      add({ type, sku_id: legacy.sku_id });
    }
  }
  return selected;
}

export function confirmSelection(expected: ProfileSelection, received: unknown) {
  const actual = selections(received);
  if (actual.length !== expected.length || expected.some((row) => !actual.some((item) => item.type === row.type && item.sku_id === row.sku_id))) {
    throw new Error("Discord has not confirmed the profile selection.");
  }
}
