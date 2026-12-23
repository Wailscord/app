import { isProviderIdentityRequest, type ConnectionData } from "@/discord/connections";
import { beginProviderIdentityConsent } from "@/stores/actions/appInstall";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { snowflake } from "@/utils/snowflake";
import { isAccountText } from "../../utils/isAccountText";
import { assertRoleAccess, checkEligibility, type Eligibility, type RoleSession } from "./linkedRoleRequirements";

export const officialApplications = new Set(["426537812993638400", "1042836142560645130", "296023718839451649", "979802510766268446", "1031611223235637258", "512333785338216465"]);

export function roleIdentity(rule: Eligibility[number][number]) {
  const { application_id: id, identity_connected_account_type: provider, identity_auth_required_scopes: scopes } = rule;
  if (rule.connection_type !== "application_identity" || !snowflake(id) || officialApplications.has(id)) return;
  const account = provider && scopes && isProviderIdentityRequest(provider, scopes) ? { provider, scopes } : undefined;
  return { id, account };
}

export type RoleIdentity = NonNullable<ReturnType<typeof roleIdentity>>;

export async function reviewRoleIdentity(session: RoleSession, guildId: string, roleId: string, identity: RoleIdentity, mounted: () => boolean) {
  if (!identity.account) throw new Error("This game requires in-game linking.");
  const { id, account: { provider, scopes } } = identity;
  const panel = privatePanelSession(() => mounted() && !!assertRoleAccess(session, guildId, roleId, false));
  async function connected() {
    const accounts = await panel.request<ConnectionData[]>("GET", "/users/@me/connections");
    const matches = accounts.filter((entry) => entry.type === provider);
    if (matches.length > 1) throw new Error("Ambiguous connected account.");
    const entry = matches[0];
    if (!entry || entry.revoked || entry.verified !== true) return;
    if (!isAccountText(entry.id) || !isAccountText(entry.name)) throw new Error("Missing connected account.");
    return { id: entry.id, name: entry.name };
  }
  const account = await connected();
  if (!account) return;
  const consent = await beginProviderIdentityConsent(panel, id, provider, scopes);
  const authorize = async () => {
    panel.assertCurrent();
    const [current, groups] = await Promise.all([connected(), checkEligibility(guildId, roleId)]);
    panel.assertCurrent();
    if (!current || current.id !== account.id || current.name !== account.name || !groups.some((group) => group.some((rule) => {
      const target = roleIdentity(rule);
      return !rule.result && target?.id === id && target.account?.provider === provider && target.account.scopes.join(" ") === scopes.join(" ");
    }))) throw new Error("The required identity changed.");
    return consent.authorize();
  };
  return { account, application: consent.application, disclosures: consent.disclosures, scopes: consent.scopes, authorize };
}
