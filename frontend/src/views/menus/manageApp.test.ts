import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useCommandRevision } from "@/stores/actions/composer";
import { emit } from "@/stores/dispatcher";
import { Permissions } from "@/utils/permissions";
import { closeSettings, openSettings, useSettingsModal } from "@/views/settings/store";
import { botInstallation, managementItems } from "./manageApp";

const openServer = vi.hoisted(() => vi.fn());
vi.mock("@/views/guilds/settings", () => ({ openGuildSettings: openServer }));
vi.mock("@/platform/native", () => ({ DiscordService: {}, proxied: (url: string) => url }));
const app = { id: "60", bot_id: "70", name: "Garden Tools", icon: null };
const personal = { applications: [app], application_commands: [] };
const server = { applications: [{ id: app.id, bot: { id: app.bot_id }, name: app.name, icon: null }], application_commands: [] };
const installed = botInstallation(app.bot_id, server, personal);
const grant = { id: "90", application: app, scopes: ["applications.commands"] };
const guildId = "50";
const entries = (scope = installed, guild: string | null = guildId) => managementItems(scope, guild, useCommandRevision.getState());
const labels = (items: ReturnType<typeof entries>) => items.map((item) => item.type === "item" && item.label);
function select(item: ReturnType<typeof entries>[number]) {
  if (item?.type !== "item" || !item.action) throw new Error("Missing management option");
  item.action();
}

beforeEach(() => {
  emit("READY", { user: { id: "9" }, session_id: "session", auth_session_id_hash: "hash", guilds: [{
    id: guildId, name: "Garden", joined_at: "2024-01-01", owner_id: "10", features: [],
    roles: [{ id: guildId, permissions: String(Permissions.VIEW_CHANNEL) }, { id: "11", permissions: String(Permissions.MANAGE_GUILD) }],
    members: [{ user_id: "9", roles: ["11"] }], channels: [],
  }] });
});
afterEach(() => { closeSettings(); emit("LOGOUT", null); openServer.mockClear(); });

test("Manage Server Integration targets the application rather than the bot and needs no personal grant", () => {
  expect(labels(entries())).toEqual(["Manage Server Integration"]);
  expect(entries(installed, null)).toEqual([]);
  select(entries()[0]);
  expect(openServer).toHaveBeenCalledWith(guildId, { applicationId: "60" });
  expect(botInstallation("60", server, personal)).toBeUndefined();
  expect(botInstallation("71", undefined, { ...personal, applications: [{ ...app, id: "71", bot_id: undefined }] })?.app.id).toBe("71");
});

test("Manage App requires both a personal install and a grant for the exact ID", () => {
  emit("OAUTH2_TOKEN_CREATE", { ...grant, application: { id: app.bot_id } });
  expect(entries(installed, null)).toEqual([]);
  emit("OAUTH2_TOKEN_CREATE", grant);
  expect(labels(entries(botInstallation(app.bot_id, server)))).toEqual(["Manage Server Integration"]);
  expect(labels(entries())).toEqual(["Manage Server Integration", "Manage App"]);
  const personalOnly = entries(botInstallation(app.bot_id, undefined, personal));
  expect(labels(personalOnly)).toEqual(["Manage App"]);
  select(personalOnly[0]);
  expect(useSettingsModal.getState()).toMatchObject({ open: true, requested: "authorized-apps", applicationId: "60", query: "" });
  openSettings("connections");
  expect(useSettingsModal.getState().applicationId).toBeUndefined();
  select(personalOnly[0]);
  closeSettings();
  expect(useSettingsModal.getState().applicationId).toBeUndefined();
});

test("two applications claiming the same bot never share a personal grant", () => {
  const other = { ...app, id: "61" };
  emit("OAUTH2_TOKEN_CREATE", { ...grant, application: other });
  const scope = botInstallation(app.bot_id, server, { ...personal, applications: [other] });
  expect(labels(entries(scope))).toEqual(["Manage Server Integration"]);
});

test("a removed role or stale command index invalidates a server action before the menu rerenders", () => {
  const [serverAction] = entries();
  emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user: { id: "9" }, roles: [] });
  expect(entries()).toEqual([]);
  select(serverAction);
  emit("GUILD_MEMBER_UPDATE", { guild_id: guildId, user: { id: "9" }, roles: ["11"] });
  emit("INTEGRATION_DELETE", { guild_id: guildId, application_id: app.id });
  select(serverAction);
  expect(openServer).not.toHaveBeenCalled();
});

test("revocation or login rotation closes the authorization route to old menu callbacks", () => {
  emit("OAUTH2_TOKEN_CREATE", grant);
  const [revoked] = entries(installed, null);
  emit("OAUTH2_TOKEN_DELETE", { id: grant.id, application_id: app.id });
  select(revoked);
  emit("OAUTH2_TOKEN_CREATE", grant);
  const [serverAction, personalAction] = entries();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "rotated" });
  select(serverAction);
  select(personalAction);
  expect(openServer).not.toHaveBeenCalled();
  expect(useSettingsModal.getState().open).toBe(false);
});
