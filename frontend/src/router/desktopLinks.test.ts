import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { useContributions } from "@/extensions/registry";
import { appDestination, destination } from "@/markdown/links";
import { resolveSettingsSection } from "./settings";
import { openDestination } from "@/markdown/openContentLink";
import { AppService } from "@/platform/native";
import { emit } from "@/stores/dispatcher";
import { useChangelog } from "@/stores/changelog";
import { closeMainActivity, useMainActivityStore } from "@/stores/actions/mainActivity";
import { Permissions } from "@/utils/permissions";
import { closeSettings, useSettingsModal } from "@/views/settings/store";
import { useUIState } from "@/views/uiState";
import { startDesktopLinks } from "./desktopLinks";
import { getPath, getRoute, navigate, onRouteChange, openNotification } from "./index";

vi.mock("@wailsio/runtime", () => ({ Browser: {}, Window: {} }));
vi.mock("@/platform/native", () => ({
  isMock: true,
  AppService: { setLocation: vi.fn(async () => undefined), takeDesktopLink: vi.fn(async () => "") },
  NativeEvents: { onDesktopLink: (fn: () => void) => {
    events.addEventListener("launch", fn);
    return () => events.removeEventListener("launch", fn);
  } },
  DiscordService: {},
  proxied: (url: string) => url,
}));

const activate = vi.hoisted(() => vi.fn(async (_id: string, _profile: boolean) => undefined));
vi.mock("@/stores/sdkTools", () => ({ activateSDKTools: activate }));

const events = new EventTarget();
beforeEach(() => {
  emit("READY", { user: { id: "1" }, guilds: [{ id: "10", roles: [{ id: "10", permissions: "66560" }],
    features: ["CREATOR_MONETIZABLE", "PRODUCTS_AVAILABLE_FOR_PURCHASE"],
    channels: [{ id: "11", type: 0 }, { id: "12", type: 0 }],
    threads: [{ id: "13", type: 11, parent_id: "11" }] }], private_channels: [{ id: "20", type: 1 }] });
  navigate("/shop");
});

afterEach(() => {
  emit("LOGOUT", null);
  closeSettings();
  vi.resetAllMocks();
});

test.each([["friends", "online"], ["pendingFriends", "pending"], ["addFriends", "add"]])(
  "a %s shortcut targets only that tab, including while already on the Friends screen", async (feature, tab) => {
    navigate("/channels/@me");
    const link = destination(`discord://-/feature/${feature}?recipientId=20#send`);
    await openDestination(link, "1");
    expect(getPath()).toBe("/channels/@me");
    expect(useUIState.getState().requestedFriendsTab).toBe(tab);
    emit("LOGOUT", null);
    expect(useUIState.getState().requestedFriendsTab).toBeNull();
  },
);

test.each([
  ["sessionManagement", "sessions"], ["connections", "connections"], ["account-standing", "account/account-standing"],
  ["authorized-apps", "authorized-apps"], ["editProfile", "profile-customization"], ["connected-games", "content-and-social/connected-games"],
  ["boost-settings", "guild-boosting"],
])("a %s shortcut only opens the requested settings panel", async (name, requested) => {
  const link = destination(`https://discord.com/feature/${name}?provider=spotify&code=private#submit`);
  await openDestination(link, "1");
  expect(useSettingsModal.getState().requested).toBe(requested);
  expect(getPath()).toBe("/shop");
});

test.each([
  ["/feature/boost/10?powerupId=99", "/channels/10/boosts"], ["/feature/boost/99", "/channels/@me"],
  ["/feature/store?skuId=10#purchase", "/store"], ["/feature/family-center", "/family-center"],
  ["/feature/messageRequests", "/message-requests"], ["/member-verification/99?code=private", "/channels/@me"],
  ["/feature/open-shop?tab=orbs&recipient=99#itemSkuId=10", "/shop?tab=orbs"],
  ["/feature/open-shop/10?tab=profile-frames", "/shop?tab=profile-frames"],
  ["/feature/open-shop?tab=orbs&tab=bundles", "/shop"], ["/feature/open-shop?tab=orbs%26buy", "/shop"],
])("the %s shortcut discards untrusted selectors and respects current membership", async (path, expected) => {
  const target = destination(`https://discord.com${path}`);
  expect(target).toEqual(appDestination(path));
  await openDestination(target, "1");
  expect(getPath()).toBe(expected);
});

