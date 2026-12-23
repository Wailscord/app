import type { MessageKey } from "@/i18n";

const HOUR = 3_600_000;
export const clearAfter = [24 * HOUR, 4 * HOUR, HOUR, HOUR / 2, 0] as const;
export type ClearAfter = (typeof clearAfter)[number];

export function initialClearAfter(expiresAtMs: string | undefined, now = Date.now()): ClearAfter {
  if (!expiresAtMs) return clearAfter[0];
  const end = Number(expiresAtMs);
  if (end === 0) return 0;
  if (!Number.isFinite(end) || new Date(end).toDateString() !== new Date(now).toDateString()) return clearAfter[0];
  return clearAfter.toReversed().find((choice) => choice > 0 && choice < clearAfter[0] && end - now <= choice) ?? clearAfter[0];
}

const prompts = [
  "r5TNmx", "ylzor/", "pzz9iP", "xaCthD", "Wf8fxL", "pycKiy", "l3pZci", "3XVZ0v", "4U+EJP", "Z3Vn/X", "PiepBk", "pYQRnN", "S7UJ0u",
  "1TlHwx", "ZPjuez", "lyOeXL", "l6Yb3T", "Vok4QU", "T24umy", "kzToEh", "/Zm5VV", "ujnXus", "45r7ue", "SluNa8", "R1f9RT", "nXJgjn",
  "SWVxPM", "gbUeX7", "bIrdLj", "tcQn+J", "40gTjw", "Vq4UmS", "xod367",
] as const satisfies readonly MessageKey[];
export type StatusPrompt = (typeof prompts)[number];
export const randomStatusPrompt = (): StatusPrompt => prompts[Math.floor(Math.random() * prompts.length)];
