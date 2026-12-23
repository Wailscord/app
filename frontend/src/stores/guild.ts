import type { Emoji, Guild, Member, Role, Sticker } from "@/discord/types";
import { sortRoles } from "@/utils/colors";
import { createMemo, defineStore, touch, type Versioned } from "./core";
import { on } from "./dispatcher";
import { getCurrentUserId } from "./user";
import { getMember } from "./member";
import { normalizeGuild, normalizeReady, type GatewayGuild, type NormalizedGuild, type ReadyPayload } from "./normalize";

interface GuildState extends Versioned {
  guilds: Map<string, Guild>;
  roles: Map<string, Map<string, Role>>;
  unavailable: Set<string>;
}

export const useGuildStore = defineStore<GuildState>(() => ({
  v: 0,
  guilds: new Map(),
  roles: new Map(),
  unavailable: new Set(),
}));

const memo = createMemo<unknown>();

function state() {
  return useGuildStore.getState();
}

function syncRecord(guildId: string, patch: Partial<Guild> = {}): void {
  const g = state().guilds.get(guildId);
  if (g == null) return;
  const roles = state().roles.get(guildId);
  state().guilds.set(guildId, { ...g, ...patch, roles: roles != null ? [...roles.values()] : g.roles });
  touch(useGuildStore);
}

function applyAssets<T extends Emoji | Sticker>(previous: T[] | undefined, changes: { full: boolean; items: T[]; deletes: string[] }): T[] {
  if (changes.full || !previous) return changes.items;
  if (!changes.items.length && !changes.deletes.length) return previous;
  const assets = new Map(previous.map((item) => [item.id, item]));
  for (const id of changes.deletes) assets.delete(id);
  for (const item of changes.items) assets.set(item.id, item);
  return [...assets.values()];
}

function applyGuild(n: NormalizedGuild): void {
  const s = state();
  if (n.unavailable) {
    s.unavailable.add(n.id);
    touch(useGuildStore);
    return;
  }
  s.unavailable.delete(n.id);
  const roles = n.roles.full ? new Map<string, Role>() : new Map(s.roles.get(n.id));
  for (const id of n.roles.deletes) roles.delete(id);
  for (const r of n.roles.items) roles.set(r.id, r);
  s.roles.set(n.id, roles);
  const prev = s.guilds.get(n.id);
  const base = n.guild ?? prev;
  if (base == null) return;
  s.guilds.set(n.id, {
    ...base,
    roles: [...roles.values()],
    ...n.metadata,
    emojis: applyAssets(prev?.emojis, n.emojis),
    stickers: applyAssets(prev?.stickers, n.stickers),
  });
  touch(useGuildStore);
}

export function getGuild(id: string | null | undefined): Guild | undefined {
  return id == null ? undefined : state().guilds.get(id);
}

export function isGuestGuild(id: string | null | undefined): boolean {
  return ((getMember(id, getCurrentUserId())?.flags ?? 0) & 16) !== 0;
}

export function isLurkingGuild(id: string | null | undefined): boolean {
  return getGuild(id)?.joined_at === null && !isGuestGuild(id);
}

export function isJoinedGuild(id: string | null | undefined): boolean {
  const guild = getGuild(id);
  return guild != null && guild.joined_at !== null && !isGuestGuild(id);
}

export function getGuilds(): Guild[] {
  return memo("guilds", [state().v], () => [...state().guilds.values()].filter((guild) => isJoinedGuild(guild.id))) as Guild[];
}

export function getRole(guildId: string, roleId: string): Role | undefined {
  return state().roles.get(guildId)?.get(roleId);
}

export function getRoles(guildId: string): ReadonlyMap<string, Role> {
  return state().roles.get(guildId) ?? new Map();
}

export function getRolesRecord(guildId: string): Record<string, Role> {
  return memo(`rolesRecord:${guildId}`, [state().v], () =>
    Object.fromEntries(state().roles.get(guildId) ?? []),
  ) as Record<string, Role>;
}

export function getSortedRoles(guildId: string): Role[] {
  return memo(`sorted:${guildId}`, [state().v], () => sortRoles(state().roles.get(guildId)?.values() ?? [])) as Role[];
}

