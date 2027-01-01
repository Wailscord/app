import type { DirectoryApplication } from "@/discord/appDirectory";
import type { AppIntegration } from "@/stores/actions/guildIntegrations";
import { canEditTarget } from "@/stores/actions/overwritePolicy";
import { ROLE_LIMIT } from "@/stores/actions/rolePolicy";
import { hasPermission, Permissions } from "@/utils/permissions";
import { createNonce } from "@/utils/snowflake";
import { dispatch } from "../emitter";
import { G, type GuildFixture, voiceAppBot } from "../fixtures/guilds";
import { pixelRoleConnection } from "../fixtures/profileApps";
import { projectId } from "../fixtures/linkDemos";
import { ME, projectBots, U } from "../fixtures/users";
import { channelPermissions, guildPermissions, visibleGuild } from "../permissions";
import type { MockState } from "../state";
import { DAY, iso, NOW, sf } from "../util";
import { fail, noContent, notFound, ok, type Route } from "./core";
import { mockCreatorIntegrations } from "./creatorIntegrations";
import { projectRoutes } from "./conjureProjects";
import { removeApplicationWebhooks } from "./guildWebhooks";
import { removeCommandPermissions } from "./integrationCommands";
import { addMockRole, removeMockRole } from "./roles";
import { deleteMockChannel } from "./threads";


const roleLinks = new URLSearchParams(globalThis.location?.search).has("roleLinks");
const sessions = new WeakMap<MockState, Map<string, AppIntegration[]>>();
function apps(state: MockState, guildId: string) {
  let servers = sessions.get(state);
  if (!servers) sessions.set(state, servers = new Map());
  const existing = servers.get(guildId);
  if (existing) return existing;
  const installed: AppIntegration[] = [];
  if (guildId === G.lounge.id || guildId === G.rust.id) installed.push({
    id: sf(NOW - 182 * DAY), type: "discord", user: guildId === G.lounge.id ? U.nova : U.kai, scopes: ["bot", "applications.commands"],
    application: { id: U.pingu.id, name: "Pingu", icon: U.pingu.avatar, bot: U.pingu, description: "Use /ping to check latency or /echo to repeat a message." },
  });
  if (guildId === G.lounge.id && roleLinks) {
    const { application, application_metadata } = pixelRoleConnection(ME.username);
    installed.push({ id: sf(NOW - 90 * DAY, 841), type: "discord", user: U.nova, scopes: ["bot"],
      application: { ...application, description: "Build a tiny world with your friends.", role_connections_verification_url: "https://example.invalid/pixel/verify",
        bot: { ...application.bot, username: application.name, global_name: null, bot: true, discriminator: "0" } },
      role_connections_metadata: Object.values(application_metadata),
    });
  }
  if (guildId === G.lounge.id) for (const [i, bot] of projectBots.entries()) installed.push({
    id: sf(NOW - 12 * DAY, 621 + i), type: "discord", user: U.nova, scopes: ["bot"],
    application: { id: bot.id, name: bot.username, bot },
  });
  servers.set(guildId, installed);
  return installed;
}

export function hasMockApp(state: MockState, guildId: string, applicationId: string) {
  return apps(state, guildId).some((row) => row.application.id === applicationId);
}

function managedGuild(guildId: string) {
  const guild = visibleGuild(guildId);
  return guild && hasPermission(guildPermissions(guild), Permissions.MANAGE_GUILD) ? guild : undefined;
}

const denied = () => fail(403, 50013, "Missing Permissions");

export function installMockApp(state: MockState, guildId: string, app: DirectoryApplication, permissions: unknown) {
  const guild = managedGuild(guildId);
  if (!guild) return denied();
  const params = app.integration_types_config ? app.integration_types_config[0]?.oauth2_install_params : app.install_params;
  if (!params || typeof permissions !== "string" || !/^\d{1,20}$/.test(permissions) ||
      !hasPermission(guildPermissions(guild) & BigInt(params.permissions ?? "0"), BigInt(permissions))) return denied();
  if (!hasMockApp(state, guildId, app.id)) {
    const bot = params.scopes.includes("bot") && app.bot ?
      { id: app.bot.id, username: app.name, global_name: null, bot: true, discriminator: "0", avatar: app.icon ?? null } : null;
    if (bot) {
      if (guild.roles.length >= ROLE_LIMIT) return fail(400, 30005, "Maximum number of roles reached");
      const id = createNonce();
      addMockRole(guild, { id, name: app.name, tags: { bot_id: bot.id }, managed: true, position: 1,
        permissions, mentionable: false, color: 0, hoist: false });
      const member = { user: bot, user_id: bot.id, joined_at: iso(Date.now()), roles: [id] };
      guild.members.push(member);
      guild.memberCount++;
      dispatch("GUILD_MEMBER_ADD", { ...member, guild_id: guildId });
      state.refreshMemberLists.get(guildId)?.();
    }
    const row: AppIntegration = { id: createNonce(), type: "discord", user: ME, scopes: params.scopes,
      application: { id: app.id, name: app.name, icon: app.icon, description: app.description, bot } };
    apps(state, guildId).push(row);
    dispatch("INTEGRATION_CREATE", { ...row, guild_id: guildId });
  }
  return ok({ location: "https://discord.com/oauth2/authorized" });
}

function removeBots(guild: GuildFixture, ids: string[]) {
  const actor = guild.members.find((member) => member.user_id === ME.id);
  const roles = new Map(guild.roles.map((role) => [role.id, role]));
  for (const id of ids) {
    const member = guild.members.find((m) => m.user_id === id);
    if (!canEditTarget(guild.properties, roles, ME.id, actor, { type: 1, id }, member)) return false;
  }
  for (const id of ids) {
    guild.members.splice(guild.members.findIndex((member) => member.user_id === id), 1);
    guild.memberCount--;
    dispatch("GUILD_MEMBER_REMOVE", { guild_id: guild.id, user: { id } });
    const role = guild.roles.find((row) => row.managed && row.tags?.bot_id === id);
    if (role) removeMockRole(guild, role);
  }
  return true;
}

