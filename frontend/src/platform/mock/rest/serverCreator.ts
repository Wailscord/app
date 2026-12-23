import type { CreatorApplication } from "@/stores/actions/serverCreator";
import { hasPermission, Permissions } from "@/utils/permissions";
import { dispatch } from "../emitter";
import { G, seller } from "../fixtures/guilds";
import { ME } from "../fixtures/users";
import { guildPermissions } from "../permissions";
import type { MockState } from "../state";
import { fail, noContent, ok, q1, type Route } from "./core";
import { managedGuild } from "./serverAccess";
import type { PaymentTeam } from "@/stores/actions/serverCreatorPayments";

export const initialTeamId = "1400000000000000073";
export function mockPaymentTeams(): PaymentTeam[] {
  if (new URLSearchParams(globalThis.location?.search).get("sellerPayments") === "noTeams") return [];
  const owner = { owner_user_id: ME.id, members: [{ user: { id: ME.id }, role: "admin" }] };
  return [
    { ...owner, id: initialTeamId, name: "Wailscord Lounge", payout_account_status: 4 },
    { ...owner, id: "1400000000000000074", name: "Lounge Studio", payout_account_status: 4 },
    { ...owner, id: "1400000000000000075", name: "Archived Team", payout_account_status: 5 },
  ];
}

const applications = new WeakMap<MockState, CreatorApplication | null>();
const applicationsInReview = new WeakSet<MockState>();
const pending = "CREATOR_MONETIZABLE_PENDING_NEW_OWNER_ONBOARDING";

export function mockCreatorApplication(state: MockState, id: string): CreatorApplication | null {
  if (id !== G.lounge.id) return null;
  if (!applications.has(state)) {
    const team = mockPaymentTeams().find((item) => item.id === initialTeamId);
    const enabled = !seller || G.lounge.properties.features.includes("ROLE_SUBSCRIPTIONS_ENABLED");
    applications.set(state, enabled ? { id: "1400000000000000072", type: 4, guild_id: id, team } : null);
  }
  return applications.get(state) ?? null;
}

export function setMockCreatorApplication(state: MockState, id: string, app: CreatorApplication | null) {
  if (id === G.lounge.id) applications.set(state, app);
}

function admin(id: string) {
  const guild = managedGuild(id);
  return guild && hasPermission(guildPermissions(guild), Permissions.ADMINISTRATOR) &&
    !guild.properties.features.includes("CREATOR_MONETIZABLE_DISABLED") ? guild : undefined;
}

export function canEditCreator(state: MockState, id: string) {
  const guild = admin(id);
  return !!guild && guild.properties.features.some((f) => f === "CREATOR_MONETIZABLE" || f === "CREATOR_MONETIZABLE_PROVISIONAL") &&
    !guild.properties.features.includes(pending) && !state.roleSubscriptions.catalogs.get(id)?.restrictions.includes("SETTINGS_READ_ONLY");
}

function requirements(state: MockState) {
  const rejected = seller === "denied";
  const review = seller === "review" || applicationsInReview.has(state);
  return { sufficient: seller !== "requirements", size: true, mfa: seller !== "requirements", age: true, owner_age: true,
    safe_environment: true, engagement_healthy: true, retention_healthy: true, nsfw_properties: {},
    can_apply: !rejected && !review && seller !== "requirements", minimum_age_in_days: 28, minimum_owner_age_in_years: 18, minimum_size: 100,
    latest_request: review ? { state: "OPEN" } : rejected ? { state: "REJECTED" } : seller === "terms" ? { state: "ACTION_REQUIRED" } : null,
    rejection: rejected ? { can_reapply_at: new Date(Date.now() + 7 * 86400000).toISOString() } : undefined };
}

const denied = () => fail(403, 50013, "Missing Permissions");
export const serverCreatorRoutes: Route[] = [
  { method: "GET", pattern: /^\/guilds\/(\d+)\/applications$/, matches: (req) => q1(req, "type") === "4" && q1(req, "include_team") === "true",
    handler: ({ params: [id] }, state) => {
      if (!admin(id)) return denied();
      const app = mockCreatorApplication(state, id);
      return ok(app ? [app] : []);
    } },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/creator-monetization\/(requirements|marketing\/onboarding)$/, handler: ({ params: [id, kind] }, state) => {
    if (admin(id)?.properties.owner_id !== ME.id) return denied();
    return ok(kind === "requirements" ? requirements(state) : { sections: [{ type: "HOW_IT_WORKS" }, { type: "BENEFITS" }] });
  } },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/creator-monetization\/(accept-terms|accept-new-terms|enable-requests|ownership-transfer\/onboarding)$/, handler: ({ params: [id, kind], body }, state) => {
    const guild = admin(id);
    if (!guild || guild.properties.owner_id !== ME.id) return denied();
    const { features } = guild.properties;
    if (kind === "ownership-transfer/onboarding") {
      const team = mockPaymentTeams().find((row) => row.id === body.team_id && row.payout_account_status === 4);
      if (!features.includes(pending) || !team && (body.team_id != null || features.includes("ROLE_SUBSCRIPTIONS_ENABLED"))) return denied();
      const app = mockCreatorApplication(state, id);
      if (app && team) setMockCreatorApplication(state, id, { ...app, team });
      guild.properties.features = features.filter((f) => f !== pending);
    } else {
      if (features.includes("CREATOR_MONETIZABLE") || (kind === "accept-new-terms" ? seller !== "terms" : !requirements(state).can_apply || seller === "terms")) return denied();
      if (kind === "enable-requests") { applicationsInReview.add(state); return noContent(); }
      guild.properties.features = [...features, "CREATOR_MONETIZABLE"];
    }
    dispatch("GUILD_UPDATE", { id, features: guild.properties.features });
    return noContent();
  } },
];
