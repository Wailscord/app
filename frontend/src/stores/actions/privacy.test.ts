import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "../dispatcher";
import { setting } from "../userSettings";
import { updateUserSettings } from "./misc";
import {
  friendSources, messagePermissions, restrictedServers, setFriendSource, setMessageDefault, setServerPermission, setSponsoredData, spamFilter,
} from "./privacy";
import { acceptSettingsPatch } from "./settingsTestServer";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/platform/native", () => ({ DiscordService: { updateUserSettings: save }, proxied: (url: string) => url }));

const guilds = [{ id: "100" }, { id: "200" }, { id: "300", unavailable: true }];
const user = { id: "1", username: "me" };

beforeEach(() => {
  save.mockImplementation(acceptSettingsPatch);
  emit("READY", { user, guilds, users: [{ id: "2", username: "guardian" }], user_settings: { privacy: {
    defaultGuildsRestricted: true, restrictedGuildIds: ["200"], messageRequestRestrictedGuildIds: ["100"],
    activityRestrictedGuildIds: ["300"], friendSourceFlags: 14,
  } } });
});

afterEach(() => {
  emit("LOGOUT", null);
  save.mockReset();
});

test("default-only DM changes override the old default without touching current servers", async () => {
  expect(messagePermissions(null).messages).toBe(false);
  await setMessageDefault("messages", true, false);
  expect(messagePermissions(null)).toMatchObject({ messages: true, requests: true });
  expect(messagePermissions("200")).toMatchObject({ messages: false, requests: false });
  await setMessageDefault("requests", false, false);
  await setServerPermission("200", "messages", true);
  expect(messagePermissions(null).requests).toBe(false);
  expect(messagePermissions("200").requests).toBe(true);
  expect(messagePermissions("100").requests).toBe(false);
});

test("applying to all includes temporarily unavailable servers and keeps independent restrictions", async () => {
  await setMessageDefault("messages", true, true);
  await setMessageDefault("requests", false, true);
  expect(restrictedServers("requests").toSorted()).toEqual(["100", "200", "300"]);
  await setMessageDefault("messages", false, true);
  expect(restrictedServers("messages").toSorted()).toEqual(["100", "200", "300"]);
  await expect(setServerPermission("100", "requests", true)).rejects.toThrow();
  await setMessageDefault("messages", true, true);
  expect(restrictedServers("messages")).toEqual([]);
  expect(messagePermissions("100").requests).toBe(false);
  await setMessageDefault("requests", true, true);
  expect(messagePermissions("100").requests).toBe(true);
  expect(restrictedServers("activity")).toEqual(["300"]);
});

test("edits prune departed servers only after the remaining memberships are known", async () => {
  emit("GUILD_DELETE", { id: "200" });
  await setServerPermission("100", "messages", false);
  expect(restrictedServers("messages").toSorted()).toEqual(["100", "200"]);
  emit("GUILD_CREATE", { id: "300" });
  await setServerPermission("300", "messages", false);
  expect(restrictedServers("messages").toSorted()).toEqual(["100", "300"]);
});

test("two queued exceptions and a change to another privacy field preserve the server's last reply", async () => {
  save.mockImplementationOnce(async () => ({ settings: { privacy: {
    activityRestrictedGuildIds: ["300", "100"], activityJoiningRestrictedGuildIds: ["200"],
  } } }));
  await Promise.all([
    setServerPermission("100", "activity", false), setServerPermission("200", "activity", false),
    setServerPermission("100", "joining", false), updateUserSettings({ privacy: { hideFriendRequestNotes: true } }),
  ]);
  expect(restrictedServers("activity").toSorted()).toEqual(["100", "200", "300"]);
  expect(restrictedServers("joining").toSorted()).toEqual(["100", "200"]);
  expect(setting("privacy", "hideFriendRequestNotes")).toBe(true);
});

test("a failed edit and a server left while waiting cannot enter later updates", async () => {
  save.mockRejectedValueOnce(new Error("offline"));
  const failed = setServerPermission("200", "messages", true);
  const left = setServerPermission("100", "messages", false);
  const other = setServerPermission("200", "activity", false);
  emit("GUILD_DELETE", { id: "100" });
  await expect(failed).rejects.toThrow("offline");
  await expect(left).rejects.toThrow("no longer available");
  await other;
  expect(restrictedServers("messages")).toEqual(["200"]);
  expect(restrictedServers("activity").toSorted()).toEqual(["200", "300"]);
});

