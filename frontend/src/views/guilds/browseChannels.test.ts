import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { request } from "@/platform/mock";
import { G } from "@/platform/mock/fixtures/guilds";
import { userGuildSettingsFixture } from "@/platform/mock/fixtures/settings";
import { buildSnapshot } from "@/platform/mock/snapshot";
import { mockState } from "@/platform/mock/state";
import {
  ChannelFlags, emit, getChannel, getChannelTree, getChannelOverrides, getCurrentUserId, GuildFlags, isChannelOrParentOptedIn, isOptInEnabled, supportsChannelOptIn,
} from "@/stores";
import { Permissions } from "@/utils/permissions";
import { browsableChannel, browseGroups, setChannelListed, setShowAllChannels } from "./browseChannels";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: {}, proxied: (url: string) => url }));

const { id, ch } = G.lounge;
const search = (query: string) => browseGroups(id, getChannelTree(id), query);
const ids = (query: string) => search(query).flatMap((group) => group.channels.map((channel) => channel.id));

beforeEach(() => {
  service.request.mockReset().mockImplementation(request);
  mockState().guildSettings = userGuildSettingsFixture();
  emit("READY", buildSnapshot(mockState()));
});
afterEach(() => { emit("LOGOUT", {}); });

test("search includes collapsed and muted channels in sidebar order and matches topics and categories", () => {
  expect(ids("  #GENERAL ")).toEqual([ch.general, ch.vc_general, ch.oldgeneral]);
  expect(ids("one QUESTION")).toEqual([ch.help]);
  expect(ids("Text Channels")).toEqual([ch.general, ch.offtopic, ch.afterdark, ch.botspam]);
  expect(search("")[0].category).toBeNull();
});

test("denied channels never appear and a revoked result can no longer be opened", () => {
  expect(ids("")).not.toContain(ch.staff);
  expect(search("staff-only")).toEqual([]);
  expect(browsableChannel(G.cafe.id, ch.general)).toBeUndefined();
  const deny = [{ id, type: 0, allow: "0", deny: String(Permissions.VIEW_CHANNEL) }];
  emit("CHANNEL_UPDATE", { ...getChannel(ch.cat_info), permission_overwrites: deny });
  expect(search("Information")).toEqual([]);
  expect(search("announcements")[0].category).toBeNull();
  emit("CHANNEL_UPDATE", { ...getChannel(ch.announcements), permission_overwrites: deny });
  expect(browsableChannel(id, ch.announcements)).toBeUndefined();
  expect(search("release notes")).toEqual([]);
});

function configureList(flags: number = GuildFlags.OPT_IN_CHANNELS_ON) {
  const settings = mockState().guildSettings.find((entry) => entry.guild_id === id);
  assert.isDefined(settings);
  settings.flags = flags;
  for (const override of settings.channel_overrides) override.flags = override.channel_id === ch.botspam ? 512 : 0;
  emit("USER_GUILD_SETTINGS_UPDATE", settings);
  return settings;
}

test("first activation opts into visible text and voice channels together without selecting categories", async () => {
  const settings = configureList(GuildFlags.OPT_IN_CHANNELS_OFF | 2048);
  expect(isOptInEnabled(id)).toBe(false);
  await setShowAllChannels(id, false);
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(isOptInEnabled(id)).toBe(true);
  expect(settings.flags & 2048).toBe(2048);
  const overrides = getChannelOverrides(id);
  expect(overrides[ch.general].flags).toBe(4096);
  expect(overrides[ch.vc_general].flags).toBe(4096);
  expect(overrides[ch.botspam]).toMatchObject({ muted: true, flags: 4608 });
  expect(overrides[ch.cat_archive]).toMatchObject({ collapsed: true, flags: 0 });
  expect(overrides[ch.cat_text]).toBeUndefined();
  expect(overrides[ch.staff]).toBeUndefined();
});

test("first deselection in Browse Channels seeds visible siblings and enables filtering in one save", async () => {
  const settings = configureList(GuildFlags.OPT_IN_CHANNELS_OFF | 2048);
  await setChannelListed(id, ch.general, false);
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(isOptInEnabled(id)).toBe(true);
  expect(settings.flags & 2048).toBe(2048);
  const list = getChannelOverrides(id);
  expect(list[ch.general]).toBeUndefined();
  expect(list[ch.staff]).toBeUndefined();
  expect(list[ch.cat_text]).toBeUndefined();
  expect(list[ch.botspam]).toMatchObject({ muted: true, flags: 4608 });
  expect(list[ch.vc_general].flags).toBe(4096);
});

