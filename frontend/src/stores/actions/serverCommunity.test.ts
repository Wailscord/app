import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ME, U } from "@/platform/mock/fixtures/users";
import { Permissions as P } from "@/utils/permissions";
import { emit } from "../dispatcher";
import { getGuild, getRole } from "../guild";
import { enableCommunity, saveCommunity } from "./serverCommunity";
import { canDeleteServer, deleteServer } from "./serverDelete";

const service = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
const id = "716803198156800000", path = `/guilds/${id}`;
const kept = P.VIEW_CHANNEL | P.SEND_MESSAGES;
const setup = { rules: "1", updates: null, accepted: true, reviewed: P.MENTION_EVERYONE };
const mounted = () => true;
const ready = (mfa_enabled = false, risky = setup.reviewed) => {
  emit("READY", { user: { ...ME, mfa_enabled }, session_id: "desktop", auth_session_id_hash: "account", guilds: [{
    id, owner_id: ME.id, name: "Garden", icon: null, channels: [], emojis: [], features: ["GUILD_TAGS"], verification_level: 3,
    roles: [{ id, name: "@everyone", position: 0, permissions: String(kept | risky), color: 0, managed: false, hoist: false, mentionable: false }],
    members: [{ user_id: ME.id, roles: [] }],
  }] });
};
function guild() {
  const value = getGuild(id);
  if (!value) throw new Error("Missing test guild");
  return value;
}
beforeEach(() => {
  ready();
  service.request.mockReset();
  service.requestWithOptions.mockReset();
  prompt.mockReset();
});
afterEach(() => emit("LOGOUT", {}));

test("setup checks consent, channels, exact reviewed grants and live membership before touching @everyone", async () => {
  for (const patch of [{ accepted: false }, { rules: "999" }, { updates: "999" }, { reviewed: 0n }]) {
    await expect(enableCommunity(guild(), { ...setup, ...patch }, mounted)).rejects.toThrow();
  }
  await expect(enableCommunity(guild(), setup, () => false)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
});

test("a partial failure retries only the guild update without relaxing existing safety or restoring grants", async () => {
  const original = guild();
  const role = { ...getRole(id, id), permissions: String(kept) };
  const body = { features: ["GUILD_TAGS", "COMMUNITY"], rules_channel_id: "1", public_updates_channel_id: null,
    explicit_content_filter: 2, default_message_notifications: 1 };
  const saved = { id, ...body, rules_channel_id: "112233445566778899" };
  service.request.mockResolvedValueOnce({ status: 200, body: role }).mockResolvedValueOnce({ status: 500, body: {} })
    .mockResolvedValueOnce({ status: 200, body: saved });
  await expect(enableCommunity(original, setup, mounted)).rejects.toThrow();
  expect(getRole(id, id)?.permissions).toBe(String(kept));
  expect(guild().features).not.toContain("COMMUNITY");
  await enableCommunity(original, setup, mounted);
  expect(service.request.mock.calls).toEqual([
    ["PATCH", `${path}/roles/${id}`, null, { permissions: String(kept) }], ["PATCH", path, null, body], ["PATCH", path, null, body],
  ]);
  expect(guild()).toMatchObject({ ...saved, verification_level: 3 });
});

test("a manager can edit the description but cannot change updates or disable Community", async () => {
  emit("GUILD_UPDATE", { id, owner_id: U.nova.id, features: ["COMMUNITY"], public_updates_channel_id: "999",
    roles: [{ id, permissions: String(kept | P.MANAGE_GUILD) }] });
  await expect(saveCommunity(guild(), { disable: true }, mounted)).rejects.toThrow();
  await expect(saveCommunity(guild(), { public_updates_channel_id: null }, mounted)).rejects.toThrow();
  service.request.mockImplementationOnce(async () => {
    emit("GUILD_UPDATE", { id, description: "Gateway" });
    return { status: 200, body: { id, description: "Submitted" } };
  });
  await saveCommunity(guild(), { description: "Submitted" }, mounted);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PATCH", path, null, { description: "Submitted" });
  expect(guild().description).toBe("Gateway");
});

test("disabling Community removes its listing and preview but preserves independent features and alerts", async () => {
  emit("GUILD_UPDATE", { id, features: ["COMMUNITY", "PREVIEW_ENABLED", "GUILD_TAGS", "DISCOVERABLE"], safety_alerts_channel_id: "10" });
  const body = { features: ["GUILD_TAGS"], rules_channel_id: null, public_updates_channel_id: null };
  service.request.mockResolvedValueOnce({ status: 200, body: { id, ...body } });
  await saveCommunity(guild(), { disable: true }, mounted);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("PATCH", path, null, body);
  expect(guild()).toMatchObject({ ...body, safety_alerts_channel_id: "10" });
});

test("deletion requires an exact case-insensitive name without MFA and never accepts a stale name", async () => {
  const original = guild();
  for (const confirmation of [null, "", "Garden "]) await expect(deleteServer(original, confirmation, mounted)).rejects.toThrow();
  emit("GUILD_UPDATE", { id, name: "Flowers" });
  await expect(deleteServer(original, "Garden", mounted)).rejects.toThrow();
  service.request.mockResolvedValueOnce({ status: 204 });
  await deleteServer(guild(), "fLOWERS", mounted);
  expect(service.request).toHaveBeenCalledExactlyOnceWith("POST", `${path}/delete`, null, undefined);
  expect(getGuild(id)).toBeUndefined();
});

test("an owner subject to server MFA cannot delete without it; losing ownership cancels the challenge", async () => {
  emit("GUILD_UPDATE", { id, mfa_level: 1 });
  expect(canDeleteServer(guild())).toBe(false);
  await expect(deleteServer(guild(), "Garden", mounted)).rejects.toThrow();
  expect(service.request).not.toHaveBeenCalled();
  ready(true);
  const ticket = "offline-prompt";
  service.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket, methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(async (_challenge, verify) => {
    emit("GUILD_UPDATE", { id, owner_id: U.nova.id });
    return verify({ ticket, mfa_type: "totp", data: "offline" });
  });
  await expect(deleteServer(guild(), null, mounted)).rejects.toThrow();
  expect(prompt).toHaveBeenCalledOnce();
  expect(service.requestWithOptions).not.toHaveBeenCalled();
  expect(guild().owner_id).toBe(U.nova.id);
});
