import type { VoiceDetails } from "@/platform/types";

interface Ping {
  time: number;
  value: number;
}

export interface VoiceStats {
  pings: readonly Ping[];
  timedOut: boolean;
  lossPercent?: number;
  verificationId?: string;
}

export function updateStats(previous: VoiceStats | undefined, details: VoiceDetails): VoiceStats {
  const { reset, pingMs, timedOut = false, lossPercent, verificationId } = details;
  let pings = reset ? [] : previous?.pings ?? [];
  if (pingMs != null) {
    const next = pings.slice(-198);
    next.push({ time: Date.now(), value: pingMs });
    pings = next;
  }
  return { pings, timedOut, lossPercent, verificationId };
}

export function voiceQuality(stats: VoiceStats | undefined) {
  if (stats?.timedOut) return "bad";
  const ping = stats?.pings.at(-1)?.value;
  if (ping == null) return "unknown";
  const loss = stats?.lossPercent ?? 0;
  if (ping > 500 || loss > 10) return "bad";
  if (ping > 250 || loss > 5) return "average";
  return "fine";
}

export function averagePing(pings: readonly Ping[]) {
  const count = Math.min(20, pings.length);
  if (!count) return;
  let total = 0;
  for (let i = 0; i < count; i++) total += pings[i].value;
  return total / count;
}
