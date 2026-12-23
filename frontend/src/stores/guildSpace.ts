import type { GuildSpace, GuildSpaceCatalogEntry, GuildSpaceHydration, GuildSpaceWidgetConfig } from "@/discord/guildSpace";
import { availableCatalog, hasDraftChanges, moveWidget, newWidget, normalizeWidgets, seedWidgets } from "@/views/guildSpace/draft";
import { Permissions } from "@/utils/permissions";
import { afterBatch, defineStore, touch } from "./core";
import { on } from "./dispatcher";
import { getGuild, useGuildStore } from "./guild";
import { useMemberStore } from "./member";
import { can, canKeepManagementDraft } from "./permission";
import { getRolePreview } from "./rolePreview";
import { useUserStore } from "./user";

export type HubStatus = "idle" | "loading" | "success" | "error";
export interface GuildSpacePowerupFeatures {
  additional_emoji_slots: number;
  additional_sound_slots: number;
  additional_sticker_slots: number;
  features: string[];
  total_emoji_slots: number;
  total_sound_slots: number;
  total_sticker_slots: number;
}
export interface GuildSpacePowerup {
  type: "level" | "perk";
  skuId: string;
  title: string;
  cost: number;
  dependencies: string[];
  description?: string;
  animatedImageUrl?: string;
  staticImageUrl?: string;
  storeRemovalDate?: string;
  deactivationCooldownPeriodDays?: number;
  features?: GuildSpacePowerupFeatures;
}
export interface GuildSpacePowerupEntitlement {
  id: string;
  sku_id: string;
  ends_at?: string | null;
  tenant_metadata?: Record<string, unknown>;
  sku?: {
    id?: string;
    dependent_sku_id?: string | null;
    powerup_metadata?: { boost_price?: number; [key: string]: unknown };
    tenant_metadata?: { guild_monetization?: { powerup?: unknown; game_server?: Record<string, unknown> } };
  };
  [key: string]: unknown;
}
export interface GuildSpaceEntry {
  space?: GuildSpace;
  status: HubStatus;
  missing: boolean;
  error?: string;
  catalog?: GuildSpaceCatalogEntry[];
  catalogStatus: HubStatus;
  catalogError?: string;
  hydration: Map<string, GuildSpaceHydration>;
  hydrationAttempts: Map<string, number>;
  request?: object;
  spacePromise?: Promise<GuildSpace>;
  catalogRequest?: object;
  hydrationRequest?: object;
  powerupRequest?: Promise<void>;
  powerupStatus: HubStatus;
  powerupError?: string;
  powerups: Map<string, GuildSpacePowerup>;
  powerupEntitlements: GuildSpacePowerupEntitlement[];
  unlocked: Set<string>;
  draft?: GuildSpace;
  initial?: GuildSpace;
  saveStatus: "idle" | "saving" | "error";
  saveError?: string;
  fetchRetry?: number;
  hydrationRetry?: number;
  fetchAttempts: number;
}
export const useGuildSpaceStore = defineStore(() => ({ v: 0, entries: new Map<string, GuildSpaceEntry>() }));
export function guildSpaceEntry(guildId: string): GuildSpaceEntry {
  const entries = useGuildSpaceStore.getState().entries;
  let entry = entries.get(guildId);
  if (!entry) {
    entry = { status: "idle", missing: false, catalogStatus: "idle", hydration: new Map(), hydrationAttempts: new Map(),
      saveStatus: "idle", powerupStatus: "idle", powerups: new Map(), powerupEntitlements: [], unlocked: new Set(), fetchAttempts: 0 };
    entries.set(guildId, entry);
  }
  return entry;
}
export function isCurrentGuildSpaceEntry(guildId: string, entry: GuildSpaceEntry): boolean {
  return useGuildSpaceStore.getState().entries.get(guildId) === entry;
}
export function notifyGuildSpace(): void { touch(useGuildSpaceStore); }
export function getGuildSpace(guildId: string): GuildSpace | undefined { return useGuildSpaceStore.getState().entries.get(guildId)?.space; }
export function useGuildSpace(guildId: string): GuildSpace | undefined {
  return useGuildSpaceStore((state) => { void state.v; return state.entries.get(guildId)?.space; });
}
export function canEditGuildSpace(guildId: string): boolean { return can(Permissions.MANAGE_GUILD, getGuild(guildId)); }
export function retainGuildSpaceDraft(guildId: string): boolean {
  return getRolePreview(guildId) ? canKeepManagementDraft(guildId) : canEditGuildSpace(guildId);
}
export function beginGuildSpaceEdit(guildId: string): void {
  const entry = guildSpaceEntry(guildId);
  if (!canEditGuildSpace(guildId) || !entry.space || entry.draft || (entry.missing && !entry.catalog && entry.catalogStatus !== "error")) return;
  entry.initial = { ...entry.space, header: { ...entry.space.header }, widgets: normalizeWidgets(entry.space.widgets) };
  entry.draft = { ...entry.initial, widgets: entry.missing ? seedWidgets(entry.catalog ?? []) : entry.initial.widgets };
  entry.saveStatus = "idle";
  entry.saveError = undefined;
  notifyGuildSpace();
}
export function cancelGuildSpaceEdit(guildId: string): void {
  const entry = guildSpaceEntry(guildId);
  if (entry.saveStatus === "saving") return;
  entry.draft = undefined;
  entry.initial = undefined;
  entry.saveStatus = "idle";
  entry.saveError = undefined;
  notifyGuildSpace();
}
export function changeGuildSpaceDraft(guildId: string, change: (draft: GuildSpace) => GuildSpace): void {
  const entry = guildSpaceEntry(guildId);
  if (!canEditGuildSpace(guildId) || !entry.draft || entry.saveStatus === "saving") return;
  entry.draft = change(entry.draft);
  entry.saveError = undefined;
  entry.saveStatus = "idle";
  notifyGuildSpace();
}
export function updateGuildSpaceConfig(guildId: string, id: string, config: GuildSpaceWidgetConfig): void {
  changeGuildSpaceDraft(guildId, (draft) => ({ ...draft, widgets: draft.widgets.map((widget) => widget.id === id ? { ...widget, config } : widget) }));
}
export function addGuildSpaceWidget(guildId: string, type: string, column = 0, index?: number): void {
  const entry = guildSpaceEntry(guildId);
  if (!entry.draft) return;
  const item = availableCatalog(entry.catalog ?? [], entry.draft.widgets).find((candidate) => candidate.type === type);
  if (!item) return;
  const widget = newWidget(item);
  changeGuildSpaceDraft(guildId, (draft) => ({ ...draft, widgets: moveWidget([...draft.widgets, widget], widget.id, column,
    index ?? draft.widgets.filter((other) => other.position.column === column).length) }));
}
export function moveGuildSpaceWidget(guildId: string, id: string, column: number, index: number): void {
  changeGuildSpaceDraft(guildId, (draft) => ({ ...draft, widgets: moveWidget(draft.widgets, id, column, index) }));
}
export function removeGuildSpaceWidget(guildId: string, id: string): void {
  changeGuildSpaceDraft(guildId, (draft) => ({ ...draft, widgets: normalizeWidgets(draft.widgets.filter((widget) => widget.id !== id)) }));
}
export function guildSpaceHasChanges(guildId: string): boolean {
  const entry = guildSpaceEntry(guildId);
  return !!entry.draft && !!entry.initial && hasDraftChanges(entry.initial, entry.draft);
}
function clearEntry(entry: GuildSpaceEntry): void {
  clearTimeout(entry.fetchRetry);
  clearTimeout(entry.hydrationRetry);
}
on(["READY", "LOGOUT"], () => {
  for (const entry of useGuildSpaceStore.getState().entries.values()) clearEntry(entry);
  useGuildSpaceStore.getState().entries.clear();
  notifyGuildSpace();
});
on<{ id: string; unavailable?: boolean }>("GUILD_DELETE", ({ id, unavailable }) => {
  if (unavailable) return;
  const entry = useGuildSpaceStore.getState().entries.get(id);
  if (entry) clearEntry(entry);
  useGuildSpaceStore.getState().entries.delete(id);
  notifyGuildSpace();
});
function discardUnauthorizedDrafts(): void {
  afterBatch(() => {
    for (const [guildId, entry] of useGuildSpaceStore.getState().entries) {
      if (entry.draft && entry.saveStatus !== "saving" && !retainGuildSpaceDraft(guildId)) cancelGuildSpaceEdit(guildId);
    }
  });
}
useGuildStore.subscribe(discardUnauthorizedDrafts);
useMemberStore.subscribe(discardUnauthorizedDrafts);
useUserStore.subscribe(discardUnauthorizedDrafts);
export { loadGuildSpace, loadGuildSpaceCatalog, hydrateGuildSpace, saveGuildSpace, saveGuildSpaceSettings, loadGuildSpacePowerups } from "./actions/guildSpace";
