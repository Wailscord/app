import type { Activity, ClientStatus, PresenceStatus } from "@/discord/types";
import type { OnlineDevice } from "@/icons";
import { SPOTIFY, spotifyParty } from "@/discord/spotify";
import { applyHooks, onHookChange } from "@/extensions/hooks";
import type { DesktopIdle } from "@/platform/types";
import { defineStore, getOrCreate, num, touch, type Versioned } from "./core";
import { emit, on } from "./dispatcher";
import { normalizeReady, presenceUserId, type PresenceRef, type ReadyPayload, type ReadySupplemental } from "./normalize";
import { getCurrentUserId } from "./user";
import { customStatusEmoji, getCustomStatus, getStatusSetting, useUserSettingsStore } from "./userSettings";

const STREAMING = 1;

export interface PresenceEntry {
  status: PresenceStatus;
  activities: Activity[];
  client_status: ClientStatus;
  at: number;
}

interface PresenceState extends Versioned {
  desktopIdle?: DesktopIdle;
  presences: Map<string, Map<string, PresenceEntry>>;
  parties: Map<string, readonly string[]>;
  sessions: { status: string; activities: Activity[]; active?: boolean }[];
}

export const usePresenceStore = defineStore<PresenceState>(() => ({ v: 0, presences: new Map(), parties: new Map(), sessions: [] }));

const state = () => usePresenceStore.getState();
let seq = 0;

const ACTIVITY_ORDER: Record<number, number> = { 4: 0, 5: 1, 1: 2, 0: 3 };

function sortActivities(list: Activity[]): Activity[] {
  return list.toSorted(
    (a, b) => (ACTIVITY_ORDER[a.type] ?? 9) - (ACTIVITY_ORDER[b.type] ?? 9) || num(a.created_at) - num(b.created_at),
  );
}

const noMembers: readonly string[] = [];

export function usePartyMembers(appId: string, partyId?: string) {
  return usePresenceStore((s) => partyId && s.parties.get(`${appId}:${partyId}`) || noMembers);
}

function partyApplication(activity: Activity) {
  return activity.application_id ?? (spotifyParty(activity) ? SPOTIFY : undefined);
}

function updateParties(userId: string, before: Activity[] | undefined, after: Activity[] | undefined) {
  if (before === after) return;
  const { parties } = state();
  for (const activity of before ?? NO_ACTIVITIES) {
    const id = activity.party?.id, app = partyApplication(activity);
    if (!app || !id || after?.some((a) => partyApplication(a) === app && a.party?.id === id)) continue;
    const key = `${app}:${id}`, members = parties.get(key);
    if (!members) continue;
    if (members.length === 1) parties.delete(key);
    else parties.set(key, members.filter((member) => member !== userId));
  }
  for (const activity of after ?? NO_ACTIVITIES) {
    const id = activity.party?.id, app = partyApplication(activity);
    if (!app || !id) continue;
    const key = `${app}:${id}`, members = parties.get(key) ?? noMembers;
    if (!members.includes(userId)) parties.set(key, [...members, userId]);
  }
}

export function putPresence(p: PresenceRef, guildKey: string): void {
  const userId = presenceUserId(p);
  if (userId == null || userId === getCurrentUserId()) return;
  const byGuild = getOrCreate(state().presences, userId, () => new Map<string, PresenceEntry>());
  const before = byGuild.size ? newest(userId)?.activities : undefined;
  const activities = p.status === "offline" ? NO_ACTIVITIES : sortActivities(p.activities ?? []);
  byGuild.set(guildKey, { status: p.status, activities, client_status: p.client_status ?? {}, at: ++seq });
  updateParties(userId, before, activities);
  if ([...byGuild.values()].every((e) => e.status === "offline")) state().presences.delete(userId);
  touch(usePresenceStore);
  emit("PRESENCE_CHANGE", { userId });
}

function newest(userId: string): PresenceEntry | undefined {
  let best: PresenceEntry | undefined;
  for (const e of state().presences.get(userId)?.values() ?? []) if (best == null || e.at > best.at) best = e;
  return best;
}

function selfSession() {
  const s = state().sessions;
  return s.find((x) => x.active === true) ?? s[0];
}

function syncSelfPresence(sessions: PresenceState["sessions"]) {
  const index = Math.max(0, sessions.findIndex((s) => s.active));
  const session = sessions[index];
  const activities = session?.activities.filter((a) => a.type !== 4) ?? [];
  const custom = getCustomStatus();
  if (custom != null) {
    const end = Number(custom.expiresAtMs);
    activities.unshift({
      type: 4, name: "Custom Status", state: custom.text || null, details: custom.label,
      emoji: customStatusEmoji(custom), created_at: Number(custom.createdAtMs ?? 0),
      timestamps: end > 0 ? { end } : undefined,
    });
  }
  sessions[index] = { active: session?.active ?? true, status: getStatusSetting(), activities };
}

function replaceSessions(sessions: PresenceState["sessions"]) {
  if (state().desktopIdle || useUserSettingsStore.getState().settings.status != null) syncSelfPresence(sessions);
  const userId = getCurrentUserId();
  if (userId) updateParties(userId, selfSession()?.activities, (sessions.find((s) => s.active) ?? sessions[0])?.activities);
  usePresenceStore.setState({ sessions });
  touch(usePresenceStore);
  emit("PRESENCE_CHANGE", { userId: getCurrentUserId() });
}

