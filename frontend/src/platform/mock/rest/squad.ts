import type { CurrentUser, Message, User } from "@/discord/types";
import { dispatch } from "../emitter";
import { DMS } from "../fixtures/dms";
import type { GuildBoostMockState } from "../fixtures/guildBoosts";
import { Writer } from "../fixtures/kit";
import { ME, U } from "../fixtures/users";
import type { MockState } from "../state";
import { DAY, NOW, iso, sf } from "../util";
import { fail, noContent, ok, q1, type Handler, type Route } from "./core";
import { openDM } from "./people";

interface Seat { id: string; user: User; accepted_at: string | null; removed_at: string | null }
interface Squad {
  mode: string; primary: User; subscription: string; status: number; end: string; seats: Seat[]; reads: number;
}
function seat(user: User, id: string, accepted = false): Seat {
  return { user, id, accepted_at: accepted ? iso(NOW) : null, removed_at: null };
}
function occupied(squad: Squad, id: string) {
  return squad.seats.find((row) => row.user.id === id && !row.removed_at);
}
export function squadUser(squad: Squad): CurrentUser {
  const owner = squad.primary.id === ME.id;
  if (owner || occupied(squad, ME.id)?.accepted_at) return { ...ME, premium: true, premium_type: 2,
    premium_state: { premium_source: 4, premium_subscription_group_role: owner ? 1 : 2 } };
  return squad.mode === "group-new" || squad.seats.some((s) => s.user.id === ME.id && s.accepted_at)
    ? { ...ME, premium: false, premium_type: 0, premium_state: null } : ME;
}
export const squadPlan = "1432523012455792640";
export function startSquad(squad: Squad | undefined, id: string, plans: readonly { plan_id: string }[], end: string) {
  if (!squad || !plans.some(({ plan_id }) => plan_id === squadPlan)) return;
  Object.assign(squad, { primary: ME, subscription: id, status: 1, seats: [], end });
  dispatch("USER_UPDATE", squadUser(squad));
}
export function squadFixture(mode: string | null, messages: Map<string, Message[]>, boosts: GuildBoostMockState): Squad | undefined {
  if (!mode?.startsWith("group-")) return;
  const sent = ["group-sent", "group-race", "group-full", "group-paused", "group-mixed", "group-empty"].includes(mode);
  const id = sf(NOW - 90_000, 32);
  const dm = new Writer(DMS.nova.id, null);
  messages.get(dm.channelId)?.push(dm.say(1, sent ? "me" : "nova", id, { type: 64 }));
  const first = seat(sent ? U.nova : ME, id, mode === "group-accepted" || mode === "group-ending");
  if (mode === "group-removed") first.removed_at = iso(NOW);
  const seats = [first, seat(U.milo, sf(NOW - DAY, 1), true)];
  if (mode === "group-full") for (const user of [U.ada, U.kai, U.lena]) seats.push(seat(user, sf(NOW - DAY, seats.length), true));
  const plan = boosts.subscriptions[0];
  if (sent) {
    plan.items = [{ plan_id: squadPlan, quantity: 1 }];
    if (mode === "group-paused") plan.status = 8;
  } else if (mode === "group-new" || first.accepted_at) boosts.subscriptions.length = 0;
  const monthly = boosts.plans.find((row) => row.id === "511651880837840896");
  if ((sent || mode === "group-new") && monthly) boosts.plans = [...boosts.plans, { ...monthly, id: squadPlan, price: 1999, prices: { "0": { country_prices: { prices: [{ amount: 1999, currency: "usd" }] }, payment_source_prices: {} } } }];
  return { mode, primary: sent ? ME : mode === "group-mismatch" ? U.lena : U.nova, seats, reads: 0,
    subscription: sent ? plan.id : sf(NOW - 2 * DAY, 23), status: mode === "group-ending" ? 3 : plan.status, end: plan.current_period_end };
}

