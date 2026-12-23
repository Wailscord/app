import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Permissions } from "@/utils/permissions";
import { emit } from "../dispatcher";
import type { CreatorIntegration } from "@/discord/connections";
import { connectedCreatorTypes, creatorIntegrationAction } from "./creatorIntegrations";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));

const user = { id: "2", username: "manager", discriminator: "0", avatar: null };
const twitch: CreatorIntegration = { id: "50", type: "twitch", account: { id: "44", name: "gardening" }, name: "Gardening",
  enabled: true, expire_behavior: 0, expire_grace_period: 7, enable_emoticons: true };
const youtube: CreatorIntegration = { ...twitch, id: "51", type: "youtube", expire_behavior: 1 };
const manage = Permissions.MANAGE_GUILD;
const abort = { name: "AbortError" };
const saved = { status: 204, body: null };
const path = "/guilds/10/integrations";

function ready() {
  emit("READY", { user, guilds: [{ id: "10", owner_id: "8", features: ["COMMUNITY"], joined_at: "2025-01-01",
    roles: [{ id: "10", permissions: String(manage) }], members: [{ user_id: user.id, joined_at: "2025-01-01", roles: [] }] }],
    session_id: "fixture", auth_session_id_hash: "fixture" });
}
function permissions(bits: bigint) {
  emit("GUILD_ROLE_UPDATE", { guild_id: "10", role: { id: "10", permissions: String(bits) } });
}
function edit(row: CreatorIntegration) {
  return creatorIntegrationAction("10", row, () => true);
}

beforeEach(ready);
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); });

test("only community account types leave the private connection lookup", async () => {
  native.request.mockResolvedValueOnce({ status: 200, body: [{ type: "github" }, { type: "youtube", name: "private" }, { type: "youtube" }] });
  expect(await connectedCreatorTypes("10", () => true)).toEqual(new Set(["youtube"]));
  permissions(0n);
  await expect(connectedCreatorTypes("10", () => true)).rejects.toMatchObject(abort);
  expect(native.request).toHaveBeenCalledTimes(1);
});

test("enable uses the integration ID, sync uses the existing record and neither can be replayed", async () => {
  native.request.mockResolvedValue(saved);
  const available = { ...youtube, enabled: false };
  const enable = edit(available);
  await enable({ action: "enable" });
  await expect(enable({ action: "enable" })).rejects.toMatchObject(abort);
  await expect(edit(available)({ action: "sync" })).rejects.toMatchObject(abort);
  await expect(edit(twitch)({ action: "enable" })).rejects.toMatchObject(abort);
  await edit(twitch)({ action: "sync" });
  expect(native.request.mock.calls).toEqual([
    ["POST", path, null, { type: "youtube", id: "51" }], ["POST", `${path}/50/sync`, null, undefined],
  ]);
});

test("expired memberships cannot kick without permission, including disable, but can switch back to remove role", async () => {
  native.request.mockResolvedValue(saved);
  await expect(edit(youtube)({ action: "disable" })).rejects.toMatchObject(abort);
  await expect(edit(twitch)({ action: "update", expire_behavior: 1, expire_grace_period: 14 })).rejects.toMatchObject(abort);
  await edit(youtube)({ action: "update", expire_behavior: 0, expire_grace_period: 3, enable_emoticons: true });
  await edit(twitch)({ action: "disable" });
  expect(native.request.mock.calls).toEqual([
    ["PATCH", `${path}/51`, null, { expire_behavior: 0, expire_grace_period: 3 }], ["DELETE", `${path}/50`, null, undefined],
  ]);
});

test("only supported grace periods are saved and Twitch emoticons can be turned off", async () => {
  native.request.mockResolvedValue(saved);
  permissions(manage | Permissions.KICK_MEMBERS);
  for (const days of [0, 2, 31]) {
    await expect(edit(twitch)({ action: "update", expire_behavior: 1, expire_grace_period: days })).rejects.toMatchObject(abort);
  }
  await edit(twitch)({ action: "update", expire_behavior: 1, expire_grace_period: 30, enable_emoticons: false });
  expect(native.request.mock.calls).toEqual([["PATCH", `${path}/50`, null, { expire_behavior: 1, expire_grace_period: 30, enable_emoticons: false }]]);
});

test("revoked connections cannot sync and a sync in progress locks edits and deletion", async () => {
  await expect(edit({ ...twitch, revoked: true })({ action: "sync" })).rejects.toMatchObject(abort);
  const syncing = edit({ ...twitch, syncing: true });
  await expect(syncing({ action: "sync" })).rejects.toMatchObject(abort);
  await expect(syncing({ action: "disable" })).rejects.toMatchObject(abort);
  await expect(syncing({ action: "update", expire_behavior: 0, expire_grace_period: 1 })).rejects.toMatchObject(abort);
  expect(native.request).not.toHaveBeenCalled();
});

test("a closed or replaced editor, lost server permission and a replacement session invalidate confirmation", async () => {
  let current = true;
  const closed = creatorIntegrationAction("10", twitch, () => current);
  current = false;
  await expect(closed({ action: "disable" })).rejects.toMatchObject(abort);
  const denied = edit(twitch);
  permissions(0n);
  await expect(denied({ action: "sync" })).rejects.toMatchObject(abort);
  permissions(manage);
  const stale = edit(twitch);
  ready();
  await expect(stale({ action: "disable" })).rejects.toMatchObject(abort);
  expect(native.request).not.toHaveBeenCalled();
});

test("losing kick permission during MFA prevents retrying a disable that would kick all memberships", async () => {
  permissions(manage | Permissions.KICK_MEMBERS);
  native.request.mockResolvedValueOnce({ status: 403, body: { code: 60003, mfa: { ticket: "fixture", methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(({ ticket }, verify) => {
    permissions(manage);
    return verify({ ticket, mfa_type: "totp", data: "" });
  });
  await expect(edit(youtube)({ action: "disable" })).rejects.toMatchObject(abort);
  expect(prompt).toHaveBeenCalledOnce();
  expect(native.requestWithOptions).not.toHaveBeenCalled();
});

test("an in-flight result cannot become a success after its source row disappeared", async () => {
  let current = true;
  const apply = creatorIntegrationAction("10", twitch, () => current);
  native.request.mockImplementationOnce(async () => { current = false; return saved; });
  await expect(apply({ action: "disable" })).rejects.toMatchObject(abort);
  expect(native.request).toHaveBeenCalledOnce();
});
