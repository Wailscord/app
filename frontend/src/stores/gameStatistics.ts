import { useEffect } from "react";
import type { GameStatistic } from "@/discord/games";
import { snowflake } from "@/utils/snowflake";
import { useDataConsents } from "./actions/consent";
import { api } from "./actions/messages";
import { defineStore } from "./core";
import { on } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { getCurrentUserId } from "./user";

type Statistics = ReadonlyMap<string, GameStatistic>;
interface WireStatistic { application_id: string; last_played_at: string; total_duration?: number }
const useStatistics = defineStore(() => ({ v: 0, rows: undefined as Statistics | undefined, fetchedAt: 0 }));
let pending: Promise<Statistics | undefined> | undefined;

function clear() {
  pending = undefined;
  useStatistics.setState(({ v }) => ({ v: v + 1, rows: undefined, fetchedAt: 0 }));
}
on(["READY", "LOGOUT", "CONNECTION_CLOSED", "AUTH_SESSION_CHANGE"], clear);
useDataConsents.subscribe((next, prev) => {
  if (prev.values?.personalization && !next.values?.personalization) clear();
});

export function loadGameStatistics(): Promise<Statistics | undefined> {
  if (!getCurrentUserId() || !useLurkingStore.getState().connected) return Promise.resolve(undefined);
  if (pending) return pending;
  const { rows, fetchedAt } = useStatistics.getState();
  const age = Date.now() - fetchedAt;
  if (rows && age >= 0 && age < 6 * 3600_000) return Promise.resolve(rows);
  const request: Promise<Statistics | undefined> = api<WireStatistic[]>("GET", "/users/@me/activities/statistics/applications").then((data) => {
    if (pending !== request || !Array.isArray(data)) return;
    const result = new Map<string, GameStatistic>();
    for (const row of data) {
      if (!snowflake(row?.application_id) || typeof row.last_played_at !== "string") continue;
      const playedAt = Date.parse(row.last_played_at);
      if (!Number.isFinite(playedAt)) continue;
      const seconds = row.total_duration;
      const duration = typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
      result.set(row.application_id, { applicationId: row.application_id, playedAt, duration });
    }
    if (data.length && !result.size) return;
    useStatistics.setState({ rows: result, fetchedAt: Date.now() });
    return result;
  }, () => undefined).finally(() => { if (pending === request) pending = undefined; });
  pending = request;
  return request;
}

export function useGameStatistics(enabled: boolean) {
  const connected = useLurkingStore((state) => state.connected);
  const version = useStatistics((state) => state.v);
  const rows = useStatistics((state) => enabled && connected ? state.rows : undefined);
  useEffect(() => {
    if (enabled && connected) void loadGameStatistics();
  }, [enabled, connected, version]);
  return rows;
}
