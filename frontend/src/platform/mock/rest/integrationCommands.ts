import { ChannelType } from "@/discord/types";
import type { ApplicationCommand, CommandIndex } from "@/stores/actions/composer";
import { appDefault, changedPermissions, commandAccessible, Target, validPermissions, type CommandPermission } from "@/stores/actions/integrationCommandPolicy";
import { canEditTarget, MANAGE_PERMISSIONS, supportsOverwrites } from "@/stores/actions/overwritePolicy";
import { hasPermission, Permissions as P } from "@/utils/permissions";
import { commandIndex } from "../fixtures/expression";
import { ME, U } from "../fixtures/users";
import { channelPermissions, guildPermissions, visibleGuild } from "../permissions";
import type { MockState } from "../state";
import { fail, notFound, ok, type Route } from "./core";
import { hasMockApp } from "./guildIntegrations";

type Overrides = Map<string, CommandPermission[]>;
const saved = new WeakMap<MockState, Map<string, Overrides>>();
const forbidden = () => fail(403, 50013, "Missing Permissions");
const app = U.pingu.id;

export function removeCommandPermissions(state: MockState, guildId: string, applicationId: string) {
  const overrides = saved.get(state)?.get(guildId);
  if (!overrides) return;
  overrides.delete(applicationId);
  if (applicationId === app) for (const command of commandIndex(guildId).application_commands) overrides.delete(command.id);
}

function compact(entries: CommandPermission[], guildId: string, roles: string[]) {
  const result: NonNullable<ApplicationCommand["permissions"]> = {};
  for (const { id, type, permission } of entries) {
    if (type === Target.Member && id === ME.id) result.user = permission;
    if (type === Target.Role && (id === guildId || roles.includes(id))) (result.roles ??= {})[id] = permission;
    if (type === Target.Channel) (result.channels ??= {})[id] = permission;
  }
  return result;
}

export function applyCommandPermissions(state: MockState, guildId: string, index: CommandIndex) {
  const overrides = saved.get(state)?.get(guildId);
  if (!overrides?.size) return;
  const roles = visibleGuild(guildId)?.members.find((m) => m.user_id === ME.id)?.roles ?? [];
  for (const item of [...index.applications, ...index.application_commands]) {
    const entries = overrides.get(item.id);
    if (entries) item.permissions = compact(entries, guildId, roles);
  }
}

const path = /^\/applications\/(\d+)\/guilds\/(\d+)\/commands\/(\d+)\/permissions$/;

export const integrationCommandRoutes: Route[] = [
  { method: "GET", pattern: /^\/guilds\/(\d+)\/application-commands\/(\d+)$/, handler: ({ params: [guildId, appId] }, state) => {
    const guild = visibleGuild(guildId);
    if (!guild || !hasMockApp(state, guildId, appId)) return notFound("Application");
    if (!hasPermission(guildPermissions(guild), P.MANAGE_GUILD | P.MANAGE_ROLES)) return forbidden();
    const overrides = saved.get(state)?.get(guildId);
    const commands = appId === app ? commandIndex(guildId).application_commands : [];
    const permissions = commands.flatMap(({ id }) => {
      const entries = overrides?.get(id);
      return entries ? [{ id, guild_id: guildId, application_id: appId, permissions: entries }] : [];
    });
    return ok({ application_commands: commands, permissions });
  } },
  ...["GET", "PUT"].map((method): Route => ({ method, pattern: path, handler: ({ params: [appId, guildId, id], body }, state) => {
    const guild = visibleGuild(guildId);
    if (!guild || !hasMockApp(state, guildId, appId)) return notFound("Application");
    const grants = guildPermissions(guild), me = guild.members.find((m) => m.user_id === ME.id);
    if (!me || !hasPermission(grants, P.MANAGE_GUILD | P.MANAGE_ROLES)) return forbidden();
    const command = id !== appId && appId === app ? commandIndex(guildId).application_commands.find((c) => c.id === id) : undefined;
    if (id !== appId && !command) return notFound("Command");
    const required = command?.default_member_permissions;
    const overrides = saved.get(state)?.get(guildId);
    const current = overrides?.get(id);
    const scope = { id, guild_id: guildId, application_id: appId };
    if (method === "GET") return current ? ok({ ...scope, permissions: current }) : notFound("Command permissions");
    const entries = body.permissions;
    if (!validPermissions(entries)) return fail(400, 50035, "Invalid Form Body");
    const allowed = (list: CommandPermission[]) => id === appId ? commandAccessible(guildId, me, grants, list)
      : commandAccessible(guildId, me, grants, overrides?.get(appId) ?? [], list, required == null ? undefined : BigInt(required));
    if (!allowed(current ?? []) || !allowed(entries)) return forbidden();
    const roles = new Map(guild.roles.map((role) => [role.id, role]));
    const channelGrants = channelPermissions(state);
    for (const target of changedPermissions(current ?? [], entries)) {
      if (appDefault(guildId, target)) continue;
      if (target.type === Target.Channel) {
        const channel = state.channels.get(target.id);
        if (channel?.guild_id !== guildId || channel.type === ChannelType.GUILD_CATEGORY || !supportsOverwrites(channel) ||
          !hasPermission(channelGrants(channel), MANAGE_PERMISSIONS)) return forbidden();
      } else {
        const member = target.type === Target.Member;
        if ((member && !hasPermission(grants, P.USE_APPLICATION_COMMANDS)) || !canEditTarget(guild.properties, roles, ME.id, me,
          { id: target.id, type: member ? 1 : 0 }, member ? guild.members.find((m) => m.user_id === target.id) : undefined)) return forbidden();
      }
    }
    const guilds = saved.get(state) ?? new Map<string, Overrides>();
    const next = overrides ?? new Map<string, CommandPermission[]>();
    const permissions = entries.map(({ id, type, permission }) => ({ id, type, permission }));
    if (permissions.length) next.set(id, permissions);
    else next.delete(id);
    guilds.set(guildId, next);
    saved.set(state, guilds);
    return ok({ ...scope, permissions });
  } })),
];