test.each([
  "/feature/constructor", "/feature/boost", "/feature/boost/0", "/feature/boost/01", "/feature/boost/18446744073709551616",
  "/feature/gift/10/buy", "/feature/../feature/gift", "/member-verification/10/secret", "/member-verification-for-hub/10/x/y",
  "/member-verification-for-hub/10/a%2Fb", "/member-verification-for-hub/10/" + "x".repeat(129),
  "/member-verification-for-hub/0", "/member-verification-for-hub/10//", "/member-verification-for-hub/10/../42",
])("an ambiguous or unsafe shortcut %s cannot launch a command", (path) => {
  for (const prefix of ["https://discord.com", "discord://-"]) expect(destination(prefix + path)).toBeUndefined();
});

test("school invites are single-use overlays, not a joined server, a history entry or a persisted code", async () => {
  const modals = () => useContributions.getState().modals;
  const before = modals().length;
  const target = destination("https://discord.com/member-verification-for-hub/10/first?email=private");
  expect(target).toEqual({ kind: "studentHub", guildId: "10", code: "first" });
  await openDestination(target, "2");
  expect(getPath()).toBe("/shop");
  await openDestination(target, "1");
  expect(getPath()).toBe("/channels/@me");
  expect(AppService.setLocation).toHaveBeenLastCalledWith("/channels/@me");
  await openDestination(appDestination("/member-verification-for-hub/10/second"), "1");
  expect(modals()).toHaveLength(before + 1);
  emit("INVITE_DELETE", { code: "first" });
  expect(modals()).toHaveLength(before + 1);
  emit("INVITE_DELETE", { code: "second" });
  expect(modals()).toHaveLength(before);
  await openDestination(target, "1");
  navigate("/channels/10/11");
  expect(modals()).toHaveLength(before);
  await openDestination(target, "1");
  emit("AUTH_SESSION_CHANGE", {});
  expect(modals()).toHaveLength(before);
});

test("a delayed school shortcut cannot cross a credential change", async () => {
  vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce("/member-verification-for-hub/10/private");
  const count = useContributions.getState().modals.length;
  const stop = startDesktopLinks();
  try {
    emit("AUTH_SESSION_CHANGE", {});
    await vi.dynamicImportSettled();
    expect(getPath()).toBe("/shop");
    expect(useContributions.getState().modals).toHaveLength(count);
  } finally { stop(); }
});

test("a conversation link focuses once, without saving its id to tabs or the native location", async () => {
  const path = "/channels/10/11/15";
  const link = destination(`https://discord.com${path}?conversation_id=27&token=secret#reply`);
  expect(link).toEqual({ kind: "channel", guildId: "10", channelId: "11", messageId: "15", conversationId: "27" });
  await openDestination(link, "1");
  expect(getRoute()).toMatchObject({ name: "channel", messageId: "15", conversationId: "27" });
  expect(getPath()).toBe(path);
  expect(AppService.setLocation).toHaveBeenLastCalledWith(path);
  vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce(`${path}?conversation_id=31`);
  const stop = startDesktopLinks();
  try {
    await vi.waitFor(() => expect(getRoute()).toMatchObject({ conversationId: "31" }));
    expect(getPath()).toBe(path);
    navigate(path);
    expect(getRoute()).not.toHaveProperty("conversationId");
  } finally { stop(); }
});

test.each(["", "0", "03", "4%2F5", "abc", "27&conversation_id=27", "27&summaryId=x", "18446744073709551616"])(
  "discard unsafe conversation selector %s but retain the message", (id) => {
    const path = `/channels/10/11/15?conversation_id=${id}`;
    expect(destination(`https://discord.com${path}`)).toEqual({ kind: "channel", guildId: "10", channelId: "11", messageId: "15" });
    navigate(path);
    expect(getPath()).toBe("/channels/10/11/15");
    expect(getRoute()).not.toHaveProperty("conversationId");
  },
);

test("only readable guild message links may open a conversation", async () => {
  for (const path of ["/channels/@me/20/15", "/channels/10/11", "/channels/10/11/threads/13/15"]) {
    expect(destination(`https://discord.com${path}?conversation_id=42`)).not.toHaveProperty("conversationId");
  }
  emit("CHANNEL_UPDATE", { id: "11", guild_id: "10", permission_overwrites: [{ id: "10", type: 0, allow: "0", deny: "65536" }] });
  await openDestination(appDestination("/channels/10/11/15?conversation_id=42"), "1");
  expect(getPath()).toBe("/channels/10/11");
  expect(getRoute()).not.toHaveProperty("conversationId");
});

