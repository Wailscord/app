import { hostedProduct, HOSTING } from "../fixtures/hosting";
import { fail, noContent, notFound, ok, q1, type Route } from "./core";

export const hostingRoutes: Route[] = [
  { method: "GET", pattern: /^\/storefront\/collections\/applications$/, matches: (r) => q1(r, "application_id") === HOSTING.applicationId,
    handler: (r, s) => {
      if (q1(r, "include_pricing") !== "true" || !r.query.sku_types?.includes("5") || !r.query.sku_types.includes("6")) return notFound("catalog");
      const products = !s.hosting.mode || s.hosting.mode === "empty" ? [] : [hostedProduct];
      return ok({ collections: [{ id: "1529152429927698533", application_id: HOSTING.applicationId, products }] });
    } },
  { method: "GET", pattern: /^\/users\/@me\/game-server-regions$/, handler: (_r, { hosting }) => hosting.mode === "denied"
    ? fail(403, 690025, "Game server hosting is not available on this account.")
    : ok({ creation_disabled: hosting.mode === "blocked", regions: [
      { id: HOSTING.region, name: "Frankfurt", country_code: "DE", enabled: true, ping_url: "" },
      { id: "sold-out", name: "Virginia", country_code: "US", enabled: false, ping_url: "" },
    ] }) },
  { method: "GET", pattern: /^\/users\/@me\/game-servers$/, handler: (_r, { hosting }) =>
    ok({ game_servers: hosting.servers, max_game_servers: hosting.maxServers }) },
  { method: "POST", pattern: /^\/users\/@me\/game-servers\/(\d+)\/wake$/, handler: (r, { hosting }) => {
    const server = hosting.servers.find((entry) => entry.id === r.params[0]);
    if (!server || server.status !== "sleeping") return notFound("sleeping server");
    server.status = "starting";
    return ok(server);
  } },
  { method: "PATCH", pattern: /^\/users\/@me\/game-servers\/(\d+)$/, handler: (r, { hosting }) => {
    const server = hosting.servers.find((entry) => entry.id === r.params[0]);
    if (!server) return notFound("server");
    const { name } = r.body;
    if (typeof name !== "string" || !name.trim() || name.length > 32 || /[/\\]/.test(name)) return fail(400, 50035, "Invalid name");
    server.name = name;
    return noContent();
  } },
];
