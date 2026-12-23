import { hasPermission, Permissions } from "@/utils/permissions";
import { APPLICATION_TEST_MODE_FIXTURE, gameCommerceApplication } from "../fixtures/gameCommerce";
import { G } from "../fixtures/guilds";
import { guildPermissions, visibleGuild } from "../permissions";
import { fail, ok, type Route } from "./core";

const params = new URLSearchParams(globalThis.location?.search);
const enabled = params.has("commerce") && !params.has("testMode");
if (enabled) G.lounge.properties.features.push("COMMERCE");

const app = gameCommerceApplication;
function allowed() {
  const guild = visibleGuild(app.guild_id);
  return guild?.properties.features.includes("COMMERCE") && hasPermission(guildPermissions(guild), Permissions.MANAGE_CHANNELS);
}

export const channelCommerceRoutes: Route[] = !enabled ? [] : [
  { method: "GET", pattern: /^\/guilds\/(\d+)\/applications$/, matches: r => r.params[0] === app.guild_id && !Object.keys(r.query).length,
    handler: () => allowed() ? ok([app]) : fail(403, 50013, "Missing Permissions") },
  { method: "GET", pattern: /^\/applications\/(\d+)\/skus$/, matches: r => r.params[0] === app.id,
    handler: (_, s) => allowed() ? ok(s.gameCommerce.listings.map(({ sku }) => ({ id: sku.id, name: sku.name, application_id: app.id })))
      : fail(403, 50013, "Missing Permissions") },
  { method: "GET", pattern: /^\/applications\/(\d+)\/branches$/, matches: r => r.params[0] === app.id,
    handler: () => allowed() ? ok([{ id: app.id, name: null }, { id: APPLICATION_TEST_MODE_FIXTURE.betaBranchId, name: "Lantern workshop beta" }])
      : fail(403, 50013, "Missing Permissions") },
];
