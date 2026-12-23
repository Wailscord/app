import { useLayoutEffect, useMemo } from "react";
import { orderedFolders } from "@/stores/actions/guildFolderOrder";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { DiscordAPIError } from "@/stores/actions/messages";
import { useAccess } from "@/stores/channelAccess";
import { afterBatch, defineStore, touch } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { useExperimentStore } from "@/stores/experiments";
import { useGuilds } from "@/stores/guild";
import { useOnboardingStore } from "@/stores/guildOnboarding";
import { useLurkingStore } from "@/stores/lurking";
import { entriesOf, isPartial, type ReadyPayload } from "@/stores/normalize";
import { canCreateProject, canUseProjects, eligibleGuilds, observeProjectAccess } from "@/stores/projectAccess";
import { getGuildFolders, getGuildPositions, useUserSettingsStore } from "@/stores/userSettings";
import { idFromTimestamp, snowflake } from "@/utils/snowflake";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { byRecent, projectGuild, projectSummary, type Project } from "./projectSummary";

interface Snapshot {
  rows: readonly Project[];
  status: "loading" | "success" | "error";
}
interface Slot {
  scope?: string;
  readers: number;
  generation: number;
  snapshot: Snapshot;
}

const empty: readonly Project[] = [];
const loading: Snapshot = { status: "loading", rows: empty };
const useCatalog = defineStore(() => ({ v: 0 }));
const slots = new Map<string | undefined, Slot>();
const mentions = new Map<string, number>();
const removed = new Set<string>();
let stopObserving: (() => void) | undefined;

export function useProjectAccess(guildId?: string) {
  const check = () => canUseProjects(guildId);
  useExperimentStore(check);
  useOnboardingStore(check);
  useLurkingStore(check);
  useStreamerMode(hidePersonalInformation);
  return useAccess(check);
}

export function useProjectGuildOrder() {
  const guilds = useGuilds(), version = useUserSettingsStore(s => s.v);
  return useMemo(() => orderedFolders(guilds.map(g => g.id), getGuildFolders(), getGuildPositions(), true)
    .flatMap(folder => folder.guildIds), [guilds, version]);
}

function invalidate(slot: Slot) {
  ++slot.generation;
  slot.snapshot = loading;
}

function observeAccess() {
  const signature = () => eligibleGuilds().map(g => canCreateProject(g.id) ? "+" + g.id : g.id).join(",");
  return observeProjectAccess(signature, reload, reset);
}

function reset() {
  for (const slot of slots.values()) invalidate(slot);
  afterBatch(reload);
}

function reload() {
  for (const slot of slots.values()) void load(slot);
}

function acquire(scope?: string) {
  const existing = slots.get(scope);
  const slot = existing ?? { scope, readers: 0, generation: 0, snapshot: loading };
  ++slot.readers;
  if (!existing) {
    slots.set(scope, slot);
    stopObserving ??= observeAccess();
    void load(slot);
  }
  return () => {
    if (--slot.readers) return;
    queueMicrotask(() => {
      if (slot.readers || slots.get(scope) !== slot) return;
      slots.delete(scope);
      invalidate(slot);
      if (!slots.size) {
        stopObserving?.();
        stopObserving = undefined;
      }
      touch(useCatalog);
    });
  };
}

async function load(slot: Slot) {
  invalidate(slot);
  touch(useCatalog);
  const { scope, generation } = slot;
  const current = () => slot.generation === generation && slot.readers > 0 && canUseProjects(scope);
  if (!current()) return;
  try {
    const session = privatePanelSession(current);
    const result = scope ? await session.request<unknown[]>("GET", "/conjure/projects", undefined, { guild_id: [scope] }) :
      await session.request<unknown[]>("GET", "/conjure/users/@me/projects");
    session.assertCurrent();
    if (!Array.isArray(result)) throw new TypeError("Invalid project list");
    const byId = new Map<string, Project>();
    for (const item of result) {
      const p = projectSummary(item, session.account, mentions, scope);
      if (!p || removed.has(p.id)) continue;
      if (byId.has(p.id)) throw new TypeError("Ambiguous project list");
      byId.set(p.id, p);
    }
    if (!scope) for (const id of mentions.keys()) {
      if (byId.has(id) || removed.has(id)) continue;
      try {
        const details = await session.request<{ project?: unknown }>("GET", `/conjure/projects/${id}`);
        session.assertCurrent();
        const p = projectSummary(details?.project, session.account, mentions);
        if (p?.id === id && !removed.has(id)) byId.set(id, p);
      } catch (error) {
        if (!(error instanceof DiscordAPIError) || error.status !== 403 && error.status !== 404) throw error;
      }
    }
    session.assertCurrent();
    slot.snapshot = { rows: [...byId.values()].sort(byRecent), status: "success" };
  } catch {
    if (!current()) return;
    slot.snapshot = { status: "error", rows: empty };
  }
  touch(useCatalog);
}

