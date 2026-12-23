export interface FrecencyEntry {
  totalUses: number;
  recentUses: string[];
  frecency?: number;
  score?: number;
}

const DAY = 86_400_000;
function weight(days: number): number {
  if (days <= 3) return 100;
  if (days <= 15) return 70;
  if (days <= 30) return 50;
  if (days <= 45) return 30;
  if (days <= 80) return 10;
  return 1;
}

export function frecencyScore(entry: FrecencyEntry, now = Date.now()): number {
  return entry.recentUses.slice(0, 10).reduce((sum, t) => sum + weight(Math.floor((now - Number(t)) / DAY)), 0);
}

export function frecencyValue(entry: FrecencyEntry, now = Date.now()): number {
  const n = entry.recentUses.length;
  return n === 0 ? 0 : Math.ceil(entry.totalUses * (frecencyScore(entry, now) / n));
}

export function trackUse(history: Record<string, FrecencyEntry>, key: string, now = Date.now()): Record<string, FrecencyEntry> {
  const prev = history[key];
  const recentUses = [...(prev?.recentUses ?? []), String(now)].slice(-10);
  const next: FrecencyEntry = { totalUses: (prev?.totalUses ?? 0) + 1, recentUses };
  next.score = frecencyScore(next, now);
  next.frecency = frecencyValue(next, now);
  return { ...history, [key]: next };
}
