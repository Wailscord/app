import { afterAll, expect, test, vi } from "vitest";
import type { CommandIndex } from "@/stores/actions/composer";
import { request } from "@/platform/mock";
import { G } from "../fixtures/guilds";
import { U } from "../fixtures/users";

vi.hoisted(() => { vi.stubGlobal("location", new URL("https://localhost/?mock&stage=connected&integrations=admin")); });
vi.mock("@/platform/native", () => ({ proxied: (url: string) => url }));
afterAll(() => vi.unstubAllGlobals());

test("Pingu permissions survive a details reload and reach the compact guild launcher index without leaking other users", () => {
  const { id, ch } = G.lounge;
  const app = U.pingu.id;
  const commands = () => request("GET", `/guilds/${id}/application-commands/${app}`, null, undefined);
  const index = () => request("GET", `/guilds/${id}/application-command-index`, null, undefined).body as CommandIndex;
  const put = (target: string, permissions: unknown[]) => request("PUT", `/applications/${app}/guilds/${id}/commands/${target}/permissions`, null, { permissions });
  const ping = index().application_commands.find((command) => command.name === "ping");
  if (!ping) throw new Error("Missing Pingu command");
  const appDeny = { id, type: 1, permission: false };
  const userAllow = { id: U.otto.id, type: 2, permission: true };
  const channelDeny = { id: ch.general, type: 3, permission: false };
  expect(put(app, [appDeny]).status).toBe(200);
  expect(put(ping.id, [channelDeny, userAllow]).status).toBe(200);
  expect(put(ping.id, [{ ...channelDeny, permission: "false" }]).status).toBe(400);
  expect(commands().body).toMatchObject({ permissions: [{ id: ping.id, permissions: [channelDeny, userAllow] }] });
  const saved = index();
  expect(saved.applications[0].permissions).toEqual({ roles: { [id]: false } });
  expect(saved.application_commands.find((command) => command.id === ping.id)?.permissions).toEqual({ channels: { [ch.general]: false } });
  expect(put(ping.id, []).status).toBe(200);
  expect(put(app, []).status).toBe(200);
  expect(commands().body).toMatchObject({ permissions: [] });
  expect(index().applications[0].permissions).toBeUndefined();
});