test("a summary selector reaches chat once, never the saved channel location", async () => {
  const path = "/channels/10/11/15";
  const link = destination(`https://discord.com${path}?summaryId=abc-5_def&token=secret`);
  expect(link).toEqual({ kind: "channel", guildId: "10", channelId: "11", messageId: "15", summaryId: "abc-5_def" });
  await openDestination(link, "1");
  expect(getPath()).toBe(path);
  expect(getRoute()).toMatchObject({ name: "channel", summaryId: "abc-5_def" });
  expect(AppService.setLocation).toHaveBeenLastCalledWith(path);
  vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce(`${path}?summaryId=second`);
  const stop = startDesktopLinks();
  try {
    await vi.waitFor(() => expect(getRoute()).toMatchObject({ name: "channel", summaryId: "second" }));
    expect(getPath()).toBe(path);
    navigate(path);
    expect(getRoute()).not.toHaveProperty("summaryId");
  } finally { stop(); }
});

test.each(["", "a%2Fb", "a%3Fb", ".", "x&summaryId=y", "x".repeat(129)])("ignore unsafe summary selector %s without losing the message", (id) => {
  expect(destination(`https://discord.com/channels/10/11/15?summaryId=${id}`))
    .toEqual({ kind: "channel", guildId: "10", channelId: "11", messageId: "15" });
});

test("summary selectors cannot change the meaning of DMs, split threads or channels without readable history", async () => {
  expect(destination("https://discord.com/channels/@me/20?summaryId=42")).not.toHaveProperty("summaryId");
  expect(destination("https://discord.com/channels/10/11/threads/13?summaryId=42")).not.toHaveProperty("summaryId");
  emit("CHANNEL_UPDATE", { id: "11", guild_id: "10", permission_overwrites: [{ id: "10", type: 0, allow: "0", deny: "65536" }] });
  await openDestination(appDestination("/channels/10/11/15?summaryId=42"), "1");
  expect(getPath()).toBe("/channels/10/11");
  expect(getRoute()).not.toHaveProperty("summaryId");
});

test("a second launch while the first read is pending leaves the latest conversation selected", async () => {
  let finish!: (path: string) => void;
  const first = new Promise<string>((resolve) => { finish = resolve; });
  vi.mocked(AppService.takeDesktopLink).mockReturnValueOnce(first).mockResolvedValueOnce("/channels/@me/20/300");
  const paths: string[] = [];
  const off = onRouteChange((_, path) => paths.push(path));
  const stop = startDesktopLinks();
  try {
    events.dispatchEvent(new Event("launch"));
    finish("/channels/10/11/threads/13");
    await vi.waitFor(() => expect(paths).toEqual(["/channels/10/11/threads/13", "/channels/@me/20/300"]));
  } finally {
    stop();
    off();
  }
});

test.each([
  ["/shop?tab=orbs"], ["/store?section=orbs"], ["/store?perk=nitroOrbsRewards"], ["/quest-home?quest_id=10#20"],
  ["/shop#itemSkuId=10"], ["/shop?tab=avatar-decorations#itemSkuId=20"],
  ["/shop/collection/21?applicationId=3#buy", "/shop/collection/21"], ["/store/skus/22/reward?section=orbs", "/store"],
  ["/channels/10/shop"], ["/channels/10/shop/42?checkout=1#buy", "/channels/10/shop/42"], ["/channels/99/shop", "/channels/@me"],
  ["/channels/10/role-subscriptions?plan_id=22#buy", "/channels/10/role-subscriptions"], ["/channels/99/role-subscriptions", "/channels/@me"],
  ["/channels/10/boosts?powerupSkuId=22#buy", "/channels/10/boosts"], ["/channels/99/boosts", "/channels/@me"],
  ["/discovery"], ["/discovery/servers"], ["/discovery/servers?game=22"], ["/icymi", "/channels/@me"],
  ["/discovery/games", "/discovery/servers"],
  ["/application-directory/search?category_id=0", "/discovery/applications/categories/0"],
  ["/application-directory/42/premium", "/discovery/applications/42/store"],
  ["/application-directory/42/general?start_application_install=true", "/discovery/applications/42"],
  ["/discovery/applications/search?q=a%26b&page=3&launch=1", "/discovery/applications/search?q=a%26b&page=3"],
  ["/discovery/quests?quest_id=10#20", "/quest-home?quest_id=10#20"],
])("native launch %s routes to the requested page", async (path, target = path) => {
  vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce(path);
  const stop = startDesktopLinks();
  try {
    await vi.waitFor(() => expect(getPath()).toBe(target));
  } finally { stop(); }
});

