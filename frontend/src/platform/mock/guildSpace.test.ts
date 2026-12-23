import { beforeEach, expect, test } from "vitest";
import { ChannelType, type Channel } from "@/discord/types";
import { Permissions } from "@/utils/permissions";
import { selectedActivityRoles } from "@/views/guildSpace/widgets/model";
import type { GuildSpace } from "@/discord/guildSpace";
import { request, mockTransport } from "./index";
import { G, GUILDS } from "./fixtures/guilds";
import { ME } from "./fixtures/users";
import { createState, mockState } from "./state";
import { media } from "./media";

beforeEach(() => Object.assign(mockState(), createState()));
function ownedGuild() {
  const guild = GUILDS.find((guild) => guild.properties.owner_id === ME.id && (guild.properties.premium_subscription_count ?? 0) === 0);
  if (!guild) throw new Error("Missing owned unboosted guild fixture");
  return guild;
}
const textWidget = (text: string, image?: string | null) => ({ type: "image_text", position: { column: 0, order: 0 }, config: { type: "image_text", title: "News", text, ...(image !== undefined ? { image } : {}) } });
const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6E0MAAAAASUVORK5CYII=";

test("a missing admin Hub saves a real hidden channel, publishes, and retains content when disabled", () => {
  const guild = ownedGuild();
  const path = `/guilds/${guild.id}/space`;
  expect(request("GET", path, null, null).status).toBe(404);
  const saved = request("PUT", path, null, { header: {}, widgets: [textWidget("Hello, server.")] });
  expect(saved.status).toBe(200);
  const space = saved.body as GuildSpace;
  expect(space.widgets[0]).toMatchObject({ type: "image_text", config: { text: "Hello, server." } });
  expect(mockState().channels.get(space.channel_id ?? "")).toMatchObject({ guild_id: guild.id, type: ChannelType.GUILD_SPACE });
  expect(request("PATCH", `${path}/settings`, null, { enabled: true, publish_status: 1 }).body).toMatchObject({ enabled: true, publish_status: 1 });
  expect(request("PATCH", `${path}/settings`, null, { enabled: false }).body).toMatchObject({ enabled: false, publish_status: 0 });
  request("PATCH", `${path}/settings`, null, { enabled: true });
  expect(request("GET", path, null, null).body).toEqual(space);
});

test("Whiteboard bulk role edits persist and preserve unrelated member permissions", () => {
  const guild = ownedGuild();
  const space = request("PUT", `/guilds/${guild.id}/space`, null, { header: {}, widgets: [] }).body as GuildSpace;
  const channel = mockState().channels.get(space.channel_id ?? "");
  const staff = guild.roles.find((role) => role.name === "Staff");
  if (!channel || !staff) throw new Error("Missing Whiteboard role fixture");
  const unrelated = { id: ME.id, type: 1 as const, allow: String(Permissions.VIEW_CHANNEL), deny: "0" };
  channel.permission_overwrites = [unrelated];
  const permission_overwrites = [
    unrelated,
    { id: guild.id, type: 0, allow: "0", deny: String(Permissions.USE_EMBEDDED_ACTIVITIES) },
    { id: staff.id, type: 0, allow: String(Permissions.USE_EMBEDDED_ACTIVITIES), deny: "0" },
  ];
  const response = request("PATCH", `/channels/${channel.id}`, null, { permission_overwrites });
  expect(response.status).toBe(200);
  const saved = response.body as Channel;
  expect(saved.permission_overwrites).toContainEqual(unrelated);
  expect(selectedActivityRoles(saved.permission_overwrites ?? [], guild.id)).toEqual([staff.id]);
  expect((request("GET", `/channels/${channel.id}`, null, null).body as Channel).permission_overwrites).toEqual(permission_overwrites);
});

