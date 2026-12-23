import type { ChannelOverride } from "@/discord/types";
import { on } from "./dispatcher";

type Mute = Partial<Pick<ChannelOverride, "muted" | "mute_config">>;

export function muteEnd(setting: Mute | undefined): number {
  if (!setting?.muted) return 0;
  const end = setting.mute_config?.end_time;
  return end == null ? Infinity : Date.parse(end);
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();

export function cancelMuteExpiry(id: string) {
  const timer = timers.get(id);
  if (timer == null) return;
  clearTimeout(timer);
  timers.delete(id);
}

export function scheduleMuteExpiry(id: string, end: number, expire: (id: string) => void) {
  cancelMuteExpiry(id);
  if (!Number.isFinite(end) || end <= 0) return;
  function wake() {
    const remaining = end - Date.now();
    if (remaining > 0) {
      timers.set(id, setTimeout(wake, Math.min(remaining, 2_147_483_647)));
      return;
    }
    timers.delete(id);
    expire(id);
  }
  wake();
}

on(["READY", "LOGOUT"], () => {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
});
