import type { CurrentUser, Message, User } from "@/discord/types";
import { dispatch } from "../emitter";
import { DMS } from "../fixtures/dms";
import { BOOST_FIXTURE, type GuildBoostMockState } from "../fixtures/guildBoosts";
import { Writer } from "../fixtures/kit";
import { ME, U } from "../fixtures/users";
import type { MockState } from "../state";
import { DAY, NOW, iso, sf } from "../util";
import { fail, notFound, ok, type Handler, type Route } from "./core";
import { openDM } from "./people";

const trial = { id: "1073698058383917056", sku_id: BOOST_FIXTURE.nitroSKU, interval: 3, interval_count: 14 } as const;
function makeOffer(sender: User, recipient: User, id: string) {
  return { id, user_id: recipient.id, referrer_id: sender.id, trial_id: trial.id, subscription_trial: trial,
    expires_at: iso(Date.now() + 10 * DAY), redeemed_at: null as string | null };
}
export function referralFixture(mode: string | null, messages: Map<string, Message[]>, boosts: GuildBoostMockState) {
  if (!mode?.startsWith("trial-")) return;
  const start = ["trial-start", "trial-discount", "trial-orbs", "trial-spend", "trial-claimed", "trial-discounted"].includes(mode);
  const sent = start || ["trial-sent", "trial-mixed", "trial-remind", "trial-empty", "trial-delivered"].includes(mode);
  const id = sf(NOW - 90_000, 41);
  const offer = makeOffer(sent ? ME : U.nova, sent ? U.nova : ME, id);
  const statuses = new Map<string, number>();
  if (sent && !start && mode !== "trial-empty") statuses.set(U.nova.id, mode === "trial-delivered" ? 1 : 2);
  if (mode === "trial-remind") { statuses.set(U.kai.id, 1); statuses.set(U.lena.id, 2); }
  if (mode === "trial-orbs" || mode === "trial-discount") statuses.set(U.nova.id, 4);
  if (mode === "trial-spend" || mode === "trial-claimed") {
    statuses.set(U.nova.id, mode === "trial-spend" ? 4 : 1);
    statuses.set(U.kai.id, 3);
    statuses.set(U.lena.id, 1);
  }
  if (mode === "trial-expired") offer.expires_at = iso(Date.now() - DAY);
  if (mode === "trial-mismatch") offer.user_id = U.lena.id;
  if (mode === "trial-redeemed" || mode === "trial-delivered") offer.redeemed_at = iso(NOW);
  if (mode === "trial-redeemed") Object.assign(boosts.subscriptions[0], { trial_id: trial.id, trial_ends_at: iso(Date.now() + 12 * DAY) });
  const user: CurrentUser = { ...ME, verified: mode !== "trial-unverified" };
  if (sent || mode === "trial-redeemed") user.premium_state = { premium_subscription_type: 4 };
  if (mode === "trial-discounted") Object.assign(boosts.subscriptions[0], { metadata: { active_discount_expires_at: iso(Date.now() + DAY) } });
  if (!sent && mode !== "trial-redeemed" && mode !== "trial-subscriber") {
    user.premium = false; user.premium_type = 0;
    boosts.subscriptions.length = 0;
    boosts.slots.length = 0;
  }
  if (!start) {
    const dm = new Writer(DMS.nova.id, null);
    messages.get(dm.channelId)?.push(dm.say(1, sent ? "me" : "nova", offer.id, { type: 35 }));
  }
  return { mode, user, sent, statuses, offers: new Map<string, typeof offer>(start ? [] : [[offer.id, offer]]) };
}
function candidates(s: MockState) {
  const state = s.referrals;
  if (!state?.sent || state.mode === "trial-empty" || state.statuses.size >= 3) return [];
  return Object.values(U).filter((user) => !user.bot && !state.statuses.has(user.id) &&
    s.relationships.some((r) => r.type === 1 && !r.user_ignored && r.user_id === user.id));
}
const share: Handler = ({ params: [id] }, s) => {
  const state = s.referrals;
  const user = Object.values(U).find((row) => row.id === id);
  if (!state?.sent || !user || state.mode === "trial-mixed" && id === U.kai.id ||
    !candidates(s).includes(user) && state.statuses.get(id) !== 2) return fail(400, 50035, "Ineligible recipient");
  const dm = openDM({ body: { recipients: [id] } }, s).body as { id: string };
  const offer = makeOffer(ME, user, sf(Date.now(), state.offers.size));
  state.statuses.set(id, 2);
  state.offers.set(offer.id, offer);
  const message = new Writer(dm.id, null).system(0, "me", 35, offer.id);
  s.messages.get(dm.id)?.push(message);
  dispatch("MESSAGE_CREATE", message);
  return ok(offer);
};
export function redeemMockReferral(s: MockState, id: string) {
  const state = s.referrals, offer = state?.offers.get(id);
  if (!state || !offer) return;
  offer.redeemed_at = iso(Date.now());
  state.user = { ...state.user, premium: true, premium_type: 2 };
  dispatch("BILLING_REFERRAL_TRIAL_OFFER_UPDATE", { user_trial_offer_id: id, recipient_id: ME.id });
}
export const referralRoutes: Route[] = [
  { method: "GET", pattern: /^\/referrals\/(\d+)$/, handler: ({ params: [id] }, s) => {
    const offer = s.referrals?.offers.get(id);
    return offer && s.referrals?.mode !== "trial-unknown" ? ok(offer) : notFound("offer");
  } },
  { method: "GET", pattern: /^\/users\/@me\/referrals\/eligibility$/, handler: (_, s) => {
    const state = s.referrals;
    return state?.sent ? ok({ referrals_remaining: 3 - state.statuses.size, sent_user_ids: [...state.statuses.keys()],
      recipient_status: Object.fromEntries(state.statuses), has_eligible_friends: state.mode !== "trial-empty" }) : notFound("eligibility");
  } },
  { method: "POST", pattern: /^\/users\/@me\/referrals\/eligible-users$/, handler: ({ body }, s) => {
    const ids = body.user_ids, query = String(body.search_query ?? "").toLowerCase();
    const users = candidates(s).filter((row) => Array.isArray(ids) ? ids.includes(row.id) :
      `${row.username} ${row.global_name ?? ""}`.toLowerCase().includes(query));
    const start = Number(body.index), end = start + Math.min(Number(body.limit ?? 10), 3);
    return ok({ users: users.slice(start, end), next_index: end < users.length ? end : null });
  } },
  { method: "POST", pattern: /^\/users\/@me\/referrals\/(\d+)$/, handler: share },
];
