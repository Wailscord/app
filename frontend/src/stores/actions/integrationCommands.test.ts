import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { MFAVerification } from "@/platform/types";
import { Permissions as P } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { useCommandRevision } from "./composer";
import { Target, type CommandPermission } from "./integrationCommandPolicy";
import { hasCommandAccess, loadIntegrationCommands, saveIntegrationPermissions } from "./integrationCommands";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));

const app = "500", guild = "100", command = "555";
const appPath = `/applications/${app}/guilds/${guild}/commands/${app}/permissions`;
const commandPath = `/applications/${app}/guilds/${guild}/commands/${command}/permissions`;
const manager = P.MANAGE_GUILD | P.MANAGE_ROLES | P.USE_APPLICATION_COMMANDS | P.VIEW_CHANNEL;
const everyone = { id: guild, type: Target.Role, permission: true };
const everywhere = { id: "99", type: Target.Channel, permission: true };
const role = { id: "101", type: Target.Role, permission: true };
const slash = { id: command, application_id: app, name: "echo", type: 1 };
const index = { application_commands: [slash], permissions: [] };
const ok = (body: unknown) => ({ status: 200, body });
const permissions = (id: string, entries: CommandPermission[]) => ({ id, application_id: app, guild_id: guild, permissions: entries });

function ready(grants = manager) {
  emit("READY", { user: { id: "200", username: "Manager" }, auth_session_id_hash: "fixture", session_id: "gateway", private_channels: [],
    users: [{ id: "201", username: "Guest" }, { id: "202", username: "Peer" }],
    guilds: [{ id: guild, owner_id: "203", name: "Garden", joined_at: "2026-01-01T00:00:00Z",
      roles: [0, 1, 2, 3].map((position) => ({ id: String(100 + position), name: `Role ${position}`, position,
        permissions: String(position === 2 ? grants : 0n) })),
      members: [{ user_id: "200", roles: ["102"] }, { user_id: "201", roles: ["101"] }, { user_id: "202", roles: ["102"] }],
      channels: [{ id: "300", name: "garden", type: 0 }, { id: "301", type: 0, name: "locked", permission_overwrites: [
        { id: "200", type: 1, allow: "0", deny: String(P.MANAGE_ROLES) },
      ] }],
    }] });
}

beforeEach(() => {
  ready();
  native.request.mockReset().mockImplementation((_method: string, path: string) => {
    if (path === appPath) return { status: 404, body: {} };
    if (path === `/guilds/${guild}/application-commands/${app}`) return ok(index);
    throw new Error("Unexpected request");
  });
  native.requestWithOptions.mockReset();
  prompt.mockReset();
});
afterEach(() => { emit("LOGOUT", null); });

test("only implicit app defaults are stripped, command allows stay explicit and the acknowledged list wins", async () => {
  const settings = await loadIntegrationCommands(guild, app, () => true);
  expect(settings.permissions).toEqual([everyone, everywhere]);
  const denied = { ...everywhere, permission: false };
  const version = useCommandRevision.getState();
  native.request.mockResolvedValueOnce(ok(permissions(app, [denied])));
  const updated = await saveIntegrationPermissions(settings, app, [everyone, denied, role]);
  expect(native.request).toHaveBeenLastCalledWith("PUT", appPath, null, { permissions: [denied, role] });
  expect(updated.permissions).toEqual([denied, everyone]);
  expect(useCommandRevision.getState()).not.toBe(version);
  native.request.mockResolvedValueOnce(ok(permissions(command, [everyone, everywhere])));
  const explicit = await saveIntegrationPermissions(updated, command, [everyone, everywhere]);
  expect(native.request).toHaveBeenLastCalledWith("PUT", commandPath, null, { permissions: [everyone, everywhere] });
  expect(explicit.commands[0].permissions).toEqual([everyone, everywhere]);
  native.request.mockResolvedValueOnce(ok(permissions(command, [])));
  expect((await saveIntegrationPermissions(explicit, command, [])).commands[0].permissions).toEqual([]);
});