test.each([["guide/11", "@home"], ["@home", "@home"], ["customize/31", "customize-community"], ["channel-browser", "channel-browser"]])(
  "native community launch %s selects a guild page rather than a message", async (target, page) => {
    emit("GUILD_UPDATE", { id: "10", features: ["COMMUNITY", "GUILD_ONBOARDING", "GUILD_SERVER_GUIDE", "GUILD_ONBOARDING_HAS_PROMPTS"] });
    emit("CHANNEL_UPDATE", { id: "11", guild_id: "10", flags: 128 });
    vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce(`/channels/10/${target}?token=private#apply`);
    const stop = startDesktopLinks();
    try {
      await vi.waitFor(() => expect(getPath()).toBe(`/channels/10/${page}`));
      expect(getRoute()).toMatchObject({ name: "community", guildId: "10", page });
    } finally { stop(); }
  },
);
test("only the latest Library action reaches the page, with no executable or branch arguments", async () => {
  vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce("/library/1/test-mode")
    .mockResolvedValueOnce("/library/42/launch?branch_id=7&command=untrusted#private");
  const paths: string[] = [];
  const off = onRouteChange((_, path) => paths.push(path));
  const stop = startDesktopLinks();
  try {
    events.dispatchEvent(new Event("launch"));
    await vi.waitFor(() => expect(getRoute()).toEqual({ name: "library", tab: "games", action: { type: "launch", applicationId: "42" } }));
    expect(paths).toEqual(["/library"]);
    expect(activate).not.toHaveBeenCalled();
  } finally { stop(); off(); }
});

test("a credential change retires an in-flight Library read without disabling subsequent shortcuts", async () => {
  vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce("/library/1/launch").mockResolvedValueOnce("/library/2/test-mode");
  const stop = startDesktopLinks();
  try {
    emit("AUTH_SESSION_CHANGE", {});
    await vi.dynamicImportSettled();
    expect(getPath()).toBe("/shop");
    events.dispatchEvent(new Event("launch"));
    await vi.waitFor(() => expect(getRoute()).toEqual({ name: "library", tab: "games", action: { type: "test-mode", applicationId: "2" } }));
  } finally { stop(); }
});

test.each([
  ["Sessions", { page: "account", subpage: "devices" }],
  ["PROFILE_CUSTOMIZATION", { page: "profiles" }],
  ["Content_And_Social/Connected%20Games", { page: "messaging-permissions", category: "connected-games" }],
  ["ACCOUNT/Account_Standing", { page: "account", subpage: "account-standing" }],
  ["account-status", { page: "account", category: "account-standing" }],
  ["ACCOUNT/MFA", { page: "account", subpage: "mfa" }],
  ["Guild%20Boosting", { page: "server-boost" }],
  ["Subscriptions/role_subscriptions", { page: "subscriptions" }],
  ["text", { page: "appearance", category: "messages" }],
  ["camera", { page: "voice-video", category: "camera" }],
  ["input-mode", { page: "voice-video", category: "input-mode" }],
  ["windows", { page: "system" }],
  ["Linux", { page: "system" }],
  ["NOTIFICATIONS/unknown", { page: "notifications" }],
  ["mcp", { page: "mcp" }],
] as const)("settings link %s opens its panel over the current page without forwarding parameters", async (path, target) => {
  const link = destination(`https://discord.com/settings/${path}?token=private#claim`);
  assert(link?.kind === "page");
  expect(link).toEqual(appDestination(`/settings/${path}`));
  expect(link.path).not.toContain("private");
  await openDestination(link, "1");
  const modal = useSettingsModal.getState();
  expect(modal.open).toBe(true);
  expect(resolveSettingsSection(modal.requested)).toEqual(target);
  expect(getPath()).toBe("/shop");
  expect(activate).not.toHaveBeenCalled();
});

test("a dated release is a single overlay, not a settings panel or a visit to a tracking URL", async () => {
  const path = "/settings/changelogs/2024-02-29";
  const target = { kind: "page", path };
  for (const raw of ["https://discord.com/changelogs/2024-02-29?code=private", `discord://-${path}#ignored`, path]) {
    expect(destination(raw)).toEqual(target);
  }
  vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce(path);
  const stop = startDesktopLinks();
  try {
    await vi.waitFor(() => expect(useChangelog.getState().request).toEqual({ account: "1", manual: true, date: "2024-02-29" }));
    const previous = useChangelog.getState().request;
    await openDestination(destination(`https://discord.com${path}`), "1");
    expect(useChangelog.getState().request).toBe(previous);
    await openDestination(destination("discord://-/settings/changelogs?date=private"), "1");
    expect(useChangelog.getState().request?.date).toBeUndefined();
    expect(useChangelog.getState().request?.manual).toBe(true);
    expect(useSettingsModal.getState().open).toBe(false);
    expect(getPath()).toBe("/shop");
  } finally { stop(); }
});

