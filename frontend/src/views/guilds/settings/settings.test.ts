import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Channel, Guild } from "@/discord/types";
import { request } from "@/platform/mock";
import { ME } from "@/platform/mock/fixtures/users";
import { createGuild } from "@/stores/actions/guilds";
import { saveGuildSettings } from "@/stores/actions/guildSettings";
import { emit } from "@/stores/dispatcher";
import { getGuild, getRole } from "@/stores/guild";
import { murmurhash3 } from "@/utils/murmurhash";
import { Permissions } from "@/utils/permissions";
import { visiblePermissionDraft } from "../permissionLabels";
import { validProfileName } from "@/stores/actions/serverProfileData";
import { guildSettingsTabs } from "./access";

vi.mock("@/platform/native", () => ({
  DiscordService: { request: (...args: Parameters<typeof request>) => request(...args) },
}));

test("a feature change drops stale role and overwrite choices without reviving them when it returns", () => {
  const base = Permissions.PIN_MESSAGES | Permissions.MANAGE_ROLES;
  const role = visiblePermissionDraft({ REQUEST_TO_SPEAK: false, VIEW_GUILD_ANALYTICS: true, PIN_MESSAGES: false }, base);
  const overwrite = visiblePermissionDraft({ REQUEST_TO_SPEAK: "neutral", MANAGE_ROLES: "deny" }, base);
  expect(visiblePermissionDraft(role, base | Permissions.VIEW_GUILD_ANALYTICS | Permissions.REQUEST_TO_SPEAK)).toEqual({ PIN_MESSAGES: false });
  expect(visiblePermissionDraft(overwrite, base | Permissions.REQUEST_TO_SPEAK)).toEqual({ MANAGE_ROLES: "deny" });
});

test("moderators only see the settings their permissions cover", () => {
  const tabs = (permissions: bigint) => guildSettingsTabs(permissions).map((page) => page.id);
  expect(tabs(Permissions.VIEW_CHANNEL)).toEqual([]);
  const shared = ["profile", "engagement", "boost-perks"];
  expect(tabs(Permissions.VIEW_AUDIT_LOG)).toEqual([...shared, "APP_DIRECTORY", "audit", "bans"]);
  expect(tabs(Permissions.BAN_MEMBERS)).toEqual([...shared, "members", "APP_DIRECTORY", "bans"]);
  expect(tabs(Permissions.MANAGE_ROLES)).toEqual([...shared, "members", "roles", "APP_DIRECTORY"]);
  expect(tabs(Permissions.MANAGE_NICKNAMES)).toEqual([...shared, "members", "APP_DIRECTORY"]);
  expect(tabs(Permissions.MANAGE_WEBHOOKS)).toEqual([...shared, "integrations", "APP_DIRECTORY"]);
  expect(guildSettingsTabs(Permissions.MANAGE_CHANNELS, { canUnlinkChannels: true }).map((page) => page.id)).toEqual([...shared, "integrations", "APP_DIRECTORY"]);
  expect(tabs(Permissions.MANAGE_CHANNELS)).toEqual([]);
  expect(tabs(Permissions.MODERATE_MEMBERS | Permissions.KICK_MEMBERS)).toEqual([]);
  expect(tabs(Permissions.MANAGE_GUILD)).not.toContain("roles");
  expect(tabs(Permissions.CREATE_GUILD_EXPRESSIONS)).toEqual([...shared, "emoji", "stickers", "soundboard", "APP_DIRECTORY"]);
  expect(tabs(Permissions.MANAGE_GUILD_EXPRESSIONS)).toEqual([...shared, "emoji", "stickers", "soundboard", "APP_DIRECTORY"]);
  expect(tabs(Permissions.USE_SOUNDBOARD | Permissions.USE_EXTERNAL_SOUNDS)).toEqual([]);
  expect(tabs(Permissions.USE_EXTERNAL_EMOJIS | Permissions.ADD_REACTIONS)).toEqual([]);
  expect(tabs(Permissions.MANAGE_GUILD)).toEqual(expect.arrayContaining(["profile", "tag", "access", "moderation", "automod"]));
  const community = guildSettingsTabs(Permissions.MANAGE_GUILD, { community: true }).map((tab) => tab.id);
  expect(community).toContain("safety");
  expect(community).not.toContain("automod");
  expect(community).not.toContain("moderation");
  expect(tabs(Permissions.MANAGE_GUILD)).not.toContain("discovery");
  expect(tabs(Permissions.MANAGE_GUILD)).toContain("community");
  expect(tabs(Permissions.VIEW_GUILD_ANALYTICS)).not.toContain("community");
  expect(guildSettingsTabs(Permissions.VIEW_GUILD_ANALYTICS, { community: true })).toContainEqual(expect.objectContaining({ id: "community" }));
  expect(guildSettingsTabs(Permissions.MANAGE_GUILD, { community: true, webPage: true })).toContainEqual(expect.objectContaining({ id: "discovery" }));
  expect(guildSettingsTabs(Permissions.MANAGE_CHANNELS, { community: true })).toEqual([]);
  const eligible = { community: true, welcome: true, linkedGame: true, webPage: true };
  const communityTabs = (mask: bigint) => guildSettingsTabs(mask, eligible).filter((page) => page.group === "community").map(({ id }) => id);
  expect(communityTabs(Permissions.VIEW_GUILD_ANALYTICS)).toEqual(["community", "analytics"]);
  expect(communityTabs(Permissions.MANAGE_GUILD)).toEqual(["community", "welcome", "discovery"]);
  expect(communityTabs(Permissions.MANAGE_GUILD | Permissions.MANAGE_ROLES)).toEqual(["community", "onboarding", "welcome", "discovery"]);
  expect(communityTabs(Permissions.MANAGE_ROLES)).toEqual([]);
  expect(community).not.toContain("welcome");
  expect(tabs(Permissions.VIEW_GUILD_ANALYTICS)).not.toContain("analytics");
  expect(tabs(Permissions.ADMINISTRATOR)).not.toContain("linked-game");
  expect(guildSettingsTabs(Permissions.ADMINISTRATOR, eligible)).toContainEqual(expect.objectContaining({ id: "linked-game" }));
  expect(guildSettingsTabs(Permissions.MANAGE_GUILD, eligible)).not.toContainEqual(expect.objectContaining({ id: "linked-game" }));
  const official = expect.objectContaining({ id: "official-messages" });
  expect(guildSettingsTabs(Permissions.MANAGE_GUILD)).not.toContainEqual(official);
  expect(guildSettingsTabs(Permissions.MANAGE_GUILD, { officialMessages: true })).toContainEqual(official);
  expect(guildSettingsTabs(Permissions.MANAGE_OFFICIAL_MESSAGES, { officialMessages: true })).not.toContainEqual(official);
});

