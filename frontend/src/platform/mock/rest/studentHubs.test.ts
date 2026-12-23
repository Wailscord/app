import { expect, test } from "vitest";
import { on } from "../emitter";
import { GUILDS } from "../fixtures/guilds";
import { ME } from "../fixtures/users";
import { createState, type MockState } from "../state";
import { leaveGuild } from "./guilds";
import { studentHubRoutes } from "./studentHubs";

const path = "/guilds/automations/email-domain-lookup";
const email = "multiple@school.test";
const send = { email, allow_multiple_guilds: true, use_verification_code: true };
function post(state: MockState, path: string, body: Record<string, unknown>) {
  const route = studentHubRoutes.find((route) => route.method === "POST" && route.pattern.test(path));
  if (!route) throw new Error("Missing offline student hub route");
  return route.handler({ method: "POST", path, body, query: {}, params: [] }, state);
}

test("only a code issued for this account, address and school creates a hub, exactly once", () => {
  const state = createState(), other = createState();
  const events: unknown[] = [];
  const off = on("discord:dispatch", (event) => events.push(event));
  const { guilds_info } = post(state, path, send).body as { guilds_info: { id: string }[] };
  const guild_id = guilds_info[1].id;
  const verify = `${path}/verify-code`, body = { email, guild_id, code: "012345" };
  try {
    expect(post(state, verify, body).status).toBe(400);
    expect(post(state, path, { ...send, guild_id }).status).toBe(200);
    expect(post(other, verify, body).status).toBe(400);
    expect(post(state, verify, { ...body, guild_id: guilds_info[0].id }).status).toBe(400);
    expect(post(state, verify, { ...body, email: "unrelated@school.test" }).status).toBe(400);
    expect(post(state, verify, { ...body, code: "000000" }).status).toBe(400);
    expect(events).toEqual([]);
    expect(GUILDS.some((g) => g.id === guild_id)).toBe(false);
    expect(post(state, verify, body)).toMatchObject({ status: 200, body: { guild: { id: guild_id, features: ["HUB"] } } });
    expect(post(state, verify, body).status).toBe(400);
    const guild = GUILDS.find((g) => g.id === guild_id);
    if (!guild) throw new Error("Missing verified hub");
    expect(guild.members).toContainEqual(expect.objectContaining({ user_id: ME.id }));
    expect(state.guildOf.get(guild.channels[0].id)).toBe(guild);
    expect(events).toMatchObject([{ t: "GUILD_CREATE", d: { id: guild_id, data_mode: "full" } }]);
    expect(JSON.stringify(events)).not.toMatch(/school\.test|"email":|"code":/);
  } finally {
    off();
    if (GUILDS.some((g) => g.id === guild_id)) leaveGuild(state, guild_id);
  }
});
