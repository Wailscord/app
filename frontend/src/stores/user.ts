import type { CurrentUser, Member, Message, User } from "@/discord/types";
import { normalizeRestrictedSchedule } from "@/discord/restrictedSchedule";
import { sameValue } from "@/utils/sameValue";
import { defineStore, touch, type Versioned } from "./core";
import { emit, on } from "./dispatcher";
import { normalizeReady, PassiveUpdate, type GatewayGuild, type ReadyPayload, type ReadySupplemental } from "./normalize";

interface UserState extends Versioned {
  users: Map<string, User>;
  currentUserId: string | null;
  authSession: { hash: string } | null;
  readyTOTP: boolean | undefined;
  authenticatorRevision: number;
  countryCode: string | null;
}

export const useUserStore = defineStore<UserState>(() => ({
  v: 0, users: new Map(), currentUserId: null, authSession: null, readyTOTP: undefined, authenticatorRevision: 0, countryCode: null,
}));

const PRESENCE_FIELDS = ["username", "avatar", "global_name", "discriminator", "bot", "primary_guild"] as const;

const accessRevision = { age: 0, media: 0, mfa: 0, email: 0, phone: 0, schedule: 0, links: 0 };

export function recordFamilyLinks(): number {
  return ++accessRevision.links;
}

export function beginAccountUpdate() {
  const { age, media, mfa, email, phone, schedule, links } = accessRevision;
  return <T>(reply: T): T => {
    if (reply == null || typeof reply !== "object" || !("id" in reply) || reply.id !== getCurrentUserId()) return reply;
    if (age === accessRevision.age && media === accessRevision.media && mfa === accessRevision.mfa &&
        email === accessRevision.email && phone === accessRevision.phone && schedule === accessRevision.schedule && links === accessRevision.links) return reply;
    const filtered = { ...reply } as T & Partial<CurrentUser>;
    if (age !== accessRevision.age) delete filtered.age_verification_status;
    if (age !== accessRevision.age || media !== accessRevision.media) delete filtered.nsfw_allowed;
    if (mfa !== accessRevision.mfa) {
      delete filtered.mfa_enabled;
      delete filtered.authenticator_types;
    }
    if (email !== accessRevision.email) {
      if (filtered.email !== getCurrentUser()?.email) delete filtered.email;
      delete filtered.verified;
    }
    if (phone !== accessRevision.phone && filtered.phone !== getCurrentUser()?.phone) delete filtered.phone;
    if (schedule !== accessRevision.schedule) delete filtered.restricted_schedule;
    if (links !== accessRevision.links) delete filtered.linked_users;
    return filtered;
  };
}

export function upsertUser(user: Partial<User> & { id: string }): boolean {
  return mergeUser(user, "public");
}

function mergeUser(user: Partial<User> & { id: string }, source: "public" | "account" | "presence"): boolean {
  const { users, currentUserId } = useUserStore.getState();
  const prev = users.get(user.id);
  if (prev && source === "public" && user.id === currentUserId) return false;
  if (source === "account" && user.id === currentUserId) {
    if ("age_verification_status" in user) accessRevision.age++;
    if ("nsfw_allowed" in user) accessRevision.media++;
    if ("mfa_enabled" in user || "authenticator_types" in user) accessRevision.mfa++;
    if ("email" in user || "verified" in user) accessRevision.email++;
    if ("phone" in user) accessRevision.phone++;
    if ("email" in user && user.email !== prev?.email && !("verified" in user) && prev?.verified) user = { ...user, verified: false };
    if ("restricted_schedule" in user) accessRevision.schedule++;
  }
  if (user.restricted_schedule !== undefined) user = { ...user, restricted_schedule: normalizeRestrictedSchedule(user.restricted_schedule) };
  if (prev != null && Object.entries(user).every(([k, v]) => sameValue(prev[k], v))) return false;
  users.set(user.id, { ...prev, ...user } as User);
  touch(useUserStore);
  emit("USER_CHANGE", { userId: user.id });
  return true;
}

export function upsertUsers(list: Iterable<(Partial<User> & { id: string }) | undefined | null>): void {
  for (const u of list) if (u != null) upsertUser(u);
}

export function getUser(id: string | null | undefined): User | undefined {
  return id == null ? undefined : useUserStore.getState().users.get(id);
}

export function getCurrentUser(): CurrentUser | undefined {
  const { currentUserId, users } = useUserStore.getState();
  return currentUserId == null ? undefined : (users.get(currentUserId) as CurrentUser | undefined);
}

export function getCurrentUserId(): string | null {
  return useUserStore.getState().currentUserId;
}

export const useCountryCode = () => useUserStore((s) => s.countryCode ?? "US");

export const useUser = (id: string | null | undefined) => useUserStore((s) => (id == null ? undefined : s.users.get(id)));

export const isLimitedAccount = (user: User | null | undefined) => Math.floor((user?.flags ?? 0) / 2 ** 44) % 2 === 1;

export const useCurrentUser = () =>
  useUserStore((s) => (s.currentUserId == null ? undefined : (s.users.get(s.currentUserId) as CurrentUser | undefined)));