test("server name boundaries count the original length but require at least two non-padding characters", () => {
  expect(validProfileName(" a ")).toBe(false);
  expect(validProfileName(" ab ")).toBe(true);
  expect(validProfileName("x".repeat(100))).toBe(true);
  expect(validProfileName("x".repeat(101))).toBe(false);
});

describe("server settings permissions", () => {
  let guild: Guild;
  beforeEach(async () => {
    emit("READY", { user: ME, guilds: [] });
    guild = await createGuild("Garden");
  });
  afterEach(() => {
    request("DELETE", `/guilds/${guild.id}`, null, null);
    emit("GUILD_DELETE", { id: guild.id });
  });

  test("the owner can update the profile without dropping role data", async () => {
    const icon = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    await saveGuildSettings(guild.id, { name: "Greenhouse", icon, default_message_notifications: 1 });
    expect(getGuild(guild.id)).toMatchObject({ name: "Greenhouse", icon: expect.stringMatching(/^[\da-f]{32}$/), default_message_notifications: 1 });
    expect(getRole(guild.id, guild.id)?.name).toBe("@everyone");
  });

  test("saves and clears an optional rules channel", async () => {
    const settings = { rules_channel_id: guild.system_channel_id };
    await saveGuildSettings(guild.id, settings);
    expect(getGuild(guild.id)).toMatchObject(settings);
    const clear = { rules_channel_id: null };
    await saveGuildSettings(guild.id, clear);
    expect(getGuild(guild.id)).toMatchObject(clear);
  });

  test("saving an official color requires current rollout, verification and Manage Server", async () => {
    const hash = murmurhash3("2026-03_guild_official_messages");
    const patch = { official_message_color: 0 };
    emit("GUILD_UPDATE", { id: guild.id, features: ["VERIFIED"] });
    await expect(saveGuildSettings(guild.id, patch)).rejects.toThrow(/permission/i);
    emit("READY", { user: ME, guilds: [guild], apex_experiments: { assignments: { 1: { [ME.id]: { assignments: [[hash, 1, 1]] } } } } });
    await expect(saveGuildSettings(guild.id, patch)).rejects.toThrow(/permission/i);
    emit("GUILD_UPDATE", { id: guild.id, features: ["VERIFIED"] });
    for (const official_message_color of [-1, 0x1000000, NaN, 1.5]) {
      await expect(saveGuildSettings(guild.id, { official_message_color })).rejects.toThrow(/highlight color/i);
    }
    await saveGuildSettings(guild.id, patch);
    expect(getGuild(guild.id)?.official_message_color).toBe(0);
    emit("GUILD_UPDATE", { id: guild.id, features: ["VERIFIED"], owner_id: "other", roles: [{ id: guild.id, permissions: String(Permissions.MANAGE_OFFICIAL_MESSAGES) }] });
    await expect(saveGuildSettings(guild.id, { official_message_color: 0xffffff })).rejects.toThrow(/permission/i);
  });

  test("a late official color response does not overwrite a newer guild update", async () => {
    const hash = murmurhash3("2026-03_guild_official_messages");
    emit("READY", { user: ME, guilds: [{ ...guild, features: ["VERIFIED"] }],
      apex_experiments: { assignments: { 1: { [ME.id]: { assignments: [[hash, 1, 1]] } } } } });
    const save = saveGuildSettings(guild.id, { official_message_color: 0xffffff });
    emit("GUILD_UPDATE", { id: guild.id, official_message_color: 12345 });
    await save;
    expect(getGuild(guild.id)?.official_message_color).toBe(12345);
  });

  test("requires Community for updates, protects mandatory settings and saves valid channels", async () => {
    const channels = { rules_channel_id: guild.system_channel_id, public_updates_channel_id: guild.system_channel_id };
    await expect(saveGuildSettings(guild.id, channels)).rejects.toThrow(/channel/i);
    emit("GUILD_UPDATE", { id: guild.id, features: ["COMMUNITY"] });
    for (const patch of [{ rules_channel_id: null }, { public_updates_channel_id: null }]) {
      await expect(saveGuildSettings(guild.id, patch)).rejects.toThrow(/channel/i);
    }
    await saveGuildSettings(guild.id, channels);
    expect(getGuild(guild.id)).toMatchObject(channels);
  });

  test("channels inherit category permissions unless the creator supplies overwrites", () => {
    const path = `/guilds/${guild.id}/channels`;
    const deny = [{ id: guild.id, type: 0, allow: "0", deny: String(Permissions.VIEW_CHANNEL) }];
    const category = request("POST", path, null, { name: "team", type: 4, permission_overwrites: deny }).body as Channel;
    const child = { name: "chat", type: 0, parent_id: category.id };
    expect(request("POST", path, null, child).body).toMatchObject({ ...child, permission_overwrites: deny });
    const privateChannel = { ...child, name: "private", permission_overwrites: [...deny, { id: ME.id, type: 1, allow: "1024", deny: "0" }] };
    expect(request("POST", path, null, privateChannel).body).toMatchObject(privateChannel);
    expect(request("POST", path, null, { ...child, name: "public", permission_overwrites: [] }).body).toMatchObject({ permission_overwrites: deny });
  });

  test("revoking Manage Server between edits blocks a later save", async () => {
    const role = { ...guild.roles[0], permissions: String(Permissions.MANAGE_GUILD | Permissions.VIEW_CHANNEL) };
    emit("GUILD_UPDATE", { id: guild.id, owner_id: "other", roles: [role] });
    await saveGuildSettings(guild.id, { name: "Orchard" });
    emit("GUILD_ROLE_UPDATE", { guild_id: guild.id, role: { ...role, permissions: String(Permissions.MANAGE_CHANNELS) } });
    await expect(saveGuildSettings(guild.id, { name: "Denied" })).rejects.toThrow(/permission/i);
    expect(getGuild(guild.id)?.name).toBe("Orchard");
  });

  test("MFA restrictions still apply to an owner", async () => {
    emit("USER_UPDATE", { id: ME.id, mfa_enabled: false });
    emit("GUILD_UPDATE", { id: guild.id, mfa_level: 1 });
    await expect(saveGuildSettings(guild.id, { description: "No MFA" })).rejects.toThrow(/permission/i);
  });

  test("refuses unavailable servers and inaccessible, deleted, voice or foreign channels", async () => {
    const role = { ...guild.roles[0], permissions: String(Permissions.MANAGE_GUILD | Permissions.VIEW_CHANNEL) };
    emit("GUILD_UPDATE", { id: guild.id, owner_id: "other", roles: [role] });
    emit("CHANNEL_CREATE", { id: "hidden", guild_id: guild.id, type: 0,
      permission_overwrites: [{ id: guild.id, type: 0, allow: "0", deny: String(Permissions.VIEW_CHANNEL) }] });
    emit("CHANNEL_CREATE", { id: "voice", guild_id: guild.id, type: 2 });
    emit("CHANNEL_CREATE", { id: "foreign", guild_id: "another", type: 0 });
    emit("GUILD_UPDATE", { id: guild.id, features: ["COMMUNITY"] });
    for (const id of ["hidden", "deleted", "voice", "foreign"]) {
      await expect(saveGuildSettings(guild.id, { system_channel_id: id })).rejects.toThrow(/channel/i);
      await expect(saveGuildSettings(guild.id, { rules_channel_id: id })).rejects.toThrow(/channel/i);
      await expect(saveGuildSettings(guild.id, { public_updates_channel_id: id })).rejects.toThrow(/channel/i);
    }
    emit("GUILD_DELETE", { id: guild.id, unavailable: true });
    await expect(saveGuildSettings(guild.id, { name: "Unavailable" })).rejects.toThrow(/permission/i);
  });

  test("failed requests leave the displayed name untouched", async () => {
    request("DELETE", `/guilds/${guild.id}`, null, null);
    await expect(saveGuildSettings(guild.id, { name: "Unavailable" })).rejects.toThrow(/unknown guild/i);
    expect(getGuild(guild.id)?.name).toBe("Garden");
  });
});