test("first category selection is atomic and failed opt-ins restore the unfiltered sidebar", async () => {
  configureList(GuildFlags.OPT_IN_CHANNELS_OFF);
  service.request.mockRejectedValueOnce(new Error("Offline"));
  await expect(setChannelListed(id, ch.cat_text, true)).rejects.toThrow("Offline");
  expect(isOptInEnabled(id)).toBe(false);
  expect(getChannelOverrides(id)[ch.general]).toBeUndefined();
  await setChannelListed(id, ch.cat_text, true);
  expect(getChannelOverrides(id)[ch.cat_text].flags).toBe(ChannelFlags.OPT_IN_ENABLED);
  await setShowAllChannels(id, true);
  await setChannelListed(id, ch.announcements, false);
  expect(isOptInEnabled(id)).toBe(true);
  expect(getChannelOverrides(id)[ch.announcements].flags).toBe(0);
  expect(getChannelOverrides(id)[ch.cat_text].flags).toBe(ChannelFlags.OPT_IN_ENABLED);
});
test("showing all then restoring a custom list retains only its previous selections", async () => {
  const settings = configureList();
  await setChannelListed(id, ch.general, true);
  const saved = structuredClone(settings.channel_overrides);
  await setShowAllChannels(id, true);
  expect(isOptInEnabled(id)).toBe(false);
  await setShowAllChannels(id, false);
  expect(isOptInEnabled(id)).toBe(true);
  expect(settings.channel_overrides).toEqual(saved);
});

test("completed onboarding keeps an empty list rather than adding every channel", async () => {
  const settings = configureList(GuildFlags.OPT_IN_CHANNELS_OFF);
  emit("GUILD_MEMBER_UPDATE", { guild_id: id, user_id: getCurrentUserId(), flags: 2 });
  const saved = structuredClone(settings.channel_overrides);
  await setShowAllChannels(id, false);
  expect(isOptInEnabled(id)).toBe(true);
  expect(settings.channel_overrides).toEqual(saved);
});

test("only community servers and staff accounts can customize channels", async () => {
  expect(supportsChannelOptIn(G.pixel.id)).toBe(false);
  await setShowAllChannels(G.pixel.id, isOptInEnabled(G.pixel.id));
  expect(service.request).not.toHaveBeenCalled();
  emit("USER_UPDATE", { id: getCurrentUserId(), public_flags: 1 });
  expect(supportsChannelOptIn(G.pixel.id)).toBe(true);
});

test("a failed first activation rolls back both the guild flag and seeded overrides", async () => {
  configureList(GuildFlags.OPT_IN_CHANNELS_OFF);
  service.request.mockRejectedValueOnce(new Error("Offline"));
  await expect(setShowAllChannels(id, false)).rejects.toThrow("Offline");
  expect(isOptInEnabled(id)).toBe(false);
  expect(getChannelOverrides(id)[ch.general]).toBeUndefined();
});

test("channel opt-in preserves notification flags, mutes and other overrides on the offline server", async () => {
  configureList(GuildFlags.OPT_IN_CHANNELS_OFF);
  await setChannelListed(id, ch.botspam, true);
  expect(service.request).not.toHaveBeenCalled();
  const settings = configureList();
  const original = structuredClone(settings);
  await setChannelListed(id, ch.botspam, true);
  expect(settings.channel_overrides.find((entry) => entry.channel_id === ch.botspam)).toMatchObject({ muted: true, flags: 4608 });
  const botspam = getChannel(ch.botspam);
  assert.isDefined(botspam);
  expect(isChannelOrParentOptedIn(botspam)).toBe(true);
  await setChannelListed(id, ch.botspam, false);
  expect(settings).toEqual(original);
});

test("explicitly deselecting a pinned channel also unpins it without resetting notifications", async () => {
  const settings = configureList();
  const muted = settings.channel_overrides.find((entry) => entry.channel_id === ch.botspam);
  assert.isDefined(muted);
  muted.flags = 512 | ChannelFlags.FAVORITED | ChannelFlags.OPT_IN_ENABLED;
  emit("USER_GUILD_SETTINGS_UPDATE", settings);
  await setChannelListed(id, ch.botspam, false);
  expect(getChannelOverrides(id)[ch.botspam]).toMatchObject({ flags: 512, muted: true });
});

test("category membership is inherited, inaccessible channels cannot be opted in, and failed saves roll back", async () => {
  configureList();
  await setChannelListed(id, ch.cat_text, true);
  await setChannelListed(id, ch.general, false);
  await setChannelListed(id, ch.staff, true);
  expect(service.request).toHaveBeenCalledTimes(1);
  const general = getChannel(ch.general);
  assert.isDefined(general);
  expect(isChannelOrParentOptedIn(general)).toBe(true);
  await setChannelListed(id, ch.cat_text, false);
  service.request.mockRejectedValueOnce(new Error("Offline"));
  await expect(setChannelListed(id, ch.botspam, true)).rejects.toThrow("Offline");
  expect(getChannelOverrides(id)[ch.botspam]).toMatchObject({ flags: 512, muted: true });
});