function isUser(v: unknown): v is User {
  return typeof v === "object" && v != null && "id" in v && "username" in v;
}

function usersOfMessage(m: Partial<Message>): void {
  if (m.author != null && m.webhook_id == null) upsertUser(m.author);
  if (m.actor != null) upsertUser(m.actor);
  for (const { member, ...u } of m.mentions ?? []) {
    void member;
    upsertUser(u);
  }
  if (m.interaction?.user != null) upsertUser(m.interaction.user);
  const meta = m.interaction_metadata;
  if (meta != null && "user" in meta && isUser(meta.user)) upsertUser(meta.user);
  if (m.referenced_message != null) usersOfMessage(m.referenced_message);
}

on<ReadyPayload>("READY", (raw) => {
  const previous = getCurrentUserId();
  if (previous != null && previous !== raw.user.id) emit("LOGOUT", null);
  const r = normalizeReady(raw);
  const state = useUserStore.getState();
  state.users.clear();
  for (const [id, u] of r.users) state.users.set(id, u);
  state.users.set(r.user.id, { ...r.user, restricted_schedule: normalizeRestrictedSchedule(r.user.restricted_schedule) });
  const hash = raw.auth_session_id_hash;
  const factors = raw.auth?.authenticator_types;
  useUserStore.setState({
    currentUserId: r.user.id, authSession: typeof hash === "string" && hash ? { hash } : null,
    readyTOTP: Array.isArray(factors) && factors.every(Number.isInteger) ? factors.includes(2) : undefined,
    countryCode: raw.country_code ?? null,
  });
  touch(useUserStore);
  for (const msgs of Object.values(raw.cached_messages ?? {})) for (const m of msgs) usersOfMessage(m);
}, "first");

on<ReadySupplemental>("READY_SUPPLEMENTAL", (d) => {
  for (const c of d.lazy_private_channels ?? []) upsertUsers(c.recipients ?? []);
});

on<GatewayGuild>("GUILD_CREATE", (g) => {
  for (const m of g.members ?? []) if (m.user != null) upsertUser(m.user);
});

on<{ auth_session_id_hash?: string }>("AUTH_SESSION_CHANGE", ({ auth_session_id_hash: hash }) => {
  useUserStore.setState({ authSession: typeof hash === "string" && hash ? { hash } : null });
});

on(["AUTHENTICATOR_CREATE", "AUTHENTICATOR_UPDATE", "AUTHENTICATOR_DELETE"], () => {
  accessRevision.mfa++;
  useUserStore.setState(({ authenticatorRevision }) => ({ authenticatorRevision: authenticatorRevision + 1 }));
});

on<CurrentUser>("USER_UPDATE", (u) => mergeUser(u, "account"));

on<{ userId: string; restrictedSchedule: unknown }>("USER_RESTRICTED_SCHEDULE_UPDATE", ({ userId, restrictedSchedule }) => {
  if (userId === getCurrentUserId()) mergeUser({ id: userId, restricted_schedule: restrictedSchedule }, "account");
});

on<{ user: User }>("USER_UPDATE_PROFILE", (p) => upsertUser(p.user));

on<Partial<Message>>(["MESSAGE_CREATE", "MESSAGE_UPDATE"], usersOfMessage);

on<{ messages: Message[] }>("LOAD_MESSAGES_SUCCESS", (d) => {
  for (const m of d.messages) usersOfMessage(m);
});

on<Member & { guild_id: string }>(["GUILD_MEMBER_ADD", "GUILD_MEMBER_UPDATE"], (m) => {
  if (m.user != null) upsertUser(m.user);
});

on<PassiveUpdate>("PASSIVE_UPDATE_V2", (d) => {
  for (const m of d.updated_members ?? []) if (m.user != null) upsertUser(m.user);
});

on<{ members: Member[] }>("GUILD_MEMBERS_CHUNK", (d) => {
  for (const m of d.members) if (m.user != null) upsertUser(m.user);
});

on<{ user: User }>(["RELATIONSHIP_ADD", "RELATIONSHIP_UPDATE"], (d) => {
  if (d.user != null) upsertUser(d.user);
});

on<{ user: User }>("CHANNEL_RECIPIENT_ADD", (d) => upsertUser(d.user));

on<{ recipients?: User[] }>(["CHANNEL_CREATE", "CHANNEL_UPDATE"], (c) => upsertUsers(c.recipients ?? []));

on<{ user: Partial<User> & { id: string } }>("PRESENCE_UPDATE", (p) => {
  const prev = getUser(p.user.id);
  if (prev == null) return;
  const patch: Partial<User> & { id: string } = { id: p.user.id };
  for (const k of PRESENCE_FIELDS) if (k in p.user) Object.assign(patch, { [k]: p.user[k] });
  mergeUser(patch, "presence");
});

on<{ ops: { items?: { member?: Member }[]; item?: { member?: Member } }[] }>("GUILD_MEMBER_LIST_UPDATE", (d) => {
  for (const op of d.ops) {
    for (const item of op.items ?? []) if (item.member?.user != null) upsertUser(item.member.user);
    if (op.item?.member?.user != null) upsertUser(op.item.member.user);
  }
});
