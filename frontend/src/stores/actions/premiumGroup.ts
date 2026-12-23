import type { User } from "@/discord/types";
import { snowflake } from "@/utils/snowflake";
import { codedLinkSession } from "../codedLinks";
import { emit } from "../dispatcher";
import { isBlockedOrIgnored, isFriend } from "../relationship";
import { getCurrentUser } from "../user";
import { ownedSquadPlan, squadRole, subscriptionInventory, type SquadPlan } from "./billing";
import { DiscordAPIError } from "./messages";
import { privatePanelSession, type PrivatePanelSession } from "./privatePanelSession";

export const squadSeats = 5;
export const squadHelp = "https://support.discord.com/hc/en-us/articles/36320645875479";
const root = "/users/@me/billing/subscriptions";
type Seat = { user: User; accepted: string | null };
export interface SquadRoster {
  plan: SquadPlan; owner: User; members: Seat[]; invited: Seat[]; available: number; canInvite: boolean;
}
interface WireSeat { member_type: number; user: User; accepted_at?: string | null }
interface Membership { subscription_id: string; member_type: number; subscription_status: number; current_period_end: string }
export interface Candidate { user: User; eligible: boolean }
export interface CandidatePage { rows: Candidate[]; next: number | null }
export interface InviteResult { user: User; sent: boolean }

let submitting: AbortSignal | undefined;
export async function withSquadChange<T>(run: () => Promise<T>) {
  const login = codedLinkSession();
  if (submitting === login) throw new Error("Nitro Squad update in progress");
  submitting = login;
  try { return await run(); }
  finally { if (submitting === login) submitting = undefined; }
}

function account(session: PrivatePanelSession, owner: boolean) {
  session.assertCurrent();
  if (squadRole(getCurrentUser()) !== (owner ? "owner" : "member")) throw new Error("Nitro Squad role changed");
}
function identity(user: User): User {
  if (!snowflake(user?.id) || !user.username || typeof user.username !== "string" || user.bot || user.system) throw new Error("Invalid plan user");
  return { id: user.id, username: user.username, discriminator: user.discriminator, global_name: user.global_name, avatar: user.avatar };
}

export async function loadSquad(session: PrivatePanelSession, owned?: SquadPlan): Promise<SquadRoster> {
  account(session, !!owned);
  let plan = owned;
  if (!plan) {
    const membership = await session.request<Membership | null>("GET", "/users/@me/premium-group/membership");
    if (membership?.member_type !== 2) throw new Error("Missing Nitro Squad membership");
    plan = { id: membership.subscription_id, status: membership.subscription_status, end: Date.parse(membership.current_period_end) };
    account(session, false);
  }
  if (!snowflake(plan.id) || !Number.isInteger(plan.status) || !Number.isFinite(plan.end)) throw new Error("Unknown Nitro Squad plan");
  const seats = await session.request<WireSeat[]>("GET", `${root}/${plan.id}/members`);
  account(session, !!owned);
  const seen = new Set<string>();
  let owner: User | undefined;
  const members: Seat[] = [], invited: Seat[] = [];
  for (const seat of seats) {
    const user = identity(seat.user);
    if (seen.has(user.id)) throw new Error("Duplicate seat");
    seen.add(user.id);
    if (seat.member_type === 1 && !owner) owner = user;
    else if (seat.member_type === 2) {
      const accepted = seat.accepted_at ?? null;
      if (accepted !== null && !Number.isFinite(Date.parse(accepted))) throw new Error("Invalid membership date");
      (accepted === null ? invited : members).push({ user, accepted });
    } else throw new Error("Unknown seat type");
  }
  if (!owner || (owned ? owner.id !== session.account : !members.some((row) => row.user.id === session.account))) {
    throw new Error("Not a member of this plan");
  }
  const available = owned ? Math.max(0, squadSeats - members.length - invited.length) : 0;
  return { plan, owner, members, invited: owned ? invited : [], available,
    canInvite: available > 0 && (plan.status === 1 || plan.status === 3 || plan.status === 9) && plan.end > Date.now() };
}

function selectable(roster: SquadRoster, id: string) {
  return id !== roster.owner.id && isFriend(id) && !isBlockedOrIgnored(id) &&
    !roster.members.some((r) => r.user.id === id) && !roster.invited.some((r) => r.user.id === id);
}