test.each(["2026-02-29", "2026-2-01", "2026-10-11/extra", "2026-10-11//", "2026%2D10%2D11", "foo/../2026-10-11", "latest"])(
  "an invalid release date %s never redirects to a different edition", (date) => {
    for (const prefix of ["https://discord.com/changelogs/", "discord://-/settings/changelogs/", "/changelogs/"]) {
      expect(destination(prefix + date)).toBeUndefined();
    }
  },
);

test("the published age link follows the account layout without overriding the violations link", async () => {
  vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce("/settings/account-status");
  const stop = startDesktopLinks();
  try {
    await vi.waitFor(() => expect(useSettingsModal.getState().requested).toBe("account-status"));
    const { requested } = useSettingsModal.getState();
    expect(resolveSettingsSection(requested, "account-info")).toEqual({ page: "account", category: "account-info" });
    expect(resolveSettingsSection(requested, "account-standing")).toEqual({ page: "account", category: "account-standing" });
    expect(resolveSettingsSection("account-standing", "account-info")).toEqual({ page: "account", subpage: "account-standing" });
    expect(getPath()).toBe("/shop");
  } finally { stop(); }
});

test("settings normalization never aliases extensions, encoded separators or Test Mode activation", () => {
  for (const section of ["MCP", "my_Extension", "Wailscord%20Updates", "Account%2FStanding", "Sessions//test", "a/b/c",
    "Advanced/Activate_Application_Test_Mode", "advanced/activate%20application%20test%20mode"]) {
    expect(appDestination(`/settings/${section}`)).toBeUndefined();
    expect(destination(`discord://-/settings/${section}?applicationId=42`)).toBeUndefined();
  }
  expect(resolveSettingsSection("my_Extension")).toEqual({ page: "my_Extension" });
});

const activation = "/settings/advanced/activate-application-test-mode";

test("a desktop launch only passes the single application ID and profile opt-in to Test Mode", async () => {
  vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce(`${activation}?openGameProfile=true&applicationId=9&url=https://example.org`);
  const stop = startDesktopLinks();
  try {
    await vi.waitFor(() => expect(activate).toHaveBeenCalledExactlyOnceWith("9", true));
    expect(getPath()).toBe("/channels/@me");
    expect(useSettingsModal.getState().open).toBe(false);
  } finally { stop(); }
});

test("a superseded desktop activation does not authorize the previous application", async () => {
  vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce(`${activation}?applicationId=1`).mockResolvedValueOnce(`${activation}?applicationId=2`);
  const stop = startDesktopLinks();
  try {
    events.dispatchEvent(new Event("launch"));
    await vi.waitFor(() => expect(activate).toHaveBeenCalledExactlyOnceWith("2", false));
  } finally { stop(); }
});

test("a delayed desktop activation cannot cross sign-out and sign-in on the same account", async () => {
  vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce(`${activation}?applicationId=9`);
  const stop = startDesktopLinks();
  try {
    emit("LOGOUT", null);
    emit("READY", { user: { id: "1" }, guilds: [] });
    await vi.dynamicImportSettled();
    expect(activate).not.toHaveBeenCalled();
    expect(getPath()).toBe("/shop");
  } finally { stop(); }
});

const setLaunchPermissions = (permission: bigint) => emit("GUILD_ROLE_UPDATE", {
  guild_id: "10", role: { id: "10", permissions: String(Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY | permission) },
});

