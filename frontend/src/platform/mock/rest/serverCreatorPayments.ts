import type { CreatorApplication } from "@/stores/actions/serverCreator";
import { eligiblePaymentTeams, type PaymentGroup } from "@/stores/actions/serverCreatorPayments";
import { dispatch } from "../emitter";
import { G } from "../fixtures/guilds";
import { DAYLIGHT_PRODUCT, ROLE_SUBSCRIPTION_FIXTURE } from "../fixtures/roleSubscriptions";
import { ME } from "../fixtures/users";
import { fail, ok, q1, type Route } from "./core";
import { managedGuild } from "./serverAccess";
import { initialTeamId, mockCreatorApplication, mockPaymentTeams, setMockCreatorApplication } from "./serverCreator";
import { mockCreatorProducts } from "./serverProducts";

const params = new URLSearchParams(globalThis.location?.search);
const mode = params.get("sellerPayments");
const applicationId = "1400000000000000072";

function owner(id: string) {
  const guild = managedGuild(id);
  return guild === G.lounge && guild.properties.owner_id === ME.id ? guild : undefined;
}

function writable(id: string) {
  const guild = owner(id);
  if (!guild || guild.properties.features.some((feature) => feature === "CREATOR_MONETIZABLE_RESTRICTED" ||
    feature === "CREATOR_MONETIZABLE_PENDING_NEW_OWNER_ONBOARDING")) return;
  return guild;
}

function paymentGroups(products: boolean): PaymentGroup[] {
  if (mode === "empty" || params.get("seller") === "setup") return [];
  const now = new Date();
  const date = (offset: number) => Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1);
  const listing = products ? DAYLIGHT_PRODUCT.id : ROLE_SUBSCRIPTION_FIXTURE.supporter;
  const result: PaymentGroup[] = [];
  function add(offset: number, grouping_id: string, payments_count: number, amount: number) {
    result.push({ grouping_id, user_id: initialTeamId, period_starting_at: new Date(date(offset)).toISOString(),
      period_ending_at: new Date(date(offset - 1) - 1).toISOString(), status: offset === 0 ? 1 : 2,
      payout: offset === 0 ? null : { status: 2 }, amount, payments_count, purchase_count: payments_count });
  }
  add(0, listing, 6, products ? 1480 : 4900);
  if (!products) add(0, ROLE_SUBSCRIPTION_FIXTURE.contributor, 2, 4100);
  add(1, listing, 5, products ? 1230 : 4000);
  add(2, listing, 3, products ? 740 : 2400);
  return result;
}

const denied = () => fail(403, 50013, "Missing permissions");
const invalid = () => fail(400, 50035, "Invalid payment settings");

export const serverCreatorPaymentsRoutes: Route[] = [
  { method: "GET", pattern: /^\/teams$/, handler(req) {
    if (!owner(G.lounge.id)) return denied();
    if (q1(req, "include_payout_account_status") !== "true") return invalid();
    if (mode === "teamError") return fail(503, 0, "Teams unavailable");
    return ok(mockPaymentTeams());
  } },
  { method: "GET", pattern: /^\/applications\/(\d+)\/payment-payout-groups$/, handler(req, state) {
    const guild = owner(G.lounge.id);
    if (!guild || mockCreatorApplication(state, guild.id)?.id !== req.params[0]) return denied();
    const type = q1(req, "grouping_type");
    if (type !== "guild_product" && type !== "server_role_subscription") return invalid();
    if (mode === "error") return fail(503, 0, "Payment history unavailable");
    return ok(paymentGroups(type === "guild_product"));
  } },
  { method: "POST", pattern: /^\/applications$/, handler({ body }, state) {
    const guild = typeof body.guild_id === "string" && writable(body.guild_id);
    if (!guild || mockCreatorApplication(state, guild.id)) return denied();
    const team = eligiblePaymentTeams(mockPaymentTeams(), ME.id).find((entry) => entry.id === body.team_id);
    if (!team || body.type !== 4 || body.name !== `guildcr${guild.id}` || Object.keys(body).length !== 4 || mode === "writeError") return invalid();
    const app: CreatorApplication = { id: applicationId, type: 4, guild_id: guild.id, team };
    setMockCreatorApplication(state, guild.id, app);
    if (!guild.properties.features.includes("ROLE_SUBSCRIPTIONS_ENABLED")) {
      guild.properties.features = [...guild.properties.features, "ROLE_SUBSCRIPTIONS_ENABLED"];
      dispatch("GUILD_UPDATE", { id: guild.id, features: guild.properties.features });
    }
    return ok(app);
  } },
  { method: "POST", pattern: /^\/applications\/(\d+)\/transfer$/, handler({ params: [id], body }, state) {
    const guild = writable(G.lounge.id);
    if (!guild) return denied();
    const app = mockCreatorApplication(state, guild.id);
    if (!app || app.id !== id) return denied();
    const team = mockPaymentTeams().find((entry) => entry.id === body.team_id && entry.payout_account_status === 4);
    if (!team || team.id === app.team?.id || Object.keys(body).length !== 1 || mode === "writeError") return invalid();
    const updated = { ...app, team };
    setMockCreatorApplication(state, guild.id, updated);
    return ok(updated);
  } },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/creator-monetization\/remove-monetization$/, handler({ params: [id], body }, state) {
    const guild = writable(id);
    if (!guild) return denied();
    const app = mockCreatorApplication(state, id);
    const tiers = state.roleSubscriptions.catalogs.get(id)?.groups.some((group) => group.subscription_listings.length);
    if (Object.keys(body).length || mode === "writeError" || tiers || mockCreatorProducts(state).length ||
        app && paymentGroups(false).some((row) => (!app.team || row.user_id === app.team.id) && (row.status === 1 || row.status === 4))) return invalid();
    setMockCreatorApplication(state, id, null);
    guild.properties.features = guild.properties.features.filter((feature) => !["ROLE_SUBSCRIPTIONS_ENABLED", "ROLE_SUBSCRIPTIONS_AVAILABLE_FOR_PURCHASE",
      "PRODUCTS_AVAILABLE_FOR_PURCHASE", "CREATOR_MONETIZABLE", "CREATOR_MONETIZABLE_PROVISIONAL"].includes(feature));
    dispatch("GUILD_UPDATE", { id, features: guild.properties.features });
    return ok();
  } },
];