export async function squadCandidates(session: PrivatePanelSession, roster: SquadRoster, search: string, index: number): Promise<CandidatePage> {
  account(session, true);
  if (!roster.canInvite || roster.owner.id !== session.account || !Number.isSafeInteger(index) || index < 0) throw new Error("Invalid search");
  const page = await session.request<{ users: User[]; ineligible_users?: User[]; next_index?: number | null }>("GET",
    `${root}/${roster.plan.id}/eligible-users`, undefined, { index: [String(index)], search_query: [search], include_ineligible: ["true"] });
  account(session, true);
  const next = page.next_index ?? null;
  if (next !== null && (!Number.isSafeInteger(next) || next <= index)) throw new Error("Invalid invite cursor");
  const rows: Candidate[] = [];
  const denied = new Set(page.ineligible_users?.map((user) => user.id));
  const seen = new Set<string>();
  for (const users of [page.users, page.ineligible_users ?? []]) for (const user of users) {
    if (seen.has(user.id) || !selectable(roster, user.id)) continue;
    seen.add(user.id);
    rows.push({ user: identity(user), eligible: !denied.has(user.id) });
  }
  return { next, rows };
}

async function refresh(session: PrivatePanelSession, roster: SquadRoster) {
  const owner = roster.owner.id === session.account;
  account(session, owner);
  let plan: SquadPlan | undefined;
  if (owner) {
    const rows = await subscriptionInventory(session);
    const row = rows.find((row) => row.id === roster.plan.id);
    plan = row && ownedSquadPlan(row, session.account);
    if (!plan) throw new Error("No longer the plan owner");
  }
  const fresh = await loadSquad(session, plan);
  if (fresh.owner.id !== roster.owner.id || fresh.plan.id !== roster.plan.id || fresh.plan.status !== roster.plan.status || fresh.plan.end !== roster.plan.end) {
    throw new Error("Plan changed since review");
  }
  return fresh;
}

export function inviteToSquad(session: PrivatePanelSession, roster: SquadRoster, picks: readonly Candidate[]) {
  return withSquadChange(async () => {
    account(session, true);
    const ids = picks.map((row) => row.user.id);
    if (!roster.canInvite || !ids.length || ids.length > roster.available || new Set(ids).size !== ids.length ||
        picks.some((row) => !row.eligible || !snowflake(row.user.id) || !selectable(roster, row.user.id))) throw new Error("Invalid recipients");
    const fresh = await refresh(session, roster);
    if (!fresh.canInvite || ids.length > fresh.available) throw new Error("Seats are no longer available");
    const guarded = privatePanelSession(() => {
      account(session, true);
      return ids.every((id) => selectable(fresh, id));
    });
    const result = await guarded.request<{ invited_users: string[]; ineligible_users: string[] }>("POST",
      `${root}/${fresh.plan.id}/invites`, { user_ids: ids });
    guarded.assertCurrent();
    const remaining = new Set(ids), rows: InviteResult[] = [];
    for (const sent of [true, false]) {
      for (const id of sent ? result.invited_users : result.ineligible_users) {
        const pick = picks.find((row) => row.user.id === id);
        if (!pick || !remaining.delete(id)) throw new Error("Unrecognized invite result");
        rows.push({ user: pick.user, sent });
      }
    }
    if (remaining.size) throw new Error("Incomplete invite result");
    return rows;
  });
}

export function removeSquadSeat(session: PrivatePanelSession, roster: SquadRoster, target: Seat) {
  return withSquadChange(async () => {
    const owner = roster.owner.id === session.account, id = target.user.id;
    const pending = target.accepted === null;
    if (id === roster.owner.id || !owner && (session.account !== id || pending) ||
        !(pending ? roster.invited : roster.members).includes(target)) throw new Error("Not your seat to remove");
    const fresh = await refresh(session, roster);
    if (!(pending ? fresh.invited : fresh.members).some((row) => row.user.id === id && row.accepted === target.accepted)) {
      throw new Error("Seat changed since review");
    }
    const login = codedLinkSession();
    account(session, owner);
    const change = { subscription: fresh.plan.id, member: id };
    try {
      await session.request("DELETE", `${root}/${fresh.plan.id}/members/${id}${pending ? "/invite" : ""}`);
    } catch (error) {
      if (!login.aborted && pending && error instanceof DiscordAPIError && error.code === 100125) {
        emit("SQUAD_SEAT_CHANGED", { ...change, status: "accepted" });
      }
      throw error;
    }
    if (!login.aborted) emit("SQUAD_SEAT_CHANGED", { ...change, status: "removed" });
  });
}