const missing = () => fail(404, 10013, "Unknown invite");
const accepted = () => fail(400, 100125, "Already accepted");
function member(group: Squad) { return group.primary.id === ME.id || !!occupied(group, ME.id)?.accepted_at; }
const respond: Handler = ({ method, params: [subscription, user] }, s) => {
  const group = s.squad;
  if (!group || group.subscription !== subscription) return missing();
  const invite = occupied(group, user);
  const owner = group.primary.id === ME.id;
  if (!invite || (method === "DELETE" ? !owner : owner || user !== ME.id)) return missing();
  if (group.mode === "group-race") invite.accepted_at = iso(NOW);
  if (invite.accepted_at) return accepted();
  if (group.mode === "group-error") return fail(400, 100132, "Cooldown");
  if (owner) invite.removed_at = iso(NOW);
  else {
    invite.accepted_at = iso(NOW);
    s.guildBoosts.subscriptions = s.guildBoosts.subscriptions.filter((s) => s.type !== 1);
    dispatch("USER_UPDATE", squadUser(group));
  }
  return noContent();
};
function candidates(s: MockState, group: Squad) {
  return group.mode === "group-empty" ? [] : Object.values(U).filter((user) => !occupied(group, user.id) &&
    s.relationships.some((r) => r.type === 1 && !r.user_ignored && r.user_id === user.id));
}
const inviteUsers: Handler = ({ params: [subscription], body }, s) => {
  const group = s.squad, ids = body.user_ids;
  if (!group || group.primary.id !== ME.id || subscription !== group.subscription || group.status !== 1 ||
    !Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length || ids.length + group.seats.filter((row) => !row.removed_at).length > 5) {
    return fail(400, 100123, "No available seats");
  }
  const users = candidates(s, group), invited_users: string[] = [], ineligible_users: string[] = [];
  for (const id of ids) {
    const user = users.find((row) => row.id === id);
    if (!user || id === U.otto.id || group.mode === "group-mixed" && id === U.kai.id) { ineligible_users.push(id); continue; }
    const dm = openDM({ body: { recipients: [id] } }, s).body as { id: string };
    const invite = seat(user, sf(Date.now(), group.seats.length));
    group.seats.push(invite);
    const message = new Writer(dm.id, null).system(0, "me", 64, invite.id);
    s.messages.get(dm.id)?.push(message);
    dispatch("MESSAGE_CREATE", message);
    invited_users.push(id);
  }
  return ok({ invited_users, ineligible_users });
};
const target = /^\/users\/@me\/billing\/subscriptions\/(\d+)\/members\/(\d+)\/invite$/;
export const squadRoutes: Route[] = [
  { method: "GET", pattern: /^\/users\/@me\/premium-group\/invites\/(\d+)$/, handler: ({ params: [id] }, { squad }) => {
    const row = squad?.seats.find((seat) => seat.id === id);
    if (!squad || !row || squad.mode === "group-missing") return missing();
    if (squad.mode === "group-stale" && ++squad.reads >= 3) row.removed_at = iso(NOW);
    return ok({ id, primary_user: squad.primary.id, user_id: row.user.id, subscription: squad.subscription,
      accepted_at: row.accepted_at, removed_at: row.removed_at });
  } },
  { method: "GET", pattern: /^\/users\/@me\/premium-group\/membership$/, handler: (_, { squad }) =>
    ok(squad && member(squad) ? { subscription_id: squad.subscription, member_type: squad.primary.id === ME.id ? 1 : 2,
      subscription_status: squad.status, current_period_end: squad.end } : null) },
  { method: "GET", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)\/members$/, handler: ({ params: [subscription] }, { squad }) => {
    if (!squad || !member(squad) || subscription !== squad.subscription) return missing();
    return ok([{ user: squad.primary, member_type: 1 }, ...squad.seats.filter((s) => !s.removed_at).map(({ user, accepted_at }) => ({ user, member_type: 2, accepted_at }))]);
  } },
  { method: "GET", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)\/eligible-users$/, handler: (req, state) => {
    const group = state.squad;
    if (!group || group.primary.id !== ME.id || req.params[0] !== group.subscription) return missing();
    const index = Number(q1(req, "index")), query = (q1(req, "search_query") ?? "").toLowerCase();
    const list = candidates(state, group).filter((u) => `${u.global_name} ${u.username}`.toLowerCase().includes(query));
    const page = list.slice(index, index + 3);
    return ok({ users: page.filter((u) => u.id !== U.otto.id), ineligible_users: page.filter((u) => u.id === U.otto.id),
      next_index: index + 3 < list.length ? index + 3 : null });
  } },
  { method: "POST", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)\/invites$/, handler: inviteUsers },
  { method: "DELETE", pattern: /^\/users\/@me\/billing\/subscriptions\/(\d+)\/members\/(\d+)$/, handler: ({ params: [subscription, id] }, { squad }) => {
    if (!squad || squad.subscription !== subscription || (squad.primary.id !== ME.id && id !== ME.id)) return missing();
    const row = occupied(squad, id);
    if (!row?.accepted_at) return missing();
    row.removed_at = iso(NOW);
    if (id === ME.id) dispatch("USER_UPDATE", squadUser(squad));
    return noContent();
  } },
  { method: "PATCH", pattern: target, handler: respond },
  { method: "DELETE", pattern: target, handler: respond },
];
