import type { MessageKey } from "@/i18n/keys";
import type { PaymentSource } from "./data";

export const nitroPlanNames: Readonly<Record<string, MessageKey>> = {
  "978380692553465866": "0efVPy", "1024422698568122368": "eoVuBn", "511651871736201216": "7O6qSq", "511651876987469824": "Md5xbi",
  "511651880837840896": "FKYNC6", "511651885459963904": "cfu/5d", "642251038925127690": "wCbINr", "944037208325619722": "e3/ArU",
  "511651856145973248": "PD6k79", "511651860671627264": "LtJgTC",
};
const tiers: Readonly<Record<string, 1 | 2 | 3>> = {
  "978380692553465866": 3, "1024422698568122368": 3, "511651871736201216": 1, "511651876987469824": 1, "511651880837840896": 2,
  "511651885459963904": 2, "642251038925127690": 2, "944037208325619722": 2, "1432523012455792640": 2, "511651856145973248": 2, "511651860671627264": 2,
};

export function nitroPlanTier(items: readonly { plan_id: string }[]) {
  for (const { plan_id: id } of items) if (tiers[id]) return tiers[id];
}

const prepaidTypes: ReadonlySet<PaymentSource["type"]> = new Set([3, 4, 5, 7, 9, 14, 15, 16]);
export const prepaidSource = (type: number | undefined) => type != null && prepaidTypes.has(type);