export function getEveryoneRole(guildId: string): Role | undefined {
  return getRole(guildId, guildId);
}

export function isUnavailable(guildId: string): boolean {
  return state().unavailable.has(guildId);
}

const NONE: never[] = [];

export function getEmojis(guildId: string): Emoji[] {
  return getGuild(guildId)?.emojis ?? NONE;
}

export function getStickers(guildId: string): Sticker[] {
  return getGuild(guildId)?.stickers ?? NONE;
}

export const useGuild = (id: string | null | undefined) => useGuildStore((s) => (id == null ? undefined : s.guilds.get(id)));
export const useGuilds = () => useGuildStore(() => getGuilds());
export const useRole = (guildId: string | null | undefined, roleId: string) =>
  useGuildStore((s) => (guildId == null ? undefined : s.roles.get(guildId)?.get(roleId)));
export const useSortedRoles = (guildId: string) => useGuildStore(() => getSortedRoles(guildId));

on<ReadyPayload>("READY", (raw) => {
  const r = normalizeReady(raw);
  const s = state();
  const keep = new Set(r.guilds.map((g) => g.id));
  for (const id of [...s.guilds.keys()]) {
    if (!keep.has(id)) {
      s.guilds.delete(id);
      s.roles.delete(id);
    }
  }
  s.unavailable.clear();
  for (const g of r.guilds) applyGuild(g);
  touch(useGuildStore);
});

on<GatewayGuild>("GUILD_CREATE", (g) => applyGuild(normalizeGuild(g)));

on<Guild>("GUILD_UPDATE", (g) => {
  const prev = state().guilds.get(g.id);
  if (g.roles != null) state().roles.set(g.id, new Map(g.roles.map((r) => [r.id, r])));
  state().guilds.set(g.id, { ...prev, ...g, emojis: g.emojis ?? prev?.emojis ?? [], stickers: prev?.stickers ?? [] });
  syncRecord(g.id);
});

on<{ id: string; unavailable?: boolean }>("GUILD_DELETE", (d) => {
  const s = state();
  if (d.unavailable === true) {
    s.unavailable.add(d.id);
  } else {
    s.guilds.delete(d.id);
    s.roles.delete(d.id);
    s.unavailable.delete(d.id);
  }
  touch(useGuildStore);
});

on<{ guild_id: string; role: Role }>(["GUILD_ROLE_CREATE", "GUILD_ROLE_UPDATE"], (d) => {
  const roles = state().roles.get(d.guild_id) ?? new Map<string, Role>();
  roles.set(d.role.id, d.role);
  state().roles.set(d.guild_id, roles);
  syncRecord(d.guild_id);
});

on<{ guild_id: string; role_id: string }>("GUILD_ROLE_DELETE", (d) => {
  state().roles.get(d.guild_id)?.delete(d.role_id);
  syncRecord(d.guild_id);
});

on<{ guild_id: string; emojis: Emoji[] }>("GUILD_EMOJIS_UPDATE", (d) => syncRecord(d.guild_id, { emojis: d.emojis }));

on<{ guild_id: string; stickers: Sticker[] }>("GUILD_STICKERS_UPDATE", ({ guild_id, stickers }) => {
  const previous = getStickers(guild_id);
  if (previous.length && stickers.some((s) => !s.user && !s.user_id)) {
    const known = new Map(previous.map((s) => [s.id, s]));
    stickers = stickers.map((s) => {
      if (s.user || s.user_id) return s;
      const owner = known.get(s.id);
      if (owner?.user) return { ...s, user: owner.user };
      return owner?.user_id ? { ...s, user_id: owner.user_id } : s;
    });
  }
  syncRecord(guild_id, { stickers });
});

on<Member & { guild_id: string }>("GUILD_MEMBER_ADD", (m) => {
  if (m.user?.id === getCurrentUserId() && m.joined_at != null) syncRecord(m.guild_id, { joined_at: m.joined_at });
});

on<Member & { guild_id: string }>("GUILD_MEMBER_UPDATE", (member) => {
  if ((member.user?.id ?? member.user_id) === getCurrentUserId() && member.flags != null) syncRecord(member.guild_id);
});