test.each([
  ["/guilds/10/notification-settings", { guildId: "10", userId: "1" }],
  ["/guilds/10/premium-guild-subscriptions", { guildId: "10", account: "1" }],
  ["/guilds/10/settings/profile", { guildId: "10", initialTab: "profile" }],
  ["/guilds/10/settings/PROFILE/profile_visibility", { guildId: "10", initialTab: "profile-visibility" }],
  ["/guilds/settings/PROFILE/profile_visibility", { tab: "profile-visibility" }],
  ["/guilds/10/settings/tag", { guildId: "10", initialTab: "tag" }],
  ["/guilds/10/settings/access", { guildId: "10", initialTab: "access" }],
  ["/guilds/10/settings/engagement", { guildId: "10", initialTab: "engagement" }],
  ["/guilds/10/settings/boost-perks", { guildId: "10", initialTab: "boost-perks" }],
  ["/guilds/settings/boost-perks/boost-perks-vanity-url", { tab: "boost-perks-vanity" }],
  ["/guilds/settings/analytics", { tab: "analytics" }],
  ["/guilds/settings/community-welcome", { tab: "welcome" }],
  ["/guilds/settings/linked-game-organization", { tab: "linked-game" }],
  ["/guilds/settings/onboarding/server-guide", { tab: "onboarding-guide" }],
  ["/guilds/settings/role-subscriptions/role-subscription-tiers", { tab: "subscriptions-tiers" }],
  ["/guilds/settings/guild-products", { tab: "products" }],
  ["/guilds/settings/role-subscriptions?feature=server-subscriptions-onboarding", { tab: "subscriptions-onboard" }],
  ["/guilds/10/settings/access/access-discoverable", { guildId: "10", initialTab: "access-discoverable" }],
  ["/guilds/10/settings/overview", { guildId: "10", initialTab: "profile" }],
  ["/guilds/10/settings/AUDIT_LOG", { guildId: "10", initialTab: "audit" }],
  ["/guilds/10/settings/bans", { guildId: "10", initialTab: "bans" }],
  ["/guilds/10/settings/instant-invites", { guildId: "10", initialTab: "invites" }],
  ["/guilds/10/settings/guild-automod", { guildId: "10", initialTab: "automod" }],
  ["/guilds/10/settings/moderation", { guildId: "10", initialTab: "moderation" }],
  ["/guilds/10/settings/safety/safety-automod", { guildId: "10", initialTab: "safety-automod" }],
  ["/guilds/10/settings/safety/SAFETY_CAPTCHA_AND_RAID_PROTECTION", { guildId: "10", initialTab: "safety-raid" }],
  ["/guilds/10/settings/safety/safety-dm-and-spam-protection", { guildId: "10", initialTab: "safety-spam" }],
  ["/guilds/10/settings/member-verification", { guildId: "10", initialTab: "safety-spam" }],
  ["/guilds/10/settings/safety/safety-permissions", { guildId: "10", initialTab: "safety-permissions" }],
  ["/guilds/settings/safety/safety-permissions", { tab: "safety-permissions" }],
  ["/guilds/settings/roles", { tab: "roles" }],
  ["/guilds/create", { onClose: expect.any(Function) }],
] as const)("%s opens one dialog without storing its parameters in history", async (path, props) => {
  setLaunchPermissions(Permissions.MANAGE_GUILD | Permissions.VIEW_AUDIT_LOG);
  if (path.includes("/safety/") || path.endsWith("/member-verification")) emit("GUILD_UPDATE", { id: "10", features: ["COMMUNITY"] });
  vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce(`${path}${path.includes("?") ? "&" : "?"}guild_id=20&name=other#apply`);
  const modals = () => useContributions.getState().modals;
  const before = modals().length;
  const stop = startDesktopLinks();
  try {
    await vi.waitFor(() => expect(modals()).toHaveLength(before + 1));
    const modal = modals().at(-1);
    assert(modal);
    expect(modal.render(modal.close)).toMatchObject({ props });
    expect(getPath()).toBe(path.startsWith("/guilds/10/") ? "/channels/10/11" : "/channels/@me");
  } finally {
    stop();
    for (const modal of modals().slice(before)) modal.close();
  }
});

test("guild links cannot substitute an available settings panel after permission loss or enter an unavailable guild", async () => {
  const modals = () => useContributions.getState().modals;
  const before = modals();
  setLaunchPermissions(Permissions.MANAGE_ROLES | Permissions.VIEW_AUDIT_LOG);
  const target = destination("https://discord.com/guilds/10/settings/roles");
  setLaunchPermissions(Permissions.VIEW_AUDIT_LOG);
  try {
    await openDestination(target, "1");
    await openDestination(appDestination("/guilds/11/notification-settings"), "1");
    await openDestination(appDestination("/guilds/10/settings/tag"), "1");
    await openDestination(appDestination("/guilds/10/settings/access"), "1");
    setLaunchPermissions(Permissions.MANAGE_GUILD);
    await openDestination(appDestination("/guilds/10/settings/bans"), "1");
    await openDestination(appDestination("/guilds/10/settings/official-messages"), "1");
    await openDestination(appDestination("/guilds/10/settings/engagement/engagement-guild-space"), "1");
    await openDestination(appDestination("/guilds/10/settings/boost-perks/boost-perks-vanity-url"), "1");
    await openDestination(appDestination("/guilds/10/settings/roles"), "1");
    await openDestination(appDestination("/guilds/10/settings/safety/safety-permissions"), "1");
    await openDestination(appDestination("/guilds/10/settings/member-verification"), "1");
    emit("GUILD_UPDATE", { id: "10", features: ["COMMUNITY"] });
    await openDestination(appDestination("/guilds/10/settings/moderation"), "1");
    setLaunchPermissions(Permissions.MANAGE_WEBHOOKS);
    await openDestination(appDestination("/guilds/10/settings/safety/safety-automod"), "1");
    await openDestination(appDestination("/guilds/10/settings/member-verification"), "1");
    emit("GUILD_DELETE", { id: "10", unavailable: true });
    await openDestination(appDestination("/guilds/10/notification-settings"), "1");
    expect(modals()).toBe(before);
    expect(getPath()).toBe("/shop");
  } finally { for (const modal of modals().slice(before.length)) modal.close(); }
});

