import type { Character, JoinResult, OrganizationInvite } from "@/stores/actions/organizationInvites";
import { GAME_COMMERCE_FIXTURE } from "../fixtures/gameCommerce";
import { G } from "../fixtures/guilds";
import { organizationInviteMode } from "../fixtures/linkDemos";
import { ME, U } from "../fixtures/users";
import { fail, notFound, ok, type Route } from "./core";

const ADDED = 1, WAITING = 4;
const farGuild = { id: "716803198156899999", name: "Northern Lights HQ", icon: null, approximate_member_count: 412, approximate_presence_count: 97 };
const base: Omit<OrganizationInvite, "code"> = {
  inviter_id: U.nova.id, accepted: false, guild: farGuild,
  application: { id: GAME_COMMERCE_FIXTURE.applicationId, name: "Moonvale" },
  game_organization: {
    game_organization_id: "northern-lights", application_id: GAME_COMMERCE_FIXTURE.applicationId, name: "Northern Lights", member_count: 21, max_members: 50,
    description: "Evening raids on Tuesdays and Fridays. New players are welcome, we share gear and help with the first dungeons.", guild_id: farGuild.id,
  },
  application_config: { display_noun: "CLAN", character_mode: 2 },
};
const member = { ...farGuild, id: G.homelab.id, name: G.homelab.properties.name };
const invites = new Map<string, OrganizationInvite>(Object.entries({
  characters: base,
  single: { ...base, application_config: { display_noun: "GUILD", character_mode: 1 }, guild: member } as const,
  full: { ...base, game_organization: { ...base.game_organization, member_count: 50, description: null } },
  mine: { ...base, inviter_id: ME.id },
  accepted: { ...base, accepted: true, guild: member },
}).map(([code, invite]) => [code, { ...invite, code }]));

const characters: Character[] = [
  { id: "c1", name: "Maris Windrider", eligible: true },
  { id: "c2", name: "Old Bramble", eligible: false },
  { id: "c3", name: "Tindra", eligible: true },
];
const results: Record<string, JoinResult> = {
  failed: { game_organization_join_status: 2, game_organization_join_failure_reason: 2 },
  pending: { game_organization_join_status: 1, guild_join_status: WAITING },
};

export const organizationInviteRoutes: Route[] = organizationInviteMode == null ? [] : [
  { method: "GET", pattern: /^\/game-organization-invites\/([\w-]+)$/, handler: ({ params: [code] }) => {
    const invite = invites.get(code);
    return invite ? ok(invite) : notFound("Invite");
  } },
  { method: "GET", pattern: /^\/game-organization-invites\/([\w-]+)\/characters$/, handler: () =>
    organizationInviteMode === "error" ? fail(400, 0, "Unavailable") : ok({ characters: organizationInviteMode === "empty" ? [] : characters }) },
  { method: "POST", pattern: /^\/game-organization-invites\/([\w-]+)\/join$/, handler: ({ params: [code] }) => {
    const invite = invites.get(code);
    if (!invite) return notFound("Invite");
    const result = results[organizationInviteMode ?? ""] ?? { game_organization_join_status: 1, guild_join_status: ADDED };
    if (result.game_organization_join_status === 1) invites.set(code, { ...invite, accepted: true });
    return ok(result);
  } },
];
