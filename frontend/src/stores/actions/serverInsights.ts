import type { Guild } from "@/discord/types";
import { Permissions as P } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { canViewGuildContent } from "../channelAccess";
import { getGuild, isJoinedGuild } from "../guild";
import { useLurkingStore } from "../lurking";
import { getMember } from "../member";
import { can } from "../permission";
import { getRolePreview } from "../rolePreview";
import { getCurrentUserId, useUserStore } from "../user";
import { DiscordAPIError } from "./messages";
import { privatePanelSession } from "./privatePanelSession";
import { canEditServerProfile } from "./serverEditor";

export const adminServerId = "942897714956472401";
export const fullInsights = (guild: Guild) => guild.member_count != null &&
  (guild.member_count >= 500 || guild.features.includes("VERIFIED") || guild.features.includes("PARTNERED"));

export function canViewInsights(id: string) {
  const guild = getGuild(id);
  return !!guild && !!useUserStore.getState().authSession && useLurkingStore.getState().connected && snowflake(id) && isJoinedGuild(id) && !getRolePreview(id) && canViewGuildContent(id) &&
    !!getMember(id, getCurrentUserId()) && guild.features.includes("COMMUNITY") && can(P.VIEW_GUILD_ANALYTICS, guild);
}

const reports = ["engagement/overview", "growth-activation/overview", "growth-activation/retention"] as const;
const metrics = [["visitors", "communicators"], ["new_members"], ["pct_retained"]] as const;
type Metric = typeof metrics[number][number];
export interface WeeklyStat { value: number; change?: number }
export interface WeeklyOverview {
  notice?: "limited" | "failure";
  stats?: Partial<Record<Metric, WeeklyStat>>;
}

function measurement(row: unknown, key: Metric) {
  if (!row || typeof row !== "object" || !Object.hasOwn(row, key)) return;
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

export async function serverInsights(id: string, mounted: () => boolean, now = new Date()): Promise<WeeklyOverview> {
  const session = privatePanelSession(() => mounted() && canViewInsights(id) && !useStreamerMode.getState().enabled);
  session.assertCurrent();
  const guild = getGuild(id);
  if (!guild || !fullInsights(guild)) return { notice: "limited" };
  const start = new Date(now.getTime() - (42 + now.getDay() + 1) * 86_400_000);
  const query = { start: [start.toISOString()], end: [now.toISOString()], interval: ["2"] };
  const results = await Promise.allSettled(reports.map((report) =>
    session.request<unknown>("GET", `/guilds/${id}/analytics/${report}`, undefined, query)));
  session.assertCurrent();
  const current = getGuild(id);
  if (!current || !fullInsights(current)) return { notice: "limited" };
  const overview: WeeklyOverview = {};
  for (const [i, result] of results.entries()) {
    if (result.status === "rejected") {
      if (result.reason instanceof DiscordAPIError && result.reason.code === 30029) return { notice: "limited" };
      if (result.reason instanceof DiscordAPIError && [401, 403, 404].includes(result.reason.status)) return { notice: "failure" };
      overview.notice = "failure";
      continue;
    }
    if (!Array.isArray(result.value)) { overview.notice = "failure"; continue; }
    const rows = reports[i] === "growth-activation/retention"
      ? result.value.filter((row) => row && Object.hasOwn(row, "pct_retained")) : result.value;
    const stats: NonNullable<WeeklyOverview["stats"]> = overview.stats ??= {};
    for (const key of metrics[i]) {
      const value = measurement(rows[0], key);
      if (value == null) continue;
      const previous = measurement(rows[1], key);
      stats[key] = { value, change: previous ? (value - previous) * 100 / previous : undefined };
    }
  }
  return overview;
}

export function adminServerCandidate(guild: Guild) {
  return guild.features.includes("COMMUNITY") && (guild.member_count ?? 0) >= 1_000 &&
    canEditServerProfile(guild.id) && !getGuild(adminServerId);
}

export async function adminServerInvitation(id: string, mounted: () => boolean) {
  const session = privatePanelSession(mounted);
  function check() {
    const guild = getGuild(id);
    if (!guild || !adminServerCandidate(guild)) throw new DOMException("Guild changed", "AbortError");
  }
  check();
  const data = await session.request<{ eligible_for_admin_server: boolean }>("GET", `/guilds/${id}/admin-server-eligibility`);
  check();
  if (data?.eligible_for_admin_server !== true) return;
  return async () => {
    const joined = await session.request<{ id: string }>("POST", `/guilds/${id}/join-admin-server`, undefined, undefined, check);
    session.assertCurrent();
    if (joined?.id !== adminServerId) throw new Error("Unexpected server");
    return joined.id;
  };
}
