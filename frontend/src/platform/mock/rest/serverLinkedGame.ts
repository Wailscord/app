import { gameLobby, organizationKey, organizationRole, sameOrganization } from "@/stores/actions/serverLinkedGamePolicy";
import { hasPermission, Permissions } from "@/utils/permissions";
import { dispatch } from "../emitter";
import { G } from "../fixtures/guilds";
import { linkedGameDemo, linkedGameScenarios } from "../fixtures/serverLinkedGame";
import { ME } from "../fixtures/users";
import { guildPermissions } from "../permissions";
import { fail, noContent, notFound, ok, type Route } from "./core";
import { managedGuild } from "./serverAccess";

const application = { id: linkedGameDemo.application_id, name: "Starbound Trails (offline demo)" };

function linkedScenario(id: string) {
  const guild = managedGuild(id);
  if (guild !== G.homelab || !hasPermission(guildPermissions(guild), Permissions.ADMINISTRATOR) ||
    !sameOrganization(linkedGameDemo, organizationKey(guild.properties.linked_game_organization))) return;
  return linkedGameScenarios.get(guild);
}

export const serverLinkedGameRoutes: Route[] = [
  { method: "GET", pattern: /^\/applications\/public$/,
    matches: ({ query }) => query.application_ids?.length === 1 && query.application_ids[0] === application.id && !!linkedScenario(G.homelab.id),
    handler: () => ok([application]) },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/game-organizations$/, handler: ({ params: [id] }) => {
    const scenario = linkedScenario(id);
    if (!scenario || scenario === "missing") return notFound("Game Organization");
    return ok({
      game_organization: { ...linkedGameDemo, guild_id: id, name: "Northern Lights", member_count: 21, max_members: 50 },
      application, application_config: { display_noun: "CLAN", character_mode: 1 },
    });
  } },
  { method: "DELETE", pattern: /^\/game-organizations\/([^/]+)$/, handler: ({ params: [id], query }) => {
    const guild = G.homelab;
    const scenario = linkedScenario(guild.id);
    if (!scenario || scenario === "missing" || id !== linkedGameDemo.game_organization_id ||
      query.application_id?.length !== 1 || query.application_id[0] !== application.id) return notFound("Game Organization");
    const member = guild.members.find((row) => row.user_id === ME.id);
    if (guild.properties.owner_id !== ME.id && !guild.roles.some((role) => member?.roles.includes(role.id) &&
      organizationRole(role, linkedGameDemo) && role.tags?.game_organization_can_link === null)) return fail(403, 50013, "Missing Permissions");
    if (scenario === "error") return fail(500, 0, "Could not unlink game organization");
    guild.properties.linked_game_organization = null;
    dispatch("GUILD_UPDATE", { id: guild.id, linked_game_organization: null });
    for (const role of guild.roles) {
      if (!organizationRole(role, linkedGameDemo)) continue;
      role.managed = false;
      delete role.tags;
      dispatch("GUILD_ROLE_UPDATE", { guild_id: guild.id, role });
    }
    for (const channel of guild.channels) {
      if (!sameOrganization(linkedGameDemo, organizationKey(gameLobby(channel)))) continue;
      channel.linked_lobby = null;
      dispatch("CHANNEL_UPDATE", channel);
    }
    return noContent();
  } },
];
