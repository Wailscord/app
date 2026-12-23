import type { Member, Message, User } from "@/discord/types";
import { highestIconRole } from "@/discord/roleIcons";
import { memberColorRole, roleColor, type ResolvedRoleColor } from "@/utils/colors";
import { sameValue } from "@/utils/sameValue";
import { compareIds } from "@/utils/snowflake";
import { createMemo, defineStore, getOrCreate, touch, type Versioned } from "./core";
import { emit, on } from "./dispatcher";
import { useRolePreviewStore } from "./rolePreview";
import { getCurrentUserId } from "./user";
import { getGuild, getRolesRecord, useGuildStore } from "./guild";
import { normalizeGuild, normalizeReady, type GatewayGuild, type ReadyPayload, type ReadySupplemental, hydrateMember, PassiveUpdate } from "./normalize";

export type StoredMember = Member & { user_id: string; guild_id: string };

interface MemberState extends Versioned {
  members: Map<string, Map<string, StoredMember>>;
}

export const useMemberStore = defineStore<MemberState>(() => ({ v: 0, members: new Map() }));

const memo = createMemo<unknown>();
const state = () => useMemberStore.getState();

export function putMember(guildId: string, member: Member, merge = false): void {
  const userId = member.user?.id ?? member.user_id;
  if (userId == null) return;
  const { user, ...rest } = member;
  void user;
  const guild = getOrCreate(state().members, guildId, () => new Map<string, StoredMember>());
  const stored = guild.get(userId);
  const prev = merge ? stored : undefined;
  const next = { ...prev, ...rest, roles: rest.roles ?? prev?.roles ?? [], joined_at: rest.joined_at ?? prev?.joined_at ?? null, user_id: userId, guild_id: guildId };
  if (stored && sameValue(stored, next)) return;
  guild.set(userId, next);
  touch(useMemberStore);
  emit("MEMBER_CHANGE", { guildId, userId });
  if (userId === getCurrentUserId()) emit("CURRENT_MEMBER_CHANGE", { guildId });
}

export function getMember(guildId: string | null | undefined, userId: string | null | undefined): StoredMember | undefined {
  if (guildId == null || userId == null) return undefined;
  return state().members.get(guildId)?.get(userId);
}

export function isMember(guildId: string, userId: string): boolean {
  return state().members.get(guildId)?.has(userId) === true;
}

export function getMembers(guildId: string): StoredMember[] {
  return memo(`members:${guildId}`, [state().v], () => [...(state().members.get(guildId)?.values() ?? [])]) as StoredMember[];
}

export function memberOf(userId: string): string[] {
  return [...state().members].filter(([, m]) => m.has(userId)).map(([g]) => g);
}

export function getNick(guildId: string | null | undefined, userId: string): string | null {
  return getMember(guildId, userId)?.nick ?? null;
}

function colorOf(guildId: string, roleIds: readonly string[]): ResolvedRoleColor | null {
  const role = memberColorRole(getRolesRecord(guildId), roleIds);
  if (!role) return null;
  return memo(`color:${guildId}:${role.id}`, [useGuildStore.getState().v], () => roleColor(role, getGuild(guildId))) as ResolvedRoleColor | null;
}

export function getMemberColor(guildId: string | null | undefined, userId: string): ResolvedRoleColor | null {
  const member = getMember(guildId, userId);
  return guildId == null || member == null ? null : colorOf(guildId, member.roles);
}

export function getHoistRoleId(guildId: string, userId: string): string | null {
  const member = getMember(guildId, userId);
  if (member == null) return null;
  const roles = getRolesRecord(guildId);
  let best: { id: string; position: number } | null = null;
  for (const id of member.roles) {
    const r = roles[id];
    if (r?.hoist === true && (best == null || r.position > best.position || (r.position === best.position && compareIds(r.id, best.id) < 0))) best = r;
  }
  return best?.id ?? null;
}

