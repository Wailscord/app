import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Permissions } from "@/utils/permissions";
import { getChannel } from "../channel";
import { emit } from "../dispatcher";
import { canRemoveApp, canUnlink, fetchGuildIntegrations, filterIntegrations, removeGuildApp, unlinkChannel, type AppIntegration } from "./guildIntegrations";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));

const actor = { id: "9", username: "Tester", discriminator: "0", avatar: null };
const bot = { id: "12", username: "KitchenBot", bot: true, global_name: null, discriminator: "1234", avatar: null };
const app = { id: "123", name: "Garden Tools", bot };
const integration: AppIntegration = { id: "150", type: "discord", application: app, scopes: ["bot", "applications.commands"] };
const link = { application_id: app.id, linked_by: actor.id, linked_at: "2026-01-03T00:00:00Z" };
const guildId = "50";
const grants = Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES | Permissions.MANAGE_CHANNELS | Permissions.MANAGE_GUILD;
function ready(mask = grants, target = "11") {
  emit("READY", { user: actor, session_id: "session", auth_session_id_hash: "hash", guilds: [{ id: guildId, name: "Test", joined_at: "2024-01-01",
    owner_id: "10", features: [], roles: [{ id: guildId, position: 0, permissions: "0" }, { id: "11", position: 1, permissions: "0" },
      { id: "13", position: 2, permissions: String(mask) }],
    members: [{ user_id: actor.id, roles: ["13"] }, { user_id: bot.id, roles: [target] }],
    channels: [{ id: "99", type: 0, name: "chat", guild_id: guildId, linked_lobby: link }],
  }] });
}
function channel() {
  const row = getChannel("99");
  if (!row || !canUnlink(row)) throw new Error("Missing link");
  return row;
}
const active = () => true;
beforeEach(() => ready());
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test("searches installed apps by application ID, fuzzy name and bot handle, never by integration ID", async () => {
  native.request.mockResolvedValueOnce({ status: 200, body: [integration, { id: "151", type: "discord" },
    { type: "youtube", id: "152", account: { name: "Garden" } }, { ...integration, id: "153", application: { id: "154", name: "Other" } }] });
  const { apps, creators } = await fetchGuildIntegrations(guildId, active);
  expect([...apps.keys()]).toEqual(["123", "154"]);
  expect(creators.map((row) => row.id)).toEqual(["152"]);
  for (const q of ["123", " GRDT ", "ktchbot"]) expect(filterIntegrations(apps.values(), q)).toEqual([integration]);
  expect(filterIntegrations(apps.values(), "150")).toEqual([]);
});

test("webhook and channel managers cannot list or remove installed applications", async () => {
  ready(Permissions.MANAGE_WEBHOOKS | Permissions.MANAGE_CHANNELS | Permissions.SEND_MESSAGES | Permissions.VIEW_CHANNEL);
  expect(channel().id).toBe("99");
  await expect(fetchGuildIntegrations(guildId, active)).rejects.toMatchObject({ name: "AbortError" });
  await expect(removeGuildApp(guildId, integration, active)).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request).not.toHaveBeenCalled();
});

test("an app manager needs a known lower bot role, and cannot use ordinary removal on a project", async () => {
  expect(canRemoveApp(guildId, app)).toBe(true);
  expect(canRemoveApp(guildId, { ...app, conjure_project_id: "900" })).toBe(false);
  for (const role of ["13", "999"]) {
    ready(grants, role);
    await expect(removeGuildApp(guildId, integration, active)).rejects.toMatchObject({ name: "AbortError" });
  }
  ready();
  await expect(removeGuildApp(guildId, integration, () => false)).rejects.toMatchObject({ name: "AbortError" });
  native.request.mockResolvedValueOnce({ status: 204 });
  await removeGuildApp(guildId, integration, active);
  expect(native.request.mock.calls).toEqual([["DELETE", "/guilds/50/integrations/150", null, undefined]]);
});

test("a closed panel discards pending installed-app metadata", async () => {
  let open = true;
  native.request.mockResolvedValueOnce({ status: 200, body: [integration] });
  const answer = fetchGuildIntegrations(guildId, () => open);
  open = false;
  await expect(answer).rejects.toMatchObject({ name: "AbortError" });
});

test("a replacement delivered while unlinking survives the original DELETE response", async () => {
  const replacement = { ...link, linked_at: "2026-03-08T00:00:00Z" };
  native.request.mockImplementationOnce(async () => {
    emit("CHANNEL_UPDATE", { id: "99", linked_lobby: replacement });
    return { status: 204 };
  });
  await unlinkChannel(channel(), active);
  expect(channel().linked_lobby).toEqual(replacement);
});

test("a replaced link from the same application cannot be removed by an old confirmation", async () => {
  const stale = channel();
  emit("CHANNEL_UPDATE", { id: stale.id, linked_lobby: { ...link, linked_at: "2026-02-11T00:00:00Z" } });
  await expect(unlinkChannel(stale, active)).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request).not.toHaveBeenCalled();
  native.request.mockResolvedValueOnce({ status: 403, body: { code: 50013 } });
  await expect(unlinkChannel(channel(), active)).rejects.toMatchObject({ status: 403 });
  native.request.mockResolvedValueOnce({ status: 204 });
  await unlinkChannel(channel(), active);
  expect(getChannel(stale.id)?.linked_lobby).toBeNull();
});