test("removing either mutual source disables Everyone and queued changes preserve the other selection", async () => {
  await setFriendSource("friends", false);
  expect(friendSources()).toBe(4);
  await Promise.all([setFriendSource("friends", true), setFriendSource("servers", false)]);
  expect(friendSources()).toBe(2);
  await setFriendSource("everyone", true);
  expect(friendSources()).toBe(14);
  await setFriendSource("everyone", false);
  expect(friendSources()).toBe(6);
  await Promise.all([setFriendSource("friends", false), setFriendSource("servers", false)]);
  expect(friendSources()).toBe(0);
});

test("guardian settings lock defaults and friend sources but allow individual server choices", async () => {
  emit("USER_UPDATE", { id: user.id, linked_users: [{ user_id: "2", link_type: 1, link_status: 2 }] });
  expect(messagePermissions(null)).toMatchObject({ locked: true, messages: false, requests: true });
  await expect(setMessageDefault("messages", true, true)).rejects.toThrow();
  await expect(setFriendSource("everyone", true)).rejects.toThrow();
  expect(save).not.toHaveBeenCalled();
  await setServerPermission("200", "messages", true);
  expect(messagePermissions("200").messages).toBe(true);
});

test("a guardian joining while saves are queued locks only the managed changes", async () => {
  const pending = setServerPermission("200", "messages", true);
  const messages = setMessageDefault("messages", true, true);
  const friends = setFriendSource("friends", false);
  const ads = setSponsoredData("dropsOptedOut", false);
  const notes = updateUserSettings({ privacy: { hideFriendRequestNotes: true } });
  emit("CURRENT_USER_UPDATE", { user: { id: user.id, linked_users: [{ user_id: "2", link_type: 1, link_status: 2 }] } });
  await Promise.all([pending, expect(messages).rejects.toThrow(/guardian/), expect(friends).rejects.toThrow(/guardian/),
    expect(ads).rejects.toMatchObject({ name: "AbortError" }), notes]);
  expect(save).toHaveBeenCalledTimes(2);
  expect(messagePermissions("200").messages).toBe(true);
  expect(messagePermissions(null).messages).toBe(false);
  expect(friendSources()).toBe(14);
  expect(setting("privacy", "hideFriendRequestNotes")).toBe(true);
});

test("third-party personalization follows accepted activity opt-out and independent regional restrictions", async () => {
  await setSponsoredData("quests3pDataOptedOut", false);
  expect(setting("privacy", "quests3pDataOptedOut")).toBe(true);
  const optOut = setSponsoredData("dropsOptedOut", false);
  const thirdParty = setSponsoredData("quests3pDataOptedOut", true);
  await optOut;
  await expect(thirdParty).rejects.toMatchObject({ name: "AbortError" });
  expect(setting("privacy", "quests3pDataOptedOut")).toBe(true);
  await setSponsoredData("dropsOptedOut", true);
  await setSponsoredData("quests3pDataOptedOut", true);
  expect(setting("privacy", "quests3pDataOptedOut")).toBe(false);
  emit("READY", { guilds, user, ad_personalization_toggles_disabled: true });
  await expect(setSponsoredData("dropsOptedOut", false)).rejects.toMatchObject({ name: "AbortError" });
  await expect(setSponsoredData("quests3pDataOptedOut", false)).rejects.toMatchObject({ name: "AbortError" });
  expect(messagePermissions(null).locked).toBe(false);
  expect(save).toHaveBeenCalledTimes(4);
});

test("regional teen defaults and age checks prevent disabling message requests", async () => {
  const regional_feature_config = { teen_by_default_settings: 20, age_gated_features: 4 };
  emit("READY", { guilds, user: { ...user, nsfw_allowed: false, age_verification_status: 2 }, regional_feature_config });
  expect(messagePermissions("100")).toMatchObject({ forced: true, requests: true });
  expect(spamFilter()).toBe("FRIENDS_AND_NON_FRIENDS");
  await expect(setServerPermission("100", "requests", false)).rejects.toThrow();
  emit("USER_UPDATE", { id: user.id, age_verification_status: 1 });
  expect(messagePermissions(null)).toMatchObject({ forced: false, confirmAge: true });
  await expect(setMessageDefault("requests", false, true)).rejects.toThrow();
  expect(save).not.toHaveBeenCalled();
  emit("USER_UPDATE", { id: user.id, age_verification_status: 3 });
  await setMessageDefault("requests", false, true);
  expect(messagePermissions("100").requests).toBe(false);
});

test("an explicit spam filter supersedes the old numeric preference", async () => {
  emit("READY", { user, guilds, user_settings: { textAndImages: { dmSpamFilter: 0, dmSpamFilterV2: "DEFAULT_UNSET" } } });
  expect(spamFilter()).toBe("DISABLED");
  await updateUserSettings({ textAndImages: { dmSpamFilterV2: "NON_FRIENDS" } });
  expect(spamFilter()).toBe("NON_FRIENDS");
});