test("a queued server dialog cannot outlive its login or a newer desktop link", async () => {
  const modals = () => useContributions.getState().modals;
  const before = modals();
  vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce("/guilds/10/notification-settings")
    .mockResolvedValueOnce("/guilds/create").mockResolvedValueOnce("/channels/@me/20");
  const stop = startDesktopLinks();
  try {
    emit("AUTH_SESSION_CHANGE", {});
    await vi.dynamicImportSettled();
    expect(getPath()).toBe("/shop");
    events.dispatchEvent(new Event("launch"));
    events.dispatchEvent(new Event("launch"));
    await vi.waitFor(() => expect(getPath()).toBe("/channels/@me/20"));
    expect(modals()).toBe(before);
  } finally {
    stop();
    for (const modal of modals().slice(before.length)) modal.close();
  }
});

test("desktop game links open the requested profile over Home for the launch account", async () => {
  vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce("/games/22/sky");
  const modals = () => useContributions.getState().modals;
  const before = modals().length;
  const stop = startDesktopLinks();
  try {
    await vi.waitFor(() => expect(modals()).toHaveLength(before + 1));
    expect(getPath()).toBe("/channels/@me");
    const modal = modals().at(-1);
    assert(modal);
    expect(modal.render(modal.close)).toMatchObject({ props: { children: { props: { gameId: "22", owner: "1" } } } });
  } finally {
    stop();
    for (const modal of modals().slice(before)) modal.close();
  }
});

test("a late launch response cannot reopen settings after logout and sign-in", async () => {
  vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce("/settings/appearance");
  const stop = startDesktopLinks();
  stop();
  emit("LOGOUT", null);
  emit("READY", { user: { id: "1" }, guilds: [] });
  await vi.dynamicImportSettled();
  expect(useSettingsModal.getState().open).toBe(false);
});

test("external event clicks open only a still-live event on the original account", async () => {
  const target = { accountId: "1", kind: "event" as const, resourceId: "90", guildId: "10" };
  const event = { id: "90", guild_id: "10", channel_id: null, status: 2, entity_type: 3, name: "Meetup" };
  const modals = () => useContributions.getState().modals;
  const before = modals();
  try {
    emit("GUILD_SCHEDULED_EVENT_CREATE", event);
    openNotification(target);
    emit("GUILD_SCHEDULED_EVENT_DELETE", event);
    await vi.dynamicImportSettled();
    expect(getPath()).toBe("/shop");
    expect(modals()).toBe(before);
    emit("GUILD_SCHEDULED_EVENT_CREATE", event);
    openNotification({ ...target, accountId: "2" });
    openNotification(target);
    await vi.dynamicImportSettled();
    expect(getRoute()).toMatchObject({ guildId: "10" });
    expect(modals()).toHaveLength(before.length + 1);
    const modal = modals().at(-1);
    assert.isDefined(modal);
    expect(modal.render(modal.close)).toMatchObject({ props: { guildId: "10", eventId: "90", account: "1" } });
  } finally {
    useContributions.setState({ modals: before });
  }
});

test("only canonical channel links can offer the exact escaped code, never queries, messages or private chats", () => {
  const room = { kind: "channel", guildId: "10", channelId: "11", frameHash: "page/a%2Fb?turn=4" };
  for (const prefix of ["https://discord.com/channels", "discord://-/channels", "discord://channels"]) {
    expect(destination(`${prefix}/10/11?source=chat#page/a%2Fb?turn=4`)).toEqual(room);
  }
  expect(appDestination("/channels/10/11#page/a%2Fb?turn=4")).toEqual(room);
  for (const path of ["@me/20#private", "10/11/22#post", "10/11/threads/13#thread", "10/11#", "10/11#%00", "10/11#%0a",
    "10/11#%E2%80%AE", "10/11#%GG", "10/11#access_token=secret", "10/11#%74oken=secret", "10/11#" + "x".repeat(513)]) {
    expect(destination(`https://discord.com/channels/${path}`)).not.toHaveProperty("frameHash");
  }
  expect(destination("https://discord.com/channels/10/11#" + "x".repeat(512))).toHaveProperty("frameHash", "x".repeat(512));
  expect(destination("https://example.org/channels/10/11#other")).toMatchObject({ kind: "external" });
});

