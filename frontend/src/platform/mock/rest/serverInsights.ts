import { hasPermission, Permissions as P } from "@/utils/permissions";
import { dispatch } from "../emitter";
import { GUILDS } from "../fixtures/guilds";
import { ME } from "../fixtures/users";
import { guildPermissions, visibleGuild } from "../permissions";
import { fail, ok, q1, type Route } from "./core";
import { newGuild, registerGuild } from "./guilds";
import { managedGuild } from "./serverAccess";

const scenario = new URLSearchParams(globalThis.location?.search).get("serverInsights");
const adminServer = "942897714956472401";

function eligible(id: string) {
  const guild = managedGuild(id);
  return !!guild && guild.properties.features.includes("COMMUNITY") && guild.memberCount >= 1000 &&
    (scenario === "eligible" || scenario === "joinError") && !GUILDS.some((g) => g.id === adminServer);
}

export const serverInsightsRoutes: Route[] = [
  { method: "GET", pattern: /^\/guilds\/(\d+)\/analytics\/(engagement\/overview|growth-activation\/overview|growth-activation\/retention)$/, handler(req) {
    const [id, report] = req.params;
    const guild = visibleGuild(id);
    if (!guild?.properties.features.includes("COMMUNITY") || !hasPermission(guildPermissions(guild), P.VIEW_GUILD_ANALYTICS)) {
      return fail(403, 50013, "Missing permissions");
    }
    if (q1(req, "interval") !== "2" || !(Date.parse(q1(req, "start") ?? "") < Date.parse(q1(req, "end") ?? ""))) {
      return fail(400, 50035, "Invalid interval");
    }
    if (scenario === "limited" || (guild.memberCount < 500 && !guild.properties.features.some((f) => f === "PARTNERED" || f === "VERIFIED"))) {
      return fail(400, 30029, "Not enough guild members");
    }
    if (scenario === "error" || scenario === "partial" && report === "growth-activation/overview") return fail(503, 0, "Unavailable");
    if (scenario === "empty") return ok([]);
    if (report === "engagement/overview") return ok([{ visitors: 2837, communicators: 1050 }, { visitors: 2524, communicators: 1123 }]);
    if (report === "growth-activation/overview") return ok([{ new_members: 75 }, { new_members: 0 }]);
    return ok([{}, { pct_retained: 37.5 }, { pct_retained: 32 }]);
  } },
  { method: "GET", pattern: /^\/guilds\/(\d+)\/admin-server-eligibility$/, handler: ({ params: [id] }) =>
    ok({ eligible_for_admin_server: eligible(id) }) },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/join-admin-server$/, handler({ params: [id] }, state) {
    if (!eligible(id)) return fail(403, 50013, "Not eligible");
    if (scenario === "joinError") return fail(503, 0, "Unavailable");
    const guild = newGuild("Discord Admins", Date.now());
    guild.id = guild.properties.id = guild.roles[0].id = adminServer;
    guild.role["@everyone"] = adminServer;
    guild.properties.owner_id = "942897714956472402";
    for (const channel of guild.channels) channel.guild_id = adminServer;
    registerGuild(guild, state);
    dispatch("GUILD_CREATE", { id: guild.id, properties: guild.properties, channels: guild.channels, roles: guild.roles,
      members: [{ ...guild.members[0], user: ME }], joined_at: guild.joinedAt, member_count: 1, data_mode: "full" });
    return ok({ id: guild.id });
  } },
];
