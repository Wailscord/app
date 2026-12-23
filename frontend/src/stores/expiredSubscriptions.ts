import type { ApplicationRecord } from "@/discord/games";
import { api } from "./actions/messages";
import { defineStore, readJSON, writeJSON } from "./core";
import { on } from "./dispatcher";

const DAY = 86_400_000;
const key = "ApplicationSubscriptionChannelNoticeStore";
interface Dismissals { lastGuildDismissedTime: Record<string, number> }

export interface GuildEntitlement {
  application_id: string; ends_at?: string | null; starts_at?: string | null; deleted?: boolean;
  sku?: { available?: boolean }; application?: Pick<ApplicationRecord, "id" | "name">;
}
export const useExpiredSubscriptions = defineStore(() => ({
  v: 0, byGuild: new Map<string, GuildEntitlement[]>(), dismissed: readJSON<Dismissals>(key, { lastGuildDismissedTime: {} }).lastGuildDismissedTime,
}));
const loading = new Set<string>();
on(["READY", "LOGOUT", "CONNECTION_CLOSED"], () => loading.clear());

export async function loadGuildSubscriptions(guildId: string): Promise<void> {
  if (loading.has(guildId)) return;
  loading.add(guildId);
  const rows = await api<GuildEntitlement[]>("GET", `/guilds/${guildId}/entitlements`, undefined, { with_sku: ["true"], with_application: ["true"] })
    .catch(() => undefined);
  if (rows) useExpiredSubscriptions.setState(({ byGuild }) => ({ byGuild: new Map(byGuild).set(guildId, rows) }));
}

const isRunning = (row: GuildEntitlement, now: number) =>
  !row.deleted && (!row.ends_at || Date.parse(row.ends_at) > now) && (!row.starts_at || Date.parse(row.starts_at) <= now);

export function hasPremiumApp(rows: readonly GuildEntitlement[] | undefined, applicationId: string, now = Date.now()) {
  return !!rows?.some((row) => row.application_id === applicationId && isRunning(row, now));
}

export function expiredApps(rows: readonly GuildEntitlement[], dismissedAt = 0, now = Date.now()): string[] {
  const running = (row: GuildEntitlement) => isRunning(row, now);
  const active = new Set(rows.filter(running).map((row) => row.application_id));
  const since = Math.max(dismissedAt, now - 30 * DAY), names = new Map<string, string>();
  for (const row of rows) {
    if (!row.ends_at || running(row) || active.has(row.application_id) || !row.sku?.available || !row.application) continue;
    const ended = Date.parse(row.ends_at);
    if (ended > since && ended <= now) names.set(row.application_id, row.application.name);
  }
  return [...names.values()];
}
export function dismissExpiredApps(guildId: string) {
  const dismissed = { ...useExpiredSubscriptions.getState().dismissed, [guildId]: Date.now() };
  useExpiredSubscriptions.setState({ dismissed });
  writeJSON(key, { lastGuildDismissedTime: dismissed });
}
