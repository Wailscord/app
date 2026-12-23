import type { User } from "./types";

export const messageLengthLimit = (premiumType?: number | null) => premiumType === 2 ? 4000 : 2000;

export function hasNitroPerk(user: User | undefined, perk: 3 | 4 | 10 | 12 | 18 | 19 | 24 | 34 | 38): boolean {
  if (user?.perks == null) return user?.premium_type === 2 || ((perk === 3 || perk === 12) && user?.premium_type === 3);
  if (typeof user.perks !== "object" || !("active_perks_bitmask" in user.perks)) return false;
  const words = user.perks.active_perks_bitmask;
  if (!Array.isArray(words)) return false;
  const word: unknown = words[0];
  if (typeof word === "number") {
    if (!Number.isSafeInteger(word) || word < 0) return false;
  } else if (typeof word !== "string" || !/^\d{1,20}$/.test(word)) return false;
  const bits = BigInt(word);
  return bits <= 0xffff_ffff_ffff_ffffn && (bits & (1n << BigInt(perk))) !== 0n;
}