function removeIntegration(state: MockState, guild: GuildFixture, row: AppIntegration) {
  const rows = apps(state, guild.id);
  rows.splice(rows.indexOf(row), 1);
  removeApplicationWebhooks(state, guild.id, row.application.id);
  removeCommandPermissions(state, guild.id, row.application.id);
  dispatch("INTEGRATION_DELETE", { guild_id: guild.id, id: row.id, application_id: row.application.id });
}

export function forgetProjectBot(state: MockState, guild: GuildFixture, id: string) {
  if (!projectBots.some((bot) => bot.id === id)) return;
  const row = apps(state, guild.id).find((row) => row.application.bot?.id === id);
  if (row) removeIntegration(state, guild, row);
}

export const guildIntegrationRoutes: Route[] = [
  { method: "GET", pattern: /^\/conjure\/projects$/, matches: r => r.query.supported_surfaces?.[0] === "3" && r.query.installed?.[0] === "true",
    handler: (_, state) => ok(voiceAppBot && visibleGuild(G.lounge.id) && hasMockApp(state, G.lounge.id, voiceAppBot.id) ? [{
      id: projectId, guild_id: G.lounge.id, application_id: voiceAppBot.id, owner_user_id: U.nova.id, install_scope: "guild", supported_surfaces: [1, 2, 3],
    }] : []) },
  { method: "GET", pattern: /^\/applications\/(\d+)\/widget-configs$/, matches: r => r.params[0] === voiceAppBot?.id,
    handler: ({ params: [id] }) => ok([{ application_id: id, status: "published", surfaces: {
      widget_top: { layout: "widget_top_contained", components: { title: { fields: {
        text: { value_type: "custom_string", presentation_type: "text", value: "Shared sketchbook" },
      } } } },
      widget_bottom: { layout: "widget_bottom_stats", components: {} },
      add_widget_preview: { layout: "add_widget_preview_contained", components: {} },
    } }]) },
  ...projectRoutes,
  { method: "GET", pattern: /^\/conjure\/users\/@me\/projects$/, handler: () => ok([]) },
  { method: "GET", pattern: /^\/conjure\/projects$/, handler: ({ query }, state) => {
    const guildId = query.guild_id?.[0];
    if (guildId !== G.lounge.id || !visibleGuild(guildId)) return denied();
    if (!voiceAppBot || !hasMockApp(state, guildId, voiceAppBot.id)) return ok([]);
    return ok([{ id: projectId, name: voiceAppBot.username, owner_user_id: U.nova.id, guild_id: guildId, install_scope: "guild",
      flags: 1, has_full_access: true, application_id: voiceAppBot.id, preview_application_id: projectBots[1].id }]);
  } },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/integrations$/, handler: ({ params: [guildId] }, state) => {
    if (!managedGuild(guildId)) return denied();
    return ok([...apps(state, guildId), ...mockCreatorIntegrations(state, guildId)]);
  } },
  { method: "POST", pattern: /^\/conjure\/projects\/(\d+)\/unpublish$/, handler: ({ params: [id], body }, state) => {
    const guild = managedGuild(G.lounge.id);
    if (!guild || body.guild_id !== guild.id || id !== projectId || !projectBots.length) return denied();
    if (typeof body.also_remove_preview_bot !== "boolean" || (body.delete_channels != null && typeof body.delete_channels !== "boolean")) return denied();
    const [main, preview] = projectBots;
    if (!hasMockApp(state, guild.id, main.id)) return notFound("Application");
    const targets = body.also_remove_preview_bot && hasMockApp(state, guild.id, preview.id) ? [main.id, preview.id] : [main.id];
    const perms = channelPermissions(state);
    if (!removeBots(guild, targets)) return denied();
    for (const bot of targets) forgetProjectBot(state, guild, bot);
    state.refreshMemberLists.get(guild.id)?.();
    if (body.delete_channels !== false) for (const channel of guild.channels) {
      if (channel.type === 21 && channel.application_id === main.id && hasPermission(perms(channel), Permissions.MANAGE_CHANNELS)) deleteMockChannel(state, channel);
    }
    return noContent();
  } },
  { method: "DELETE", pattern: /^\/guilds\/(\d+)\/integrations\/(\d+)$/, handler: ({ params: [guildId, id] }, state) => {
    const guild = managedGuild(guildId);
    if (!guild) return denied();
    const rows = apps(state, guildId);
    const index = rows.findIndex((row) => row.id === id);
    if (index === -1) return notFound("Integration");
    const bot = rows[index].application.bot;
    if (bot && (bot.id === projectBots[0]?.id || !removeBots(guild, [bot.id]))) return denied();
    removeIntegration(state, guild, rows[index]);
    if (bot) state.refreshMemberLists.get(guild.id)?.();
    return noContent();
  } },
  { method: "DELETE", pattern: /^\/channels\/(\d+)\/linked-lobby$/, handler: ({ params: [id] }, state) => {
    const channel = state.channels.get(id);
    if (!channel?.linked_lobby) return notFound("Channel Link");
    const mask = Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES | Permissions.MANAGE_CHANNELS;
    if (!hasPermission(channelPermissions(state)(channel), mask)) return fail(403, 50013, "Missing Permissions");
    channel.linked_lobby = null;
    dispatch("CHANNEL_UPDATE", channel);
    return noContent();
  } },
];
