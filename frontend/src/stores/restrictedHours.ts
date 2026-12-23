import { nextRestrictedBoundary, nextRestrictedStart, restrictedEndTime, restrictedRuleEndTime, isInRestrictedHours, type RestrictedStart } from "@/discord/restrictedSchedule";
import { getLocale, t } from "@/i18n";
import { defineStore, type Versioned } from "./core";
import { emit, on } from "./dispatcher";
import { getCurrentUser, useUserStore } from "./user";

interface RestrictedHoursState extends Versioned {
  userId: string | null;
  active: boolean;
  endAt: number | null;
}

export const useRestrictedHours = defineStore<RestrictedHoursState>(() => ({ v: 0, userId: null, active: false, endAt: null }));

export function currentUserInRestrictedHours(now = new Date()): boolean {
  return isInRestrictedHours(getCurrentUser()?.restricted_schedule, now);
}

let login = 0;
let resync: (() => void) | undefined;
on(["READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED", "LOGOUT"], () => { login++; });

export function downtimeLogin(): number { return login; }

export function checkDowntimeDenial(started: number, { status, body }: { status?: number; body?: unknown }) {
  if (status === 403 && started === login && (body as { code?: unknown } | null)?.code === 40117) resync?.();
}

function restrictedWarningSubtitle(next: RestrictedStart): string {
  const weekday = new Intl.DateTimeFormat(getLocale(), { weekday: "long" }).format(next.startAt);
  const time = new Intl.DateTimeFormat(getLocale(), { hour: "numeric", minute: "2-digit" });
  const endAt = restrictedRuleEndTime(next.rule, new Date(next.startAt));
  return `${weekday} ${endAt == null ? time.format(next.startAt) : time.formatRange(next.startAt, endAt)}`;
}

export function startRestrictedHours(reminders: { get: () => boolean; subscribe: (listener: () => void) => () => void }): () => void {
  let timer: number | undefined;
  let lastWarning: string | null = null;
  let account: string | null = null;
  let schedule = getCurrentUser()?.restricted_schedule;
  const controller = new AbortController();
  function sync() {
    clearTimeout(timer);
    timer = undefined;
    const user = getCurrentUser();
    const userId = user?.id ?? null;
    if (userId !== account) {
      lastWarning = null;
      account = userId;
    }
    schedule = user?.restricted_schedule;
    const now = new Date();
    const active = isInRestrictedHours(schedule, now);
    const endAt = restrictedEndTime(schedule, now);
    const next = reminders.get() ? nextRestrictedStart(schedule, now) : null;
    if (next && next.minutesUntil <= 16) {
      const key = `${userId}:${next.rule.rule_id}:${next.startAt}`;
      if (key !== lastWarning) {
        lastWarning = key;
        emit("RESTRICTED_HOURS_WARNING", { title: t("0JlDg0"), subtitle: restrictedWarningSubtitle(next) });
      }
    }
    const prev = useRestrictedHours.getState();
    if (prev.userId !== userId || prev.active !== active || prev.endAt !== endAt) {
      useRestrictedHours.setState({ userId, active, endAt, v: prev.v + 1 });
      if (prev.active !== active) emit("RESTRICTED_HOURS_STATE_CHANGE", { isInRestrictedHours: active });
    }
    let boundary = nextRestrictedBoundary(schedule, now);
    if (next && next.minutesUntil > 16) {
      const start = new Date(next.startAt);
      start.setMinutes(start.getMinutes() - 16);
      const reminderAt = start.getTime();
      if (reminderAt > now.getTime() && (boundary == null || reminderAt < boundary)) boundary = reminderAt;
    }
    if (schedule != null) timer = window.setTimeout(sync, Math.min(60_000, boundary == null ? 60_000 : Math.max(1, boundary - now.getTime())));
  }
  const offUser = useUserStore.subscribe(() => {
    const user = getCurrentUser();
    if ((user?.id ?? null) !== account || user?.restricted_schedule !== schedule) sync();
  });
  const offReminders = reminders.subscribe(sync);
  for (const event of ["focus", "pageshow"]) window.addEventListener(event, sync, { signal: controller.signal });
  document.addEventListener("visibilitychange", sync, { signal: controller.signal });
  resync = sync;
  sync();
  return () => {
    if (resync === sync) resync = undefined;
    clearTimeout(timer);
    controller.abort();
    offUser();
    offReminders();
    useRestrictedHours.setState(useRestrictedHours.getInitialState());
  };
}