useUserSettingsStore.subscribe((next, prev) => {
  if (next.settings.status === prev.settings.status || getCurrentUserId() == null) return;
  const sessions = state().sessions.slice();
  syncSelfPresence(sessions);
  usePresenceStore.setState({ sessions });
  touch(usePresenceStore);
  emit("PRESENCE_CHANGE", { userId: getCurrentUserId() });
});

export function getStatus(userId: string): PresenceStatus {
  if (userId === getCurrentUserId()) {
    const status = (selfSession()?.status as PresenceStatus | undefined) ?? "online";
    return status === "online" && state().desktopIdle?.idle ? "idle" : status;
  }
  return newest(userId)?.status ?? "offline";
}

const NO_ACTIVITIES: Activity[] = [];
const NO_CLIENT_STATUS: ClientStatus = {};

export function getActivities(userId: string): Activity[] {
  if (userId === getCurrentUserId()) return selfSession()?.activities ?? NO_ACTIVITIES;
  return newest(userId)?.activities ?? NO_ACTIVITIES;
}

export function getClientStatus(userId: string): ClientStatus {
  return newest(userId)?.client_status ?? NO_CLIENT_STATUS;
}

export function getOnlineDevice(userId: string): OnlineDevice | undefined {
  const clients = getClientStatus(userId), status = getStatus(userId);
  const online = status === "online" && !getActivities(userId).some(({ type }) => type === STREAMING);
  const mobile = clients.mobile === "online" && clients.desktop !== "online";
  const device = !online ? undefined : clients.vr === "online" ? "vr" : mobile ? "mobile" : undefined;
  return applyHooks("status.device", device, { userId, status, clients });
}

onHookChange(() => touch(usePresenceStore));

export function getPresence(userId: string): (PresenceEntry & { user: { id: string } }) | undefined {
  if (userId === getCurrentUserId()) {
    return { user: { id: userId }, status: getStatus(userId), activities: getActivities(userId), client_status: NO_CLIENT_STATUS, at: state().v };
  }
  const e = newest(userId);
  return e == null ? undefined : { ...e, user: { id: userId } };
}

export const useStatus = (userId: string) => usePresenceStore(() => getStatus(userId));
export const useOnlineDevice = (userId: string) => usePresenceStore(() => getOnlineDevice(userId));
export const useActivities = (userId: string) => usePresenceStore(() => getActivities(userId));

function applyDesktopIdle(next: DesktopIdle) {
  if ((state().desktopIdle?.revision ?? -1) >= next.revision) return;
  usePresenceStore.setState({ desktopIdle: next });
  touch(usePresenceStore);
  emit("PRESENCE_CHANGE", { userId: getCurrentUserId() });
}

on<DesktopIdle>("DESKTOP_IDLE", applyDesktopIdle);

on<ReadyPayload>("READY", (raw) => {
  const r = normalizeReady(raw);
  if (raw.desktop_idle) applyDesktopIdle(raw.desktop_idle);
  else usePresenceStore.setState({ desktopIdle: undefined });
  state().presences.clear();
  state().parties.clear();
  replaceSessions((raw.sessions ?? []).map((s) => ({ status: s.status, activities: (s.activities ?? []) as Activity[], active: s.active })));
  for (const p of r.friendPresences) putPresence(p, "@me");
  for (const g of r.guilds) for (const p of g.presences) putPresence(p, g.id);
});

on<ReadySupplemental>("READY_SUPPLEMENTAL", (d) => {
  for (const p of d.merged_presences?.friends ?? []) putPresence(p, "@me");
  d.guilds?.forEach((g, i) => {
    for (const p of d.merged_presences?.guilds?.[i] ?? []) putPresence(p, g.id);
  });
});

on<{ id: string; presences?: PresenceRef[] }>("GUILD_CREATE", (g) => {
  for (const p of g.presences ?? []) putPresence(p, g.id);
});

on<PresenceRef & { guild_id?: string }>("PRESENCE_UPDATE", (p) => putPresence(p, p.guild_id ?? "@me"));

on<{ guild_id: string; presences?: PresenceRef[] }>("GUILD_MEMBERS_CHUNK", (d) => {
  for (const p of d.presences ?? []) putPresence(p, d.guild_id);
});

on<{ guild_id: string; ops: { items?: { member?: { user?: { id: string }; presence?: PresenceRef } }[]; item?: { member?: { user?: { id: string }; presence?: PresenceRef } } }[] }>(
  "GUILD_MEMBER_LIST_UPDATE",
  (d) => {
    for (const op of d.ops) {
      for (const item of [...(op.items ?? []), op.item]) {
        const m = item?.member;
        if (m?.presence != null) putPresence({ ...m.presence, user: m.presence.user ?? { id: m.user?.id ?? "" } }, d.guild_id);
      }
    }
  },
);

on<{ id: string; unavailable?: boolean }>("GUILD_DELETE", (d) => {
  if (d.unavailable === true) return;
  for (const [userId, byGuild] of state().presences) {
    if (!byGuild.has(d.id)) continue;
    const before = newest(userId)?.activities;
    byGuild.delete(d.id);
    if (byGuild.size === 0) state().presences.delete(userId);
    updateParties(userId, before, newest(userId)?.activities);
  }
  touch(usePresenceStore);
});

on<{ status: string; activities?: Activity[]; active?: boolean }[]>("SESSIONS_REPLACE", (sessions) => {
  replaceSessions(sessions.map((s) => ({ status: s.status, activities: s.activities ?? [], active: s.active })));
});