test("command-level user and role overrides take precedence over app defaults and required permissions", async () => {
  const denied = { ...everyone, permission: false };
  native.request.mockResolvedValueOnce(ok(permissions(app, [denied])))
    .mockResolvedValueOnce(ok({ application_commands: [{ ...slash, default_member_permissions: "0" },
      { ...slash, id: "556", name: "React", type: 3 }, { ...slash, id: "557", contexts: [1] }, { ...slash, id: "558", integration_types: [1] }],
      permissions: [permissions(command, [{ id: "102", type: Target.Role, permission: true }])] }));
  const settings = await loadIntegrationCommands(guild, app, () => true);
  expect(settings.commands.map((item) => item.id)).toEqual(["556", command]);
  const item = settings.commands[1];
  expect(hasCommandAccess(settings)).toBe(false);
  expect(hasCommandAccess(settings, item)).toBe(true);
  expect(hasCommandAccess(settings, item, [...item.permissions, { id: "200", type: Target.Member, permission: false }])).toBe(false);
  await expect(saveIntegrationPermissions(settings, command, [])).rejects.toThrow();
  expect(native.request).toHaveBeenCalledTimes(2);
});

test("lost hierarchy, inaccessible channels, deleted members, and self-lockout fail before sending", async () => {
  const settings = await loadIntegrationCommands(guild, app, () => true);
  native.request.mockClear();
  for (const entry of [{ ...role, id: "102" }, { ...role, id: "103" }, { ...everyone, permission: false },
    { ...everywhere, id: "301" }, { ...everywhere, id: "302" }, { ...role, type: Target.Member, id: "202" }]) {
    await expect(saveIntegrationPermissions(settings, command, [entry])).rejects.toThrow();
  }
  emit("GUILD_MEMBER_REMOVE", { guild_id: guild, user: { id: "201" } });
  await expect(saveIntegrationPermissions(settings, command, [{ ...role, type: Target.Member, id: "201" }])).rejects.toThrow();
  emit("GUILD_MEMBER_UPDATE", { guild_id: guild, user_id: "200", roles: [] });
  await expect(saveIntegrationPermissions(settings, command, [role])).rejects.toThrow();
  expect(native.request).not.toHaveBeenCalled();
});

test("MFA retry rechecks the affected role even if the manager retains both server permissions", async () => {
  const settings = await loadIntegrationCommands(guild, app, () => true);
  native.request.mockResolvedValueOnce({ status: 403, body: { code: 60003, mfa: { ticket: "fixture", methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce((_challenge: unknown, submit: (proof: MFAVerification) => Promise<unknown>) => {
    emit("GUILD_ROLE_UPDATE", { guild_id: guild, role: { id: "101", position: 4, permissions: "0" } });
    return submit({ ticket: "fixture", mfa_type: "totp", data: "000000" });
  });
  await expect(saveIntegrationPermissions(settings, command, [role])).rejects.toThrow();
  expect(prompt).toHaveBeenCalledOnce();
  expect(native.requestWithOptions).not.toHaveBeenCalled();
});

test("a closed panel, a new gateway session or missing Manage Roles cannot reuse previous authority", async () => {
  let open = true;
  const settings = await loadIntegrationCommands(guild, app, () => open);
  native.request.mockClear();
  open = false;
  await expect(saveIntegrationPermissions(settings, app, [everyone, everywhere, role])).rejects.toThrow();
  ready();
  open = true;
  await expect(saveIntegrationPermissions(settings, command, [role])).rejects.toThrow();
  ready(P.MANAGE_GUILD);
  await expect(loadIntegrationCommands(guild, app, () => true)).rejects.toThrow();
  expect(native.request).not.toHaveBeenCalled();
});

test("malformed or cross-scope data cannot be silently replaced by empty permissions", async () => {
  for (const response of [{}, permissions("600", []), { ...permissions(app, []), guild_id: "900" }, permissions(app, [role, role]),
    { id: app, permissions: [{ ...role, type: 4 }] }, { id: app, permissions: [{ ...role, permission: 0 }] }]) {
    native.request.mockResolvedValueOnce(ok(response));
    await expect(loadIntegrationCommands(guild, app, () => true)).rejects.toThrow();
  }
  const settings = await loadIntegrationCommands(guild, app, () => true);
  native.request.mockClear();
  await expect(saveIntegrationPermissions(settings, "../500", [role])).rejects.toThrow();
  await expect(saveIntegrationPermissions(settings, app, [everyone, role])).rejects.toThrow();
  await expect(saveIntegrationPermissions(settings, command, [role, role])).rejects.toThrow();
  expect(native.request).not.toHaveBeenCalled();
  native.request.mockResolvedValueOnce(ok(permissions("600", [role])));
  await expect(saveIntegrationPermissions(settings, command, [role])).rejects.toThrow();
  expect(settings.commands[0].permissions).toEqual([]);
});