function ownerOf(p: Project) {
  for (const slot of slots.values()) if (slot.snapshot.rows.includes(p)) return slot;
}

export function isCurrentProject(p: Project) {
  return !removed.has(p.id) && canUseProjects(projectGuild(p)) && !!ownerOf(p)?.readers;
}

export function useCurrentProject(p: Project) {
  useCatalog(s => s.v);
  const slot = ownerOf(p);
  useLayoutEffect(() => slot && acquire(slot.scope), [slot]);
  return !!slot && isCurrentProject(p);
}

export function projectChanged(p: Project, deleted = false) {
  if (!isCurrentProject(p)) return;
  if (deleted) removed.add(p.id);
  reload();
}

export async function acknowledgeProject(p: Project) {
  if (!p.unread || !isCurrentProject(p)) return;
  const session = privatePanelSession(() => isCurrentProject(p));
  const ack = idFromTimestamp(Date.now());
  await session.request("POST", `/conjuring/projects/${p.id}/ack/${ack}`, {});
  session.assertCurrent();
  clearBadge(p.id);
}

function clearBadge(id: string) {
  if (!mentions.has(id)) return;
  mentions.set(id, 0);
  for (const slot of slots.values()) {
    const { rows } = slot.snapshot;
    if (!rows.some(p => p.id === id && p.unread)) continue;
    slot.snapshot = { ...slot.snapshot, rows: rows.map(p => p.id === id ? { ...p, unread: false } : p) };
    touch(useCatalog);
  }
}

function retry() { reload(); }

export function useProjects(guildId?: string) {
  const allowed = useProjectAccess(guildId);
  useCatalog(s => s.v);
  useLayoutEffect(() => {
    if (!allowed) return;
    const releasePersonal = acquire();
    const releaseGuild = guildId && acquire(guildId);
    return () => { if (releaseGuild) releaseGuild(); releasePersonal(); };
  }, [guildId, allowed]);
  const owned = allowed ? slots.get(undefined)?.snapshot ?? loading : loading;
  const shared = guildId && allowed ? slots.get(guildId)?.snapshot ?? loading : undefined;
  return useMemo(() => {
    if (!shared) return { ...owned, retry };
    if (owned.status !== "success" || shared.status !== "success") {
      const status = owned.status === "error" || shared.status === "error" ? "error" as const : "loading" as const;
      return { rows: empty, status, retry };
    }
    const rows = new Map(shared.rows.map(p => [p.id, p]));
    for (const p of owned.rows) if (projectGuild(p) === guildId && p.owned) rows.set(p.id, p);
    return { rows: [...rows.values()].sort(byRecent), status: "success" as const, retry };
  }, [guildId, owned, shared]);
}

on<ReadyPayload>("READY", payload => {
  removed.clear();
  if (!isPartial(payload.read_state)) mentions.clear();
  for (const entry of entriesOf(payload.read_state)) {
    if (entry.read_state_type !== 6 || !snowflake(entry.id)) continue;
    const pending = snowflake(entry.last_acked_id) && (BigInt(entry.last_acked_id) & 0x3fffffn) !== 0n;
    mentions.set(entry.id, Math.max(entry.badge_count ?? 0, pending ? 1 : 0));
  }
});
on(["AUTH_SESSION_CHANGE", "LOGOUT"], () => { removed.clear(); mentions.clear(); });
on<{ ack_type: number; resource_id: string }>("GUILD_FEATURE_ACK", event => {
  if (event.ack_type === 6) clearBadge(event.resource_id);
});
on<{ project_id: string; removed?: boolean }>("CONJURING_PROJECT_UPDATE", event => {
  if (!snowflake(event.project_id)) return;
  if (event.removed) {
    removed.add(event.project_id);
    mentions.delete(event.project_id);
  } else removed.delete(event.project_id);
  afterBatch(reload);
});