test.each([
  { id: "999999999999999999", type: 0, allow: "0", deny: "0" },
  { id: ME.id, type: 1, allow: "not-a-bitfield", deny: "0" },
])("invalid bulk role edits cannot partially change a channel or its other fields (%j)", (invalid) => {
  const guild = ownedGuild();
  const space = request("PUT", `/guilds/${guild.id}/space`, null, { header: {}, widgets: [] }).body as GuildSpace;
  const channel = mockState().channels.get(space.channel_id ?? "");
  if (!channel) throw new Error("Missing Whiteboard channel");
  const before = structuredClone(channel);
  expect(request("PATCH", `/channels/${channel.id}`, null, { name: "Must not change", permission_overwrites: [invalid] }).status).toBeGreaterThanOrEqual(400);
  expect(mockState().channels.get(channel.id)).toEqual(before);
});

test("viewing a Hub does not authorize replacing its Whiteboard permissions", () => {
  const space = request("GET", `/guilds/${G.lounge.id}/space`, null, null).body as GuildSpace;
  const channel = mockState().channels.get(space.channel_id ?? "");
  if (!channel) throw new Error("Missing member-visible Whiteboard");
  const before = structuredClone(channel.permission_overwrites);
  expect(request("PATCH", `/channels/${channel.id}`, null, { permission_overwrites: [] }).status).toBe(403);
  expect(channel.permission_overwrites).toEqual(before);
});

test("a rejected later widget cannot delete an existing image or partially commit Hub content", () => {
  const guild = ownedGuild();
  const path = `/guilds/${guild.id}/space`;
  const original = request("PUT", path, null, { header: {}, widgets: [textWidget("Before", pixel)] }).body as GuildSpace;
  const widget = original.widgets[0];
  const url = new URL(`https://cdn.discordapp.com/guild-space/${guild.id}/image-text-widget/${widget.id}/${widget.config.image_hash}.webp`);
  expect(media(url)).toBe(pixel);
  const next = { ...textWidget("After", null), id: widget.id };
  const duplicate = { type: "leaderboard", position: { column: 1, order: 0 }, config: { type: "leaderboard" } };
  expect(request("PUT", path, null, { header: {}, widgets: [next, duplicate, { ...duplicate, position: { column: 1, order: 1 } }] }).status).toBe(400);
  expect(request("GET", path, null, null).body).toEqual(original);
  expect(media(url)).toBe(pixel);
  const saved = request("PUT", path, null, { header: {}, widgets: [next] }).body as GuildSpace;
  expect(saved.widgets[0].config).toMatchObject({ text: "After", image_hash: null });
});

test("a regular published-Hub viewer cannot mutate layouts, catalog settings or publication", () => {
  const path = `/guilds/${G.lounge.id}/space`;
  const original = request("GET", path, null, null);
  expect(original.status).toBe(200);
  expect(request("PUT", path, null, { header: {}, widgets: [] }).status).toBe(403);
  expect(request("GET", `${path}/widgets/catalog`, null, null).status).toBe(403);
  expect(request("PATCH", `${path}/settings`, null, { enabled: false }).status).toBe(403);
  expect(request("GET", path, null, null)).toEqual(original);
});

test.each(["OpenEmbeddedActivity", "CloseEmbeddedActivity", "WaitEmbeddedActivityEnd", "VerifyEmbeddedActivityToken", "RefreshBoardTicket", "ReadEmbeddedActivityQuest", "UploadEmbeddedActivityImage",
  "ReadEmbeddedActivityStore", "EmbeddedActivityReceipt", "PreviewEmbeddedActivityMoment", "SendEmbeddedActivityMoment", "CloseEmbeddedActivityMoment", "SetEmbeddedActivity"])("offline %s never fabricates activity authorization or a successful write", async (method) => {
  await expect(mockTransport.call("DiscordService", method, [ME.id, "application", "opaque-test-value"])).resolves.toMatchObject({ status: 403 });
});

test.each(["CheckEmbeddedActivityPurchase", "SubscribeBoardGrants", "NextBoardGrant", "CheckMainActivityPurchase", "CompleteMainActivityPurchase"])(
  "offline %s rejects direct bridge results rather than returning an apparent approval", async (method) => {
    const service = method.includes("MainActivity") ? "AppService" : "DiscordService";
    await expect(mockTransport.call(service, method, [ME.id, "frame"])).rejects.toThrow(/live authorized session/);
  });
