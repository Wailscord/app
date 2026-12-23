import { useDeadline } from "@/components/common/useDeadline";
import type { Guild, GuildIncidents } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { canViewGuildContent } from "../channelAccess";
import { emit } from "../dispatcher";
import { getGuild, isJoinedGuild } from "../guild";
import { useLurkingStore } from "../lurking";
import { getMember } from "../member";
import { computePermissions } from "../permission";
import { getRolePreview } from "../rolePreview";
import { useUserStore } from "../user";
import { privatePanelSession } from "./privatePanelSession";

const hour = 3_600_000;
const detectionLifetime = 2 * hour;
const review = Permissions.MANAGE_GUILD | Permissions.ADMINISTRATOR | Permissions.KICK_MEMBERS | Permissions.BAN_MEMBERS | Permissions.MODERATE_MEMBERS;
export const incidentDurations = [1, 2, 4, 6, 12, 24] as const;
type Duration = typeof incidentDurations[number];
function isDuration(value: unknown): value is Duration {
  return incidentDurations.some((duration) => duration === value);
}

export interface GuildIncident {
  readonly raid: number;
  readonly spam: number;
  readonly invites: number;
  readonly dms: number;
  readonly permanent: boolean;
  readonly hours: Duration;
}
const inactive: GuildIncident = { raid: 0, spam: 0, invites: 0, dms: 0, permanent: false, hours: 2 };
const disabled = { ...inactive, permanent: true };

function after(value: string | null | undefined, threshold: number) {
  const time = typeof value === "string" ? Date.parse(value) : 0;
  return time > threshold ? time : 0;
}

export function getIncident(guild: Guild, now = Date.now()): GuildIncident {
  const data = guild.incidents_data;
  const permanent = guild.features.includes("INVITES_DISABLED");
  if (!data) return permanent ? disabled : inactive;
  const raid = after(data.raid_detected_at, now - detectionLifetime);
  const spam = after(data.dm_spam_detected_at, now - detectionLifetime);
  const invites = after(data.invites_disabled_until, now);
  const dms = after(data.dms_disabled_until, now);
  if (!raid && !spam && !invites && !dms) return permanent ? disabled : inactive;
  return { raid, spam, invites, dms, permanent, hours: isDuration(data.lockdown_duration_hours) ? data.lockdown_duration_hours : 2 };
}

export function useIncident(guild: Guild | undefined) {
  const result = guild ? getIncident(guild) : inactive;
  const { raid, spam, invites, dms } = result;
  useDeadline(Math.min(raid ? raid + detectionLifetime : Infinity, spam ? spam + detectionLifetime : Infinity, invites || Infinity, dms || Infinity));
  return result;
}

function permissions(guildId: string) {
  const guild = getGuild(guildId);
  const { currentUserId, authSession } = useUserStore.getState();
  if (!guild || !currentUserId || !authSession || !useLurkingStore.getState().connected || !snowflake(guildId) ||
      !isJoinedGuild(guildId) || getRolePreview(guildId) || !canViewGuildContent(guildId)) return 0n;
  const member = getMember(guildId, currentUserId);
  return member && !member.pending ? computePermissions(guild) : 0n;
}

export function canManageIncident(guildId: string) {
  return (permissions(guildId) & review) !== 0n;
}
export function canWriteIncident(guildId: string) {
  return (permissions(guildId) & Permissions.MANAGE_GUILD) !== 0n;
}

function confirmed(received: string | null | undefined, requested: string | null) {
  return requested === null ? received === null : typeof received === "string" && Math.abs(Date.parse(received) - Date.parse(requested)) < 1000;
}

export function reviewSecurityActions(guildId: string, mounted: () => boolean) {
  const guild = getGuild(guildId);
  if (!guild || !canManageIncident(guildId)) throw new DOMException("Cannot review this server", "AbortError");
  const session = privatePanelSession(() => mounted() && canManageIncident(guildId));
  const initial = getIncident(guild);
  let pending = false;
  function changed(current: GuildIncident) {
    return current.permanent !== initial.permanent || current.invites !== initial.invites || current.dms !== initial.dms || current.hours !== initial.hours;
  }
  async function save(invites: boolean, dms: boolean, hours: number) {
    session.assertCurrent();
    function check() {
      const current = getGuild(guildId);
      if (!current || !canWriteIncident(guildId) || changed(getIncident(current))) throw new DOMException("Server restrictions changed", "AbortError");
      return current;
    }
    const current = check();
    if (pending || !isDuration(hours) || (initial.permanent && invites !== !!initial.invites) ||
        (!invites && !dms && !initial.invites && !initial.dms)) throw new Error("Invalid security action");
    const until = invites || dms ? new Date(Date.now() + hours * hour).toISOString() : null;
    const body = { invites_disabled_until: invites ? until : null, dms_disabled_until: dms ? until : null, lockdown_duration_hours: until ? hours : null };
    pending = true;
    try {
      const saved = await session.request<GuildIncidents>("PUT", `/guilds/${guildId}/incident-actions`, body, undefined, check);
      session.assertCurrent();
      if (!canWriteIncident(guildId)) throw new DOMException("Lost access to this server", "AbortError");
      if (!confirmed(saved?.invites_disabled_until, body.invites_disabled_until) || !confirmed(saved?.dms_disabled_until, body.dms_disabled_until)) {
        throw new Error("Unexpected incident receipt");
      }
      if (getGuild(guildId)?.incidents_data === current.incidents_data) {
        emit("GUILD_UPDATE", { id: guildId, incidents_data: {
          ...current.incidents_data, invites_disabled_until: saved.invites_disabled_until,
          dms_disabled_until: saved.dms_disabled_until, lockdown_duration_hours: body.lockdown_duration_hours,
        } });
      }
    } finally { pending = false; }
  }
  return { initial, changed, save };
}
