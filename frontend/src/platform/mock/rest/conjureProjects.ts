import { Permissions, hasPermission } from "@/utils/permissions";
import { G } from "../fixtures/guilds";
import { projectId } from "../fixtures/linkDemos";
import { ME, projectBots, U } from "../fixtures/users";
import { guildPermissions, visibleGuild } from "../permissions";
import type { MockState } from "../state";
import { DAY, HOUR, NOW, iso } from "../util";
import { fail, noContent, notFound, ok, type Route } from "./core";

interface App {
  id: string;
  name: string;
  owner_user_id: string;
  guild_id?: string;
  preview_guild_id?: string;
  application_id?: string;
  install_scope: "user" | "guild";
  supported_surfaces: number[];
  flags: number;
  has_full_access: boolean;
  updated_at: string;
  running?: boolean;
  share_links_enabled?: boolean;
  approved_bot_permissions?: string;
}

const active = !!projectBots.length && new URLSearchParams(globalThis.location?.search).get("conjure") === "projects";
const personalNames = ["Atlas", "Campfire", "Focus timer", "Meeting notes", "Draw together", "Orbit", "Stargazer"];
const memberLounge = () => active && visibleGuild(G.lounge.id);
const sessions = new WeakMap<MockState, Map<string, App>>();
const sharedId = "1400000000000000842";
const widgetAppId = "1400000000000081000";
const partnerId = "1400000000000000843";
const initialReads = active ? [sharedId, partnerId].map((id, i) => ({
  id, read_state_type: 6, last_acked_id: i ? "1399999999999213568" : "1400000000000000812", badge_count: i ? 0 : 1,
})) : [];

const reads = new WeakMap<MockState, typeof initialReads>();
export function projectReadStates(state: MockState) {
  if (!active) return initialReads;
  let rows = reads.get(state);
  if (!rows) reads.set(state, rows = initialReads.map(entry => ({ ...entry })));
  return rows;
}

function projects(state: MockState) {
  let cache = sessions.get(state);
  if (cache) return cache;
  cache = new Map();
  sessions.set(state, cache);
  if (!memberLounge()) return cache;
  const base: App = {
    id: "1400000000000000841", name: "Reading room", owner_user_id: ME.id,
    guild_id: G.lounge.id, preview_guild_id: G.lounge.id, install_scope: "guild", flags: 1,
    has_full_access: true, supported_surfaces: [1, 2], updated_at: iso(NOW - DAY),
  };
  cache.set(base.id, { ...base, application_id: U.pingu.id });
  cache.set(sharedId, { ...base, id: sharedId, owner_user_id: U.nova.id, name: "Trivia night", updated_at: iso(NOW - 6 * HOUR) });
  const other = "1400000000000000844";
  cache.set(other, { ...base, id: other, owner_user_id: U.kai.id, name: "Playlist club" });
  const user: App = { ...base, guild_id: undefined, preview_guild_id: undefined, install_scope: "user", supported_surfaces: [8], flags: 0 };
  cache.set(partnerId, { ...user, id: partnerId, owner_user_id: U.nova.id, name: "Word garden" });
  for (const [i, name] of personalNames.entries()) {
    const id = `140000000000000085${i}`;
    cache.set(id, { ...user, id, name, application_id: i ? undefined : widgetAppId, flags: i === 6 ? 8 : 0, updated_at: iso(NOW - i * HOUR) });
  }
  return cache;
}

function editable(state: MockState, id: string) {
  const app = projects(state).get(id);
  if (app?.owner_user_id !== ME.id || !memberLounge() || app.guild_id && !manager()) return;
  return app;
}
function manager() {
  const guild = memberLounge();
  return guild && hasPermission(guildPermissions(guild), Permissions.MANAGE_GUILD | Permissions.MANAGE_CHANNELS);
}
const requestedPermissions = Permissions.SEND_MESSAGES | Permissions.EMBED_LINKS | Permissions.ADD_REACTIONS | Permissions.MANAGE_MESSAGES;