test("a reviewed code stays out of history and cannot follow an ordinary link or a message jump", async () => {
  emit("READY", { user: { id: "1" }, session_id: "gateway", auth_session_id_hash: "account", guilds: [{ id: "10", owner_id: "1",
    roles: [], members: [{ user_id: "1", roles: [] }], channels: [{ id: "11", type: 21, application_id: "42" }, { id: "12", type: 0 }] }] });
  const current = () => useMainActivityStore.getState().launch;
  const open = (path: string) => openDestination(destination(`https://discord.com/channels/${path}`), "1");
  try {
    for (const path of ["10/11/22#post", "10/12#ignored", "10/11#access_token=discard", "10/11"]) {
      await open(path);
      expect(current()).toBeNull();
    }
    const before = Date.now();
    await open("10/11#table/4");
    const first = current();
    assert(first);
    expect(first).toMatchObject({ applicationId: "42", link: { frameLink: { hash: "table/4" } }, destination: { guildId: "10", channelId: "11", appChannel: true } });
    expect(first.link.frameLink?.expiresAt).toBeGreaterThanOrEqual(before + 120_000);
    expect(first.link.frameLink?.expiresAt).toBeLessThanOrEqual(Date.now() + 120_000);
    expect(getPath()).toBe("/channels/10/11");
    await open("10/11#table/5");
    closeMainActivity(first);
    expect(current()?.link.frameLink?.hash).toBe("table/5");
    emit("CHANNEL_UPDATE", { id: "11", type: 21, guild_id: "10", application_id: "43" });
    expect(current()?.applicationId).toBe("42");
  } finally { useMainActivityStore.setState({ launch: null }); }
});

test("a delayed native room link cannot cross same-account credential replacement", async () => {
  vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce("/channels/10/11#table");
  const stop = startDesktopLinks();
  try {
    emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
    await vi.dynamicImportSettled();
    expect(getPath()).toBe("/shop");
  } finally { stop(); }
});

test("native reply links retain the thread and the specific reply in split view", async () => {
  const path = "/channels/10/11/threads/13/45";
  vi.mocked(AppService.takeDesktopLink).mockResolvedValueOnce(path);
  const stop = startDesktopLinks();
  try {
    await vi.waitFor(() => expect(getPath()).toBe(path));
    expect(getRoute()).toEqual({ name: "channel", guildId: "10", channelId: "11", threadId: "13", messageId: "45" });
    await openDestination(destination("https://discord.com/channels/10/11/threads/13/46/?ref=share#secret"), "1");
    expect(getPath()).toBe("/channels/10/11/threads/13/46");
    await openDestination(appDestination("/channels/10/11/threads/92/93"), "1");
    expect(getPath()).toBe("/channels/10/11/threads/92/93");
    expect(getRoute()).toMatchObject({ channelId: "11", threadId: "92", messageId: "93" });
  } finally { stop(); }
});

test("a nested message never becomes a jump into the wrong parent, an app launch, or a read without history", async () => {
  for (const path of ["10/12/threads/13/14", "10/12/threads/11/14", "10/13/threads/19/30", "10/20/threads/13/15"]) {
    await openDestination(appDestination(`/channels/${path}`), "1");
    expect(getPath()).toBe("/shop");
  }
  emit("CHANNEL_UPDATE", { id: "11", permission_overwrites: [{ id: "10", type: 0, allow: "0", deny: "65536" }] });
  await openDestination(appDestination("/channels/10/11/threads/13/45"), "1");
  expect(getPath()).toBe("/channels/10/11/threads/13");
  expect(getRoute()).toMatchObject({ threadId: "13", messageId: null });
  expect(useMainActivityStore.getState().launch).toBeNull();
});

test("links recheck hidden conversations, thread parents and permission changes before leaving settings", async () => {
  const open = (path: string) => openDestination(appDestination(path), "1");
  await open("/settings/appearance");
  emit("CHANNEL_UPDATE", { id: "20", is_message_request: true });
  emit("CHANNEL_UPDATE", { id: "11", permission_overwrites: [{ id: "10", type: 0, allow: "0", deny: "1024" }] });
  for (const path of ["/channels/@me/20", "/channels/@me/11", "/channels/10/11", "/channels/10/12/threads/13", "/channels/10/20"]) {
    await open(path);
    expect(getPath()).toBe("/shop");
    expect(useSettingsModal.getState().open).toBe(true);
  }
  emit("CHANNEL_UPDATE", { id: "12", permission_overwrites: [{ id: "10", type: 0, allow: "0", deny: "65536" }] });
  await open("/channels/10/12/100");
  expect(getPath()).toBe("/channels/10/12");
  expect(useSettingsModal.getState().open).toBe(false);
});
