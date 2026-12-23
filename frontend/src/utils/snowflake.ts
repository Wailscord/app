export const DISCORD_EPOCH = 1420070400000;

const EPOCH_BIG = BigInt(DISCORD_EPOCH);

export function snowflake(id: unknown): id is string {
  return typeof id === "string" && /^[1-9]\d{0,19}$/.test(id) && (id.length < 20 || id <= "18446744073709551615");
}

export function timestampFromId(id: string): number {
  return Number((BigInt(id) >> 22n) + EPOCH_BIG);
}

export function dateFromId(id: string): Date {
  return new Date(timestampFromId(id));
}

export function idFromTimestamp(ms: number): string {
  return ((BigInt(Math.floor(ms)) - EPOCH_BIG) << 22n).toString();
}

export function compareIds(a: string | null | undefined, b: string | null | undefined): number {
  if (a === b) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (a.length !== b.length) return a.length > b.length ? 1 : -1;
  return a > b ? 1 : -1;
}

let lastNonceMs = 0;
let nonceSeq = 0;

export function createNonce(now = Date.now()): string {
  if (now === lastNonceMs) {
    nonceSeq++;
    if (nonceSeq > 4095) throw new Error("nonce sequence exhausted for this millisecond");
  } else {
    lastNonceMs = now;
    nonceSeq = 0;
  }
  return (((BigInt(now) - EPOCH_BIG) << 22n) | BigInt(nonceSeq)).toString();
}
