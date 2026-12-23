import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { emit } from "./index";
import { channelNotice, hideNotice } from "./channelNotices";
import { migrateCommandScope } from "./commandMigration";

const service = vi.hoisted(() => ({ gatewaySend: vi.fn(async () => undefined), request: vi.fn() }));

vi.mock("@/platform/native", () => ({ AppService: {}, DiscordService: service, proxied: (url: string) => url }));

const staff = String(1 << 13);
const everyone = "1115136";

function signIn(user: object, guild: object = {}) {
  emit("READY", {
    user: { id: "1", ...user },
    guilds: [{ id: "100", name: "Lounge", owner_id: "2", mfa_level: 1, features: [], roles: [{ id: "100", permissions: everyone }, { id: "200", permissions: staff }],
      members: [{ user: { id: "1" }, roles: ["200"] }],
      channels: [{ id: "101", type: ChannelType.GUILD_STAGE_VOICE, name: "stage" }], ...guild }],
    private_channels: [],
  });
}

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) });
});
afterEach(() => {
  emit("LOGOUT", null);
  vi.unstubAllGlobals();
});

test("moderators without two-factor authentication see the warning", () => {
  signIn({ mfa_enabled: false });
  expect(channelNotice("100")).toEqual({ kind: "mfa" });
  signIn({ mfa_enabled: true });
  expect(channelNotice("100")).toBeUndefined();
  signIn({ mfa_enabled: false }, { mfa_level: 0 });
  expect(channelNotice("100")).toBeUndefined();
});

test("a server close to its member limit warns administrators until they close it", () => {
  signIn({ mfa_enabled: true }, { owner_id: "1", features: ["COMMUNITY"], max_members: 500_000, member_count: 489_999 });
  expect(channelNotice("100")).toBeUndefined();
  signIn({ mfa_enabled: true }, { owner_id: "1", features: ["COMMUNITY"], max_members: 500_000, member_count: 490_000 });
  expect(channelNotice("100")).toEqual({ kind: "members" });
  hideNotice("members", "100");
  expect(channelNotice("100")).toBeUndefined();
});

test("a closed live Stage stays hidden and a new one shows again", () => {
  signIn({ mfa_enabled: true });
  const stage = { id: "900", guild_id: "100", channel_id: "101", topic: "Release talk", privacy_level: 2 };
  emit("STAGE_INSTANCE_CREATE", stage);
  expect(channelNotice("100")).toMatchObject({ kind: "stage", stage: { id: "900" } });
  hideNotice("live", "stage-900");
  expect(channelNotice("100")).toBeUndefined();
  emit("STAGE_INSTANCE_DELETE", stage);
  emit("STAGE_INSTANCE_CREATE", { ...stage, id: "901" });
  expect(channelNotice("100")).toMatchObject({ kind: "stage", stage: { id: "901" } });
});

test("administrators hear once that slash commands moved to the integration settings", async () => {
  signIn({ mfa_enabled: true }, { owner_id: "1", features: ["COMMUNITY"] });
  service.request.mockResolvedValue({ status: 200, body: { integration_ids_with_app_commands: ["5"] } });
  await migrateCommandScope("100");
  await migrateCommandScope("100");
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(service.request.mock.calls[0].slice(0, 2)).toEqual(["POST", "/guilds/100/migrate-command-scope"]);
  expect(channelNotice("100")).toEqual({ kind: "commands" });
  hideNotice("commands", "100");
  expect(channelNotice("100")).toBeUndefined();
});
