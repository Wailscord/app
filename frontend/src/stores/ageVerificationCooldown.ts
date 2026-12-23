import { useSyncExternalStore } from "react";
import type { DesktopIdle } from "@/platform/types";
import { murmurhash3 } from "@/utils/murmurhash";
import { DiscordAPIError } from "./actions/messages";
import { on } from "./dispatcher";
import { getUserExperimentBucket } from "./experiments";
import { getCurrentUserId } from "./user";

const rateLimitUX = murmurhash3("2026-12-age-verification-rate-limit-ux");
const listeners = new Set<() => void>();
let cooldown: { deadline: number; events: AbortController; timer?: ReturnType<typeof setTimeout> } | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function notify() {
  for (const listener of listeners) listener();
}

export function isAgeVerificationCoolingDown(): boolean {
  return cooldown != null && cooldown.deadline > Date.now();
}

export function useAgeVerificationCooldown(): boolean {
  return useSyncExternalStore(subscribe, isAgeVerificationCoolingDown, isAgeVerificationCoolingDown);
}

function reset() {
  if (!cooldown) return;
  clearTimeout(cooldown.timer);
  cooldown.events.abort();
  cooldown = undefined;
  notify();
}

function schedule(remaining: number) {
  if (!cooldown) return;
  if (remaining <= 0) return reset();
  clearTimeout(cooldown.timer);
  cooldown.timer = setTimeout(wake, Math.min(remaining, 2_147_483_647));
}

function wake() {
  if (cooldown) schedule(cooldown.deadline - Date.now());
}

on(["READY", "LOGOUT"], reset);
on("RESUMED", wake);
on<DesktopIdle>("DESKTOP_IDLE", ({ idle }) => { if (!idle) wake(); });

export function recordAgeVerificationCooldown(reason: unknown): boolean {
  if (!(reason instanceof DiscordAPIError) || reason.status !== 429) return false;
  const seconds = reason.body.retry_after;
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return false;
  if (!getCurrentUserId() || getUserExperimentBucket(rateLimitUX) !== 1) return false;

  const now = Date.now();
  const delay = Math.ceil(seconds * 1000);
  if (!Number.isFinite(delay)) return false;
  const deadline = now + delay;
  if (cooldown && cooldown.deadline >= deadline) return true;

  const changed = !cooldown || cooldown.deadline <= now;
  if (cooldown) cooldown.deadline = deadline;
  else {
    const events = new AbortController();
    const { signal } = events;
    for (const event of ["focus", "pageshow"]) globalThis.window?.addEventListener(event, wake, { signal });
    for (const event of ["visibilitychange", "resume"]) globalThis.document?.addEventListener(event, wake, { signal });
    cooldown = { deadline, events };
  }
  schedule(delay);
  if (changed) notify();
  return true;
}