export const useMember = (guildId: string | null | undefined, userId: string | null | undefined) =>
  useMemberStore((s) => (guildId == null || userId == null ? undefined : s.members.get(guildId)?.get(userId)));

export function useMemberIconRole(guildId: string | null | undefined, userId: string, ids: readonly string[] | undefined) {
  const preview = useRolePreviewStore((s) => guildId && s.byGuild.get(guildId)?.userId === userId ? s.byGuild.get(guildId)?.roleIds : undefined);
  return useGuildStore((s) => {
    const selected = preview ?? ids;
    if (!guildId || !selected?.length) return;
    const guild = s.guilds.get(guildId), roles = s.roles.get(guildId);
    if (guild && roles) return highestIconRole(guild, roles, selected);
  });
}

export function useMemberColor(guildId: string | null | undefined, userId: string) {
  const color = () => {
    const preview = guildId ? useRolePreviewStore.getState().byGuild.get(guildId) : undefined;
    return guildId && preview?.userId === userId ? colorOf(guildId, preview.roleIds) : getMemberColor(guildId, userId);
  };
  useGuildStore(color);
  useRolePreviewStore(color);
  return useMemberStore(color);
}

on<ReadyPayload>("READY", (raw) => {
  const r = normalizeReady(raw);
  state().members.clear();
  for (const g of r.guilds) for (const m of g.members) putMember(g.id, m);
  touch(useMemberStore);
});

on<ReadySupplemental>("READY_SUPPLEMENTAL", (d) => {
  d.guilds?.forEach((g, i) => {
    for (const m of d.merged_members?.[i] ?? []) putMember(g.id, hydrateMember(m));
  });
});

on<GatewayGuild>("GUILD_CREATE", (g) => {
  for (const m of normalizeGuild(g).members) putMember(g.id, m);
});

on<{ id: string; unavailable?: boolean }>("GUILD_DELETE", (d) => {
  if (d.unavailable !== true && state().members.delete(d.id)) touch(useMemberStore);
});

on<Member & { guild_id: string }>(["GUILD_MEMBER_ADD", "GUILD_MEMBER_UPDATE"], (m) => putMember(m.guild_id, m, true));

on<{ guild_id: string; user: User }>("GUILD_MEMBER_REMOVE", (d) => {
  if (state().members.get(d.guild_id)?.delete(d.user.id) === true) touch(useMemberStore);
});

on<{ guild_id: string; members: Member[] }>("GUILD_MEMBERS_CHUNK", (d) => {
  for (const m of d.members) putMember(d.guild_id, m);
});

on<{ guild_id: string; ops: { items?: { member?: Member }[]; item?: { member?: Member } }[] }>(
  "GUILD_MEMBER_LIST_UPDATE",
  (d) => {
    for (const op of d.ops) {
      for (const item of op.items ?? []) if (item.member != null) putMember(d.guild_id, item.member);
      if (op.item?.member != null) putMember(d.guild_id, op.item.member);
    }
  },
);

function membersOfMessage(m: Partial<Message> & { guild_id?: string }): void {
  if (m.guild_id == null) return;
  const me = getCurrentUserId();
  if (m.member != null && m.author != null && m.author.id !== me && m.webhook_id == null) {
    putMember(m.guild_id, { ...m.member, user: m.author }, true);
  }
  for (const u of m.mentions ?? []) {
    if (u.member != null && u.id !== me) putMember(m.guild_id, { ...u.member, user: u }, true);
  }
}

on<Partial<Message> & { guild_id?: string }>(["MESSAGE_CREATE", "MESSAGE_UPDATE"], membersOfMessage);

on<{ guild_id?: string; member?: Member }>(["TYPING_START", "VOICE_STATE_UPDATE"], (d) => {
  if (d.guild_id != null && d.member != null) putMember(d.guild_id, d.member, true);
});

on<PassiveUpdate>("PASSIVE_UPDATE_V2", (d) => {
  for (const m of d.updated_members ?? []) putMember(d.guild_id, m);
});