function saveSettings(project: App, body: Record<string, unknown>) {
  const { name, flags, share_links_enabled: share, approved_bot_permissions: approved } = body;
  if (!["name", "flags", "share_links_enabled", "approved_bot_permissions", "description", "icon"].some((key) => key in body)) return false;
  if (name !== undefined && (typeof name !== "string" || name.trim().length < 2 || name.length > 128)) return false;
  if (typeof name === "string") project.name = name.trim();
  if (typeof flags === "number") project.flags = flags;
  if (typeof share === "boolean") project.share_links_enabled = share;
  if (typeof approved === "string") project.approved_bot_permissions = approved;
  return true;
}
const denied = () => fail(403, 50013, "Missing permissions");

const sharedRoutes: Route[] = projectBots.length ? [
  { method: "GET", pattern: /^\/conjure\/projects\/(\d+)$/, matches: ({ params: [id] }) => id === projectId, handler: ({ query }) => ok({
    project: { id: projectId, name: projectBots[0].username, owner_user_id: U.nova.id, guild_id: G.lounge.id, application_id: projectBots[0].id,
      install_scope: "guild", flags: 1, has_full_access: false, supported_surfaces: [1, 5] },
    ...(query.ticket && { share_ticket_valid: true }),
  }) },
  { method: "GET", pattern: /^\/conjure\/projects\/(\d+)$/, matches: ({ params: [id] }) => id === "1400000000000000652", handler: () => fail(403, 50001, "Missing Access") },
] : [];

const ownRoutes: Route[] = active ? [
  { method: "GET", pattern: /^\/conjure\/users\/@me\/projects$/, handler: (_, state) =>
    memberLounge() ? ok([...projects(state).values()].filter(p => p.owner_user_id === ME.id)) : denied() },
  { method: "GET", pattern: /^\/conjure\/projects$/, handler: ({ query }, state) =>
    memberLounge() && query.guild_id?.[0] === G.lounge.id ? ok([...projects(state).values()].filter(p => p.guild_id === G.lounge.id)) : denied() },
  { method: "GET", pattern: /^\/conjure\/projects\/(\d+)$/, handler: ({ params: [id] }, state) => {
    const project = memberLounge() && projects(state).get(id);
    if (!project) return notFound("Project");
    const { share_links_enabled = false, approved_bot_permissions = String(Permissions.SEND_MESSAGES | Permissions.EMBED_LINKS) } = project;
    return ok({ project, share_links_enabled, ...(project.guild_id && { approved_bot_permissions, approvable_bot_permissions: String(requestedPermissions) }) });
  } },
  { method: "PATCH", pattern: /^\/conjure\/projects\/(\d+)$/, handler: ({ params: [id], body }, state) => {
    const project = editable(state, id);
    if (!project) return denied();
    if (saveSettings(project, body)) return ok(project);
    if (body.guild_id === G.lounge.id && body.preview_guild_id === body.guild_id && manager()) {
      project.install_scope = "guild";
      project.guild_id = project.preview_guild_id = G.lounge.id;
    } else return denied();
    project.updated_at = iso(Date.now());
    return ok(project);
  } },
  { method: "POST", pattern: /^\/conjure\/projects\/(\d+)\/unpublish$/, handler: ({ params: [id] }, state) => {
    const project = editable(state, id);
    if (!project) return denied();
    project.supported_surfaces = [];
    return noContent();
  } },
  { method: "DELETE", pattern: /^\/conjure\/projects\/(\d+)\/server$/, handler: ({ params: [id] }, state) => {
    const project = editable(state, id);
    if (!project?.guild_id) return denied();
    project.guild_id = project.preview_guild_id = undefined;
    project.install_scope = "user";
    return ok({ project });
  } },
  { method: "DELETE", pattern: /^\/conjure\/projects\/(\d+)$/, handler: ({ params: [id] }, state) => {
    if (!editable(state, id)) return denied();
    projects(state).delete(id);
    return noContent();
  } },
  { method: "POST", pattern: /^\/conjuring\/projects\/(\d+)\/ack\/(\d+)$/, handler: ({ params: [id, ack] }, state) => {
    const status = projectReadStates(state).find(s => s.id === id);
    if (!status || !memberLounge() || !projects(state).has(id)) return denied();
    status.badge_count = 0;
    status.last_acked_id = ack;
    return noContent();
  } },
] : [];

export const projectRoutes: Route[] = [...sharedRoutes, ...ownRoutes];
