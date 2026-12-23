import type { BillingAddress, StripePaymentMethodOptions } from "@/views/billing/provider";
import type { InvoicePreview } from "@/views/billing/data";
import type { Entitlement } from "@/views/gameProfile/commerce/data";
import type { RoleCatalog, RoleListing, RoleSubscription } from "@/views/roleSubscriptions/data";
import type { CreatorSettings } from "@/stores/actions/serverCreator";
import { DAY, iso, NOW, sf } from "../util";
import { G, seller } from "./guilds";

export const ROLE_SUBSCRIPTION_FIXTURE = { group: "1400000000000000070", supporter: "1400000000000000077", contributor: "1400000000000000087", supporterPlan: "1400000000000000078", contributorPlan: "1400000000000000088", paymentSource: "1400000000000000080" };
export const DAYLIGHT_PRODUCT = { id: "1400000000000007011", name: "Daylight Wallpapers" };
interface PendingRolePayment { subscription: RoleSubscription; guildId: string; listingId: string; sourceId: string }
export interface RoleSubscriptionMockState {
  catalogs: Map<string, RoleCatalog>; subscriptions: RoleSubscription[];
  productGrants: Entitlement[];
  invoices: Map<string, InvoicePreview>; addresses: Map<string, BillingAddress>; setupIntents: Map<string, string | null>;
  pendingPayments: Map<string, PendingRolePayment>; sequence: number;
  paymentMethods: Map<string, StripePaymentMethodOptions>; popupBridges: Map<string, number>;
}

function membership(): RoleSubscription[] {
  const state = new URLSearchParams(globalThis.location?.search).get("roleMembership");
  if (!state) return [];
  const end = iso(NOW + 12 * DAY);
  return [{ id: sf(NOW - 90 * DAY, 71), type: 2, status: state === "canceled" ? 3 : state === "pastdue" ? 2 : 1, currency: "usd", payment_source_id: ROLE_SUBSCRIPTION_FIXTURE.paymentSource, payment_gateway: 1,
    current_period_start: iso(NOW - 18 * DAY), current_period_end: end, trial_ends_at: state === "trial" ? end : null,
    items: [{ id: sf(NOW - 90 * DAY, 72), plan_id: ROLE_SUBSCRIPTION_FIXTURE.supporterPlan, quantity: 1 }] }];
}

export function roleSubscriptionMockState(): RoleSubscriptionMockState {
  const listings: RoleListing[] = [
    { id: ROLE_SUBSCRIPTION_FIXTURE.supporter, name: "Supporter", description: "Support Wailscord Lounge and get a member badge.", application_id: "1400000000000000072", role_id: G.lounge.role.Supporter, published: true,
      subscription_plans: [{ id: ROLE_SUBSCRIPTION_FIXTURE.supporterPlan, sku_id: "1400000000000000079", price: 1000, currency: "usd", interval: 1, interval_count: 1 }],
      role_benefits: { benefits: [{ ref_type: 1, ref_id: G.lounge.ch.general, name: "general", description: "Meet the community." }, { ref_type: 2, name: "Member badge", description: "Show your support in the server." }] } },
    { id: ROLE_SUBSCRIPTION_FIXTURE.contributor, name: "Contributor", description: "Support development and join the contributors.", application_id: "1400000000000000072", role_id: G.lounge.role.Contributors, published: true,
      subscription_plans: [{ id: ROLE_SUBSCRIPTION_FIXTURE.contributorPlan, sku_id: "1400000000000000089", price: 2500, currency: "usd", interval: 1, interval_count: 1 }],
      role_benefits: { benefits: [{ ref_type: 2, name: "Contributor badge", description: "A special role for contributors." }] } },
  ];
  const settings: CreatorSettings = { description: "Support Wailscord Lounge and unlock member benefits." };
  if (seller) {
    settings.guild_id = G.lounge.id;
    settings.store_page_slug = "wailscord-lounge";
    settings.cover_image_asset = { id: "1400000000000000090", application_id: listings[0].application_id };
    for (const listing of listings) listing.image_asset = { id: listing.id, application_id: listing.application_id };
  }
  const groups = seller && !G.lounge.properties.features.includes("ROLE_SUBSCRIPTIONS_ENABLED") ? [] :
    [{ id: ROLE_SUBSCRIPTION_FIXTURE.group, subscription_listings: listings }];
  const restrictions = seller === "readonly" || seller === "locked" ? ["SETTINGS_READ_ONLY"] : [];
  return { catalogs: new Map([[G.lounge.id, { groups, settings, trials: [], subscriptions: [], restrictions }]]),
    subscriptions: membership(), productGrants: [], invoices: new Map(), addresses: new Map(), setupIntents: new Map(), pendingPayments: new Map(), sequence: 1000,
    paymentMethods: new Map(), popupBridges: new Map() };
}
