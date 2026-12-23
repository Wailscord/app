import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChannelType } from "@/discord/types";
import { ME, U } from "@/platform/mock/fixtures/users";
import { Permissions as P } from "@/utils/permissions";
import { getChannel } from "../channel";
import { emit } from "../dispatcher";
import { deletionBlock } from "./channelProtection";
import { deleteChannel } from "./channels";
import { saveChannel } from "./guilds";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (s: string) => s }));
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));

const guild = "716803198156800000";
const room = { id: "101", type: ChannelType.GUILD_TEXT, name: "planning", guild_id: guild };
const features = ["COMMUNITY", "GUILD_ONBOARDING", "GUILD_SERVER_GUIDE"];
const guide = { guild_id: guild, enabled: true, new_member_actions: [], resource_channels: [] };
const entry = { channel_id: room.id, title: "Start here", description: "" };
const ok = (body: unknown) => ({ status: 200, body });

beforeEach(() => {
  native.request.mockReset();
  native.requestWithOptions.mockReset();
  prompt.mockReset();
  emit("READY", { user: ME, session_id: "desktop", auth_session_id_hash: "account", guilds: [{
    id: guild, owner_id: U.nova.id, name: "Garden", icon: null, channels: [room], features: [],
    roles: [{ id: guild, name: "@everyone", permissions: String(P.VIEW_CHANNEL | P.MANAGE_CHANNELS), position: 0 }],
    members: [{ user_id: ME.id, roles: [] }],
  }] });
});
afterEach(() => emit("LOGOUT", {}));

test("deletion checks the current guide again after confirmation and preserves referenced channels", async () => {
  emit("GUILD_UPDATE", { id: guild, features });
  native.request.mockResolvedValueOnce(ok(guide)).mockResolvedValueOnce(ok({ ...guide, resource_channels: [entry] }))
    .mockResolvedValueOnce(ok({ ...guide, new_member_actions: [{ ...entry, action_type: 1 }] }));
  expect(await deletionBlock(room.id)).toBeUndefined();
  await expect(deleteChannel(room.id)).rejects.toThrow(/cannot delete/i);
  expect(await deletionBlock(room.id)).toBe("todo");
  expect(native.request.mock.calls.map(call => call.slice(0, 2))).toEqual(Array(3).fill(["GET", `/guilds/${guild}/new-member-welcome`]));
});

test("a failed or cross-server guide read cannot authorize removal", async () => {
  emit("GUILD_UPDATE", { id: guild, features });
  for (const result of [{ status: 503, body: {} }, ok({ ...guide, guild_id: "900" })]) {
    native.request.mockResolvedValueOnce(result);
    await expect(deleteChannel(room.id)).rejects.toThrow();
  }
  expect(native.request.mock.calls.map(([verb]) => verb)).toEqual(["GET", "GET"]);
});

test.each(["edit", "delete"])("rechecks %s permission after a verification prompt", async operation => {
  native.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket: "session", methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(async (challenge, verify) => {
    emit("CHANNEL_UPDATE", { id: room.id, permission_overwrites: [{ id: ME.id, type: 1, allow: "0", deny: String(P.MANAGE_CHANNELS) }] });
    return verify({ ticket: challenge.ticket, mfa_type: "totp", data: "123456" });
  });
  await expect(operation === "edit" ? saveChannel(room.id, { topic: "Ideas" }) : deleteChannel(room.id)).rejects.toThrow(/permission/i);
  expect(prompt).toHaveBeenCalledOnce();
  expect(native.requestWithOptions).not.toHaveBeenCalled();
  expect(getChannel(room.id)?.topic).toBeUndefined();
});

test("a late save cannot overwrite a newer gateway update or change another channel", async () => {
  native.request.mockImplementationOnce(() => {
    emit("CHANNEL_UPDATE", { id: room.id, topic: "Latest" });
    return ok({ ...room, topic: "Old" });
  });
  await saveChannel(room.id, { topic: "Old" });
  expect(getChannel(room.id)?.topic).toBe("Latest");
  native.request.mockResolvedValueOnce(ok({ ...room, id: "102" }));
  await expect(saveChannel(room.id, { topic: "Other" })).rejects.toThrow();
  expect(getChannel("102")).toBeUndefined();
});
