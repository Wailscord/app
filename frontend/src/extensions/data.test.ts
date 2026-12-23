import { afterEach, expect, test } from "vitest";
import { G } from "@/platform/mock/fixtures/guilds";
import { ME } from "@/platform/mock/fixtures/users";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { mockState } from "@/platform/mock/state";
import { emit } from "@/stores";
import { Permissions } from "@/utils/permissions";
import { discordData } from "./data";

afterEach(() => emit("LOGOUT", null));

test("extensions see only what the user can see", () => {
  emit("READY", buildSnapshot(mockState()));
  const { id, ch } = G.lounge;
  const login = discordData.getLogin();
  expect(login).toBeDefined();
  expect(discordData.getCurrentUser()?.id).toBe(ME.id);
  expect(discordData.canViewChannel(ch.general)).toBe(true);
  expect(discordData.canReadHistory(ch.general)).toBe(true);
  expect(discordData.hasPermission(Permissions.VIEW_CHANNEL, ch.general)).toBe(true);
  const category = discordData.getGuildChannels(id).find((channel) => channel.type === 4);
  expect(category && discordData.canViewChannel(category.id)).toBe(true);

  const channel = discordData.getChannel(ch.general);
  emit("CHANNEL_UPDATE", { ...channel, permission_overwrites: [{ id: ME.id, type: 1, allow: "0", deny: String(Permissions.READ_MESSAGE_HISTORY) }] });
  const readable = discordData.canReadHistory(ch.general);
  emit("CHANNEL_UPDATE", { ...channel, permission_overwrites: [{ id: ME.id, type: 1, allow: "0", deny: String(Permissions.VIEW_CHANNEL) }] });
  expect([readable, discordData.canViewChannel(ch.general)]).toEqual([
    discordData.hasPermission(Permissions.ADMINISTRATOR, id), discordData.hasPermission(Permissions.ADMINISTRATOR, id),
  ]);

  emit("GUILD_DELETE", { id, unavailable: true });
  expect(discordData.canViewGuild(id)).toBe(false);
  expect(discordData.canDownload(ch.general)).toBe(false);
  for (const unknown of ["1", ""]) {
    expect(discordData.canViewChannel(unknown)).toBe(false);
    expect(discordData.hasPermission(Permissions.VIEW_CHANNEL, unknown)).toBe(false);
  }
  emit("LOGOUT", null);
  expect(discordData.getLogin()).toBeUndefined();
});

test("members of a channel are those who can see it, and only the people of a DM", () => {
  emit("READY", buildSnapshot(mockState()));
  const { id, ch } = G.lounge;
  const seen = discordData.getChannelMembers(ch.general).map((user) => user.id);
  const outsider = seen.find((user) => user !== ME.id && user !== discordData.getGuild(id)?.owner_id && !discordData.getMember(id, user)?.roles.length);
  expect(outsider).toBeDefined();
  const channel = discordData.getChannel(ch.general);
  emit("CHANNEL_UPDATE", { ...channel, permission_overwrites: [{ id: outsider, type: 1, allow: "0", deny: String(Permissions.VIEW_CHANNEL) }] });
  const left = discordData.getChannelMembers(ch.general).map((user) => user.id);
  expect(left).not.toContain(outsider);
  expect(left).toContain(ME.id);

  const dm = discordData.getPrivateChannels().find((item) => item.type === 1);
  const people = [...dm?.recipient_ids ?? dm?.recipients?.map((user) => user.id) ?? [], ME.id];
  expect(discordData.getChannelMembers(dm?.id ?? "").map((user) => user.id)).toEqual(people);
  expect(discordData.getChannelMembers("1")).toEqual([]);
});
