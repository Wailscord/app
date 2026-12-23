import type { Channel, Message } from "@/discord/types";
import { subscriptionInventory } from "@/stores/actions/billing";
import { api, DiscordAPIError } from "@/stores/actions/messages";
import { withSquadChange } from "@/stores/actions/premiumGroup";
import { privatePanelSession, type PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { codedLinkSession, visibleLinkLookups } from "@/stores/codedLinks";
import { defineStore, touch } from "@/stores/core";
import { on } from "@/stores/dispatcher";
import { snowflake } from "@/utils/snowflake";
import { MessageType } from "../../constants";
import { privateOffer } from "./privateOffer";

interface Invite {
  id: string; subscription: string; primary_user: string; user_id: string;
  accepted_at?: string | null; removed_at?: string | null;
}
interface Membership { subscription_id: string; member_type: number }
type Status = "pending" | "removed" | "accepted";
interface Entry { subscription: string; primary: string; member: string; status: Status }
const entries = new Map<string, Entry | "missing" | "error">();
const lookups = visibleLinkLookups();
const useInvites = defineStore(() => ({ v: 0 }));
const root = "/users/@me/premium-group";
on<{ subscription: string; member: string; status: "accepted" | "removed" }>("SQUAD_SEAT_CHANGED", (change) => {
  for (const [id, entry] of entries) {
    if (typeof entry !== "object" || entry.subscription !== change.subscription || entry.member !== change.member) continue;
    if (entry.status === "pending" || entry.status === "accepted" && change.status === "removed") {
      entries.set(id, { ...entry, status: change.status });
    }
  }
  touch(useInvites);
});
on(["READY", "LOGOUT", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED"], () => {
  entries.clear();
  touch(useInvites);
});

export interface SquadSource {
  id: string; primary: string; member: string; sent: boolean; current(): boolean;
}

export function squadSource(message: Message, channel: Channel): SquadSource | undefined {
  const source = privateOffer(message, channel, MessageType.PREMIUM_GROUP_INVITE);
  if (source) return { id: source.id, primary: source.sender, member: source.recipient, sent: source.sent, current: source.current };
}

function parse(source: SquadSource, row: Invite): Entry {
  if (row.id !== source.id || row.primary_user !== source.primary || row.user_id !== source.member || !snowflake(row.subscription)) {
    throw new Error("Unrelated Nitro Squad invitation");
  }
  return { primary: source.primary, member: source.member, subscription: row.subscription,
    status: row.removed_at != null ? "removed" : row.accepted_at != null ? "accepted" : "pending" };
}

function lookup(source: SquadSource) {
  const entry = entries.get(source.id);
  if (typeof entry !== "object") return entry;
  return entry.primary === source.primary && entry.member === source.member ? entry : "error";
}
export function useSquadStatus(source: SquadSource) {
  return useInvites(() => {
    const entry = lookup(source);
    return typeof entry === "object" ? entry.status : entry;
  });
}

function publish(id: string, value: Entry | "missing" | "error") {
  entries.set(id, value);
  touch(useInvites);
}
export function watchSquadInvite(source: SquadSource) {
  if (entries.has(source.id)) return;
  return lookups.watch(source.id, source.current, async (signal, current) => {
    try {
      const invite = await api<Invite>("GET", `${root}/invites/${source.id}`, undefined, undefined, undefined, signal);
      if (current()) publish(source.id, parse(source, invite));
    } catch (error) {
      if (current()) publish(source.id, error instanceof DiscordAPIError && error.status === 404 ? "missing" : "error");
    }
  });
}

function pending(source: SquadSource) {
  const entry = lookup(source);
  if (typeof entry !== "object" || entry.status !== "pending") throw new Error("No pending Nitro Squad invitation");
  return entry;
}

async function currentPlan(session: PrivatePanelSession) {
  const rows = await subscriptionInventory(session);
  let plan: string | undefined;
  for (const row of rows) {
    if (!Number.isInteger(row.type)) throw new Error("Invalid subscription type");
    if (row.type !== 1 || row.status === 0 || row.status === 4) continue;
    if (plan || !snowflake(row.id) || row.user_id !== session.account || !Number.isInteger(row.status) ||
        !Array.isArray(row.items) || !row.items.length || !row.items.every((item) => snowflake(item.plan_id) && Number.isSafeInteger(item.quantity))) {
      throw new Error("Unknown Nitro subscription");
    }
    plan = JSON.stringify([row.id, row.status, row.current_period_end, row.items.map((item) => [item.plan_id, item.quantity])]);
  }
  return plan;
}

async function check(source: SquadSource, session: PrivatePanelSession) {
  const entry = pending(source);
  const membership = await session.request<Membership | null>("GET", `${root}/membership`);
  if (source.sent) {
    if (membership?.member_type !== 1 || membership.subscription_id !== entry.subscription) throw new Error("Not the plan owner");
  } else if (membership !== null) throw new Error("Already a plan member");
  const plan = source.sent ? undefined : await currentPlan(session);
  let fresh: Entry;
  try {
    fresh = parse(source, await session.request<Invite>("GET", `${root}/invites/${source.id}`));
  } catch (error) {
    session.assertCurrent();
    if (error instanceof DiscordAPIError && error.status === 404) publish(source.id, "missing");
    throw error;
  }
  session.assertCurrent();
  if (pending(source) !== entry || fresh.subscription !== entry.subscription) throw new Error("Invitation changed");
  if (fresh.status !== "pending") {
    publish(source.id, fresh);
    throw new SquadInviteClosed(fresh.status);
  }
  return plan;
}

function settle(source: SquadSource, entry: Entry, status: Status) {
  if (status === "accepted") {
    for (const prior of entries.values()) {
      if (typeof prior === "object" && prior.subscription === entry.subscription && prior.member === entry.member && prior.status === "pending") {
        prior.status = "removed";
      }
    }
  }
  publish(source.id, { ...entry, status });
}

export class SquadInviteClosed extends Error {
  constructor(readonly status: "accepted" | "removed") { super("Invitation no longer pending"); }
}

export async function reviewSquadInvite(source: SquadSource, open: () => boolean) {
  const session = privatePanelSession(() => open() && source.current());
  const entry = pending(source);
  const plan = await check(source, session);
  return {
    existing: plan != null,
    async confirm() {
      session.assertCurrent();
      const login = codedLinkSession();
      if (pending(source) !== entry) throw new Error("Stale Nitro Squad review");
      return withSquadChange(async () => {
        if (await check(source, session) !== plan) throw new Error("Subscription changed since review");
        session.assertCurrent();
        const path = `/users/@me/billing/subscriptions/${entry.subscription}/members/${entry.member}/invite`;
        try {
          await session.request(source.sent ? "DELETE" : "PATCH", path);
        } catch (error) {
          if (!login.aborted && error instanceof DiscordAPIError) {
            if (error.code === 100125) settle(source, entry, "accepted");
            else if (error.status === 404 || error.code === 10013) settle(source, entry, "removed");
          }
          throw error;
        }
        if (!login.aborted) settle(source, entry, source.sent ? "removed" : "accepted");
      });
    },
  };
}
