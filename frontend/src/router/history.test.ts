import { afterEach, expect, test, vi } from "vitest";
import { useContributions } from "@/extensions/registry";
import { AppService } from "@/platform/native";
import { closeSettings, useSettingsModal } from "@/views/settings/store";
import { dispatch, emit } from "@/stores/dispatcher";
import { useChangelog } from "@/stores/changelog";
import { getLastChannel, getSelectedChannelId, getSelectedGuildId } from "@/stores/selected";
import { getPendingFamilyConnection } from "@/stores/familyPendingConnection";
import { useUserStore } from "@/stores/user";
import { resumeFamilyConnection } from "@/views/familyCenter/FamilyPendingConnectionDialog";
import { mergeSettingsLocal } from "@/stores/userSettings";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { closeOtherTabs, closeTab, cycleTab, moveTab, openTab, pinTab, reopenTab, startTab, switchTab, tabLabel, useChannelTabs } from "./channelTabs";
import { Permissions } from "@/utils/permissions";
import { murmurhash3 } from "@/utils/murmurhash";
import type { ApexExperiments } from "@/discord/experiments";
import { showPane, usePanes } from "./panes";
import { backFromApps, canGoBack, canGoForward, dismissFamilyConnection, getAppDirectoryGuildId, getPath, getRoute, goInHistory, navigate, navigateToGuild, navigateToInviteChannel, openAppDirectory, openApps, openDiscovery, openNotification, parseRoute, startRouter, takeLibraryAction } from "./index";

vi.mock("@/platform/native", () => ({
  isMock: true,
  proxied: (url: string) => url,
  AppService: { setLocation: vi.fn(async () => undefined) },
}));

const activate = vi.hoisted(() => vi.fn(async (_id: string, _profile: boolean) => undefined));
vi.mock("@/stores/sdkTools", () => ({ activateSDKTools: activate }));

const search = "?mock&stage=connected&update=web";

test("native Library Test Mode entry URLs retain an explicit application without authorizing during parsing", () => {
  open("/library");
  expect(parseRoute("/library/1400000000000081000/test-mode")).toEqual({
    name: "library", tab: "games", action: { applicationId: "1400000000000081000", type: "test-mode" },
  });
  expect(parseRoute("/library")).toEqual({ name: "library", tab: "games" });
  for (const path of ["/library/not-an-app/test-mode", "/library/0/test-mode", "/library/1400000000000081000/test-mode/extra"]) {
    expect(parseRoute(path)).toEqual({ name: "not-found", path });
  }
});
const guild = { id: "10", roles: [{ id: "10", permissions: "66560" }] };
let stop: () => void;
let storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | undefined;

function open(path: string, capacity = Infinity, guilds: unknown[] | null = [], apex_experiments?: ApexExperiments) {
  const location = new URL(path, "http://localhost");
  location.search += `${location.search ? "&" : "?"}${search.slice(1)}`;
  const events = new EventTarget();
  const entries: { href: string; state: unknown }[] = [
    { href: "http://localhost/previous", state: null },
    { href: location.href, state: null },
  ];
  let index = 1;
  function replaceState(state: unknown, _title: string, url?: string) {
    if (url != null) location.href = new URL(url, location).href;
    entries[index] = { href: location.href, state };
  }
  function pop(delta: number) {
    const target = entries[index + delta];
    if (!target) return;
    index += delta;
    location.href = target.href;
    events.dispatchEvent(Object.assign(new Event("popstate"), { state: target.state }));
  }
  vi.stubGlobal("location", location);
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("addEventListener", events.addEventListener.bind(events));
  vi.stubGlobal("removeEventListener", events.removeEventListener.bind(events));
  vi.stubGlobal("history", {
    get state() { return entries[index].state; },
    get length() { return entries.length; },
    replaceState,
    pushState(state: unknown, title: string, url: string) {
      index++;
      entries.length = index;
      replaceState(state, title, url);
      if (entries.length > capacity) {
        entries.shift();
        index--;
      }
    },
    go(delta: number) { queueMicrotask(() => pop(delta)); },
  });
  if (guilds) emit("READY", { user: { id: "1" }, guilds, apex_experiments });
  stop = startRouter();
  return pop;
}

afterEach(() => {
  stop();
  closeSettings();
  emit("LOGOUT", null);
  storage = undefined;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const tabState = useChannelTabs.getState;
const tabGuild = { ...guild, channels: [
  { id: "11", type: 0, name: "home" }, { id: "12", type: 0, name: "private-topic" }, { id: "13", type: 2, name: "voice" },
  { id: "14", type: 4, name: "category" }, { id: "15", type: 0, name: "restricted", nsfw: true },
], threads: [{ id: "16", type: 11, parent_id: "11", name: "thread" }] };
function tabExperiment(bucket: number, user = "1", flags = 0): ApexExperiments {
  return { assignments: { 1: { [user]: { assignments: [[murmurhash3("2026-12-desktop-channel-tabs"), bucket, flags]] } } } };
}
function currentTab() {
  const { activeId, tabs } = tabState();
  const found = tabs.find((entry) => entry.id === activeId);
  if (!found) throw new Error("no active tab");
  return found;
}

function notificationExperiment(bucket: number): ApexExperiments {
  return { assignments: { 1: { "1": { assignments: [
    [murmurhash3("2026-04-desktop-notification-center"), bucket, 0],
    [murmurhash3("2026-12-desktop-channel-tabs"), 1, 0],
  ] } } } };
}

test.each([0, 1, 2, 4])("notification sidebar links go home without sidebar assignment (%i)", (bucket) => {
  open("/channels/@inbox/11/30?notificationCenter=1", Infinity, [tabGuild], notificationExperiment(bucket));
  expect(getPath()).toBe("/channels/@me");
  expect(getSelectedGuildId()).toBeNull();
  expect(getSelectedChannelId()).toBeNull();
});

test("notification jumps keep real guild context, tab history and access checks", () => {
  open("/channels/@me?notificationCenter=3", Infinity, [tabGuild], notificationExperiment(3));
  navigate("/channels/@inbox/11/30");
  expect(getRoute()).toEqual({ name: "channel", inbox: true, channelId: "11", guildId: "10", messageId: "30", threadId: null });
  expect(getSelectedGuildId()).toBe("10");
  expect(getSelectedChannelId()).toBe("11");
  expect(currentTab()).toMatchObject({ path: "/channels/@inbox/11", guildId: "10", channelId: "11" });
  expect(location.search).toContain("notificationCenter=3");
  for (const suffix of ["/11/30/31", "/11/threads/16", "/15abc", "/11/0", "/11/18446744073709551616"]) {
    navigate(`/channels/@inbox${suffix}`);
    expect(getPath()).toBe("/channels/@inbox/11/30");
  }
  navigate("/channels/10/11");
  goInHistory(-1);
  expect(getPath()).toBe("/channels/@inbox/11");
  for (const id of ["14", "15", "999"]) {
    navigate(`/channels/@inbox/${id}/31`);
    expect(getPath()).toBe("/channels/@inbox");
    expect(getSelectedChannelId()).toBeNull();
  }
  expect(tabLabel(currentTab())).toBe("Notifications");
  navigate("/channels/@inbox/11");
  dispatch({ t: "CHANNEL_DELETE", s: 1, d: { id: "11", guild_id: "10" } });
  expect(getPath()).toBe("/channels/@inbox");
  expect(getSelectedGuildId()).toBeNull();
});
const favoriteEntry = (position: number) => ({ type: "REFERENCE_ORIGINAL", channelType: 0, position, parentId: "0" });

test("Favorites stays open for its own channels and leaves for others", () => {
  open("/channels/10/11", Infinity, [tabGuild]);
  mergeSettingsLocal({ favorites: { favoriteChannels: { 11: favoriteEntry(1), 12: favoriteEntry(2) } } });
  navigate("/channels/10/12");
  expect(getPath()).toBe("/channels/10/12");
  navigate("/channels/@favorites");
  expect(getPath()).toBe("/channels/@favorites/11");
  expect(getSelectedGuildId()).toBe("10");
  navigate("/channels/10/12");
  expect(getPath()).toBe("/channels/@favorites/12");
  navigate("/channels/10/12", { exact: true });
  expect(getPath()).toBe("/channels/10/12");
  navigate("/channels/@favorites");
  expect(getPath()).toBe("/channels/@favorites/12");
  navigate("/channels/10/13");
  expect(getPath()).toBe("/channels/10/13");
});

test.each([[0, "/channels/10/11"], [1, "/channels/@favorites/11"]])("a direct jump opens Favorites only for the treated group (%i)", (bucket, path) => {
  open("/channels/@me", Infinity, [tabGuild], { assignments: { 1: { 1: { assignments: [[murmurhash3("2026-10-open-in-favorites-guild"), bucket, 0]] } } } });
  mergeSettingsLocal({ favorites: { favoriteChannels: { 11: favoriteEntry(1) } } });
  navigate("/channels/10/11", { direct: true });
  expect(getPath()).toBe(path);
});

test("background opens leave selection and read state alone, notifications reuse the target without duplicating message jumps", () => {
  open("/channels/10/11", Infinity, [tabGuild], tabExperiment(1));
  const first = currentTab();
  startTab();
  expect(tabState().picker).toBe(true);
  startTab();
  expect(tabState().picker).toBe(false);
  expect(openTab("/channels/10/12", { background: true })).toBe(true);
  expect(getSelectedChannelId()).toBe("11");
  expect(getPath()).toBe("/channels/10/11");
  expect(canGoBack()).toBe(false);
  openNotification({ accountId: "1", channelId: "12", messageId: "355" });
  expect(getPath()).toBe("/channels/10/12/355");
  expect(currentTab().entries.map((item) => item.path)).toEqual(["/channels/10/11", "/channels/10/12"]);
  expect(tabState().tabs[0]).toBe(first);
  goInHistory(-1);
  expect(getPath()).toBe("/channels/10/11");
  expect(canGoForward()).toBe(true);
  switchTab(first.id);
  expect(canGoForward()).toBe(false);
  cycleTab(-1);
  goInHistory(1);
  expect(getPath()).toBe("/channels/10/12");
  goInHistory(-1);
  navigate("/shop");
  expect(canGoForward()).toBe(false);
  expect(currentTab().entries.map((item) => item.path)).toEqual(["/channels/10/11", "/shop"]);
});

test("pinned navigation stays within one storefront, forks to new channels and focuses an existing destination", () => {
  open("/shop", Infinity, [tabGuild], tabExperiment(1));
  const store = currentTab().id;
  pinTab(store, true);
  navigate("/shop?tab=catalog");
  navigate("/shop?tab=orbs", { replace: true });
  expect(currentTab()).toMatchObject({ id: store, pinned: true, index: 1, path: "/shop?tab=orbs" });
  navigate("/channels/10/11");
  const child = currentTab();
  expect(child.pinned).toBe(false);
  expect(child.entries.map((entry) => entry.path)).toEqual(["/shop", "/shop?tab=orbs", "/channels/10/11"]);
  switchTab(store);
  navigate("/channels/10/11");
  expect(currentTab().id).toBe(child.id);
  expect(tabState().tabs.map((tab) => tab.id)).toEqual([store, child.id]);
  switchTab(store);
  for (let i = 0; i < 7; i++) expect(openTab("/library", { background: true })).toBe(true);
  expect(openTab("/channels/10/12")).toBe(false);
  expect(currentTab()).toMatchObject({ id: store, pinned: true });
  navigate("/channels/10/12");
  expect(currentTab()).toMatchObject({ id: store, pinned: false, path: "/channels/10/12" });
  expect(tabState().tabs).toHaveLength(9);
});

test("Friends treatment counts only explicit channel opens, returns to opener and restores closed tabs in order", () => {
  open("/shop", Infinity, [tabGuild], tabExperiment(2));
  const seed = currentTab().id;
  openTab("/store", { background: true });
  startTab();
  expect(getPath()).toBe("/channels/@me");
  expect(tabState().picker).toBe(false);
  navigate("/channels/10/11");
  closeTab(currentTab().id);
  expect(currentTab().id).toBe(seed);
  reopenTab();
  expect(canGoBack()).toBe(false);
  expect(tabState().frequent).toEqual(["11"]);
  const channel = currentTab().id;
  pinTab(channel, true);
  openTab("/library");
  const end = currentTab().id;
  moveTab(end, 0);
  expect(tabState().tabs.map((tab) => tab.path)).toEqual(["/channels/10/11", "/library", "/shop", "/store"]);
  closeOtherTabs(end, "right");
  expect(tabState().recent.map((tab) => tab.location.path)).toEqual(["/shop", "/store"]);
  reopenTab();
  expect(getPath()).toBe("/shop");
  closeOtherTabs(end, "all");
  expect(currentTab().id).toBe(end);
  expect(tabState().tabs[0].id).toBe(channel);
  closeTab(channel);
  reopenTab();
  expect(tabState().tabs[0]).toMatchObject({ pinned: true, path: "/channels/10/11" });
  closeTab(end);
  closeTab(currentTab().id);
  expect(getPath()).toBe("/channels/10/11");
});

test("tab access is checked again after a permission change or a block, including recent and history", () => {
  open("/shop", Infinity, [tabGuild], tabExperiment(1));
  emit("CHANNEL_CREATE", { id: "28", type: 1, recipient_ids: ["81"], recipients: [{ id: "81", username: "private-label" }] });
  emit("CHANNEL_CREATE", { id: "29", type: 1, flags: 32 });
  for (const path of ["/channels/10/14", "/channels/10/15", "/channels/99/11", "/channels/@me/11", "/channels/@me/29", "/channels/10/12/threads/16"]) {
    expect(openTab(path), path).toBe(false);
  }
  expect(openTab("/channels/10/11/threads/16")).toBe(true);
  expect(getRoute()).toMatchObject({ channelId: "11", threadId: "16" });
  closeTab(currentTab().id);
  expect(openTab("/channels/@me/28")).toBe(true);
  const dm = currentTab();
  expect(tabLabel(dm)).toBe("private-label");
  const before = useStreamerMode.getState();
  useStreamerMode.setState({ enabled: true, hidePersonalInformation: true });
  expect(tabLabel(dm)).toBe("Direct Messages");
  emit("CHANNEL_UPDATE", { id: "28", name: "discord.gg/example" });
  useStreamerMode.setState({ hidePersonalInformation: false, hideInstantInvites: true });
  expect(tabLabel(dm)).not.toContain("example");
  useStreamerMode.setState(before);
  emit("CHANNEL_UPDATE", { id: "28", name: null });
  emit("RELATIONSHIP_ADD", { id: "81", type: 3, is_spam_request: true });
  expect(openTab("/channels/@me/28")).toBe(false);
  emit("RELATIONSHIP_UPDATE", { id: "81", type: 3 });
  expect(tabLabel(dm)).toBe("private-label");
  openTab("/channels/10/12");
  const restricted = currentTab();
  navigate("/store");
  emit("CHANNEL_UPDATE", { id: "12", permission_overwrites: [{ id: "10", type: 0, allow: "0", deny: "1024" }] });
  emit("RELATIONSHIP_ADD", { id: "81", type: 2 });
  expect(tabLabel(restricted)).not.toContain("private-topic");
  expect(tabLabel(dm)).not.toContain("private-label");
  switchTab(dm.id);
  expect(getPath()).toBe("/store");
  goInHistory(-1);
  expect(getPath()).toBe("/shop");
  emit("CHANNEL_UPDATE", { id: "11", permission_overwrites: [{ id: "10", type: 0, allow: "0", deny: "1024" }] });
  reopenTab();
  expect(getPath()).toBe("/shop");
});

test("restore never stores message jumps, prompts, arbitrary query values or labels; switching accounts isolates the stack", () => {
  open("/channels/10/11", Infinity, [tabGuild], tabExperiment(1));
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
  pinTab(currentTab().id, true);
  openTab("/channels/10/12/355");
  navigate("/shop?tab=catalog&token=private-value#itemSkuId=123");
  for (const path of ["/settings", "/feature/family-center/my-family/12/private-code", "/library/14/test-mode", "https://example.com/", "/games/14"]) {
    expect(openTab(path), path).toBe(false);
  }
  const key = "ChannelTabsStore:1";
  const snapshot = storage.get(key);
  expect(snapshot).toContain("/shop?tab=catalog");
  expect(snapshot).not.toMatch(/private|355|itemSkuId|token/);
  startTab();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different" });
  expect(tabState().picker).toBe(false);
  emit("LOGOUT", { isSwitchingAccount: true });
  emit("READY", { user: { id: "2" }, guilds: [], apex_experiments: tabExperiment(1, "2") });
  expect(tabState().tabs.map((tab) => tab.path)).toEqual(["/channels/@me"]);
  expect(storage.get(key)).toBe(snapshot);
  emit("LOGOUT", null);
  emit("READY", { user: { id: "1" }, guilds: [tabGuild], apex_experiments: tabExperiment(1) });
  expect(getPath()).toBe("/shop?tab=catalog");
  expect(tabState().tabs[0].pinned).toBe(true);
  goInHistory(-1);
  expect(getPath()).toBe("/channels/10/12");
  emit("LOGOUT", null);
  expect(storage.has(key)).toBe(false);
});

test("browser navigation respects the tab cursor and eligibility-only assignments leave legacy navigation alone", () => {
  const pop = open("/shop", Infinity, [], tabExperiment(1, "1", 8));
  expect(openTab("/store")).toBe(false);
  navigate("/store");
  pop(-1);
  expect(getPath()).toBe("/shop");
  emit("READY", { user: { id: "1" }, guilds: [], apex_experiments: tabExperiment(1) });
  navigate("/store");
  navigate("/library");
  pop(-1);
  expect(currentTab()).toMatchObject({ index: 1, path: "/store" });
  goInHistory(1);
  expect(getPath()).toBe("/library");
  for (let i = 0; i < 55; i++) navigate(i % 2 ? "/shop" : "/store");
  expect(currentTab().entries).toHaveLength(50);
  openTab("/library");
  expect(currentTab().entries).toHaveLength(11);
  emit("READY", { user: { id: "1" }, guilds: [], apex_experiments: tabExperiment(0) });
  expect(openTab("/shop")).toBe(false);
});

test.each(["on", "off"])("Game Shop chat preview keeps gameShopEmbeds=%s out of shareable shop paths", (mode) => {
  open(`/channels/@me?gameShopEmbeds=${mode}`);
  const shop = "/shop?tab=game-shops&applicationId=1400000000000081000";
  navigate(shop);
  expect(getPath()).toBe(shop);
  expect(new URLSearchParams(location.search).get("gameShopEmbeds")).toBe(mode);
  navigate("/channels/@me");
  expect(new URLSearchParams(location.search).get("gameShopEmbeds")).toBe(mode);
});

test("a game server setup link retains the target game but not the local owner scenario", () => {
  open("/shop?tab=game-servers&hosting=owned&game_server_game_id=42");
  expect(getPath()).toBe("/shop?tab=game-servers&game_server_game_id=42");
  navigate("/shop?tab=game-servers", { replace: true });
  expect(getPath()).toBe("/shop?tab=game-servers");
  expect(new URLSearchParams(location.search).get("hosting")).toBe("owned");
});

test("a game launch opens over Home once, even when already there, and history never replays it", () => {
  const modals = () => useContributions.getState().modals;
  const before = modals().length;
  const pop = open("/games/44/sky/?source=shared#shop");
  try {
    expect(location.pathname + location.search + location.hash).toBe("/channels/@me" + search);
    expect(AppService.setLocation).toHaveBeenLastCalledWith("/channels/@me");
    expect(canGoBack()).toBe(false);
    expect(modals()).toHaveLength(before + 1);
    modals().at(-1)?.close();
    navigate("/games/45");
    expect(modals()).toHaveLength(before + 1);
    expect(canGoBack()).toBe(false);
    modals().at(-1)?.close();
    navigate("/shop");
    navigate("/games/46");
    expect(getPath()).toBe("/channels/@me");
    expect(modals()).toHaveLength(before + 1);
    modals().at(-1)?.close();
    pop(-1);
    expect(getPath()).toBe("/shop");
    pop(1);
    expect(getPath()).toBe("/channels/@me");
    expect(modals()).toHaveLength(before);
    navigate("/games/46/extra/path");
    expect(modals()).toHaveLength(before);
  } finally {
    for (const modal of modals().slice(before)) modal.close();
  }
});

const activation = "/settings/advanced/activate-application-test-mode";

test("a cold Test Mode link waits for READY without leaving an action in history or native restoration", () => {
  const pop = open(`${activation}?applicationId=1400000000000081000&openGameProfile=true`, Infinity, null);
  expect(location.pathname + location.search).toBe("/channels/@me" + search);
  expect(AppService.setLocation).toHaveBeenCalledExactlyOnceWith("/channels/@me");
  expect(useSettingsModal.getState().open).toBe(false);
  expect(activate).not.toHaveBeenCalled();
  emit("READY", { user: { id: "1" }, guilds: [] });
  expect(activate).toHaveBeenCalledExactlyOnceWith("1400000000000081000", true);
  navigate("/shop");
  pop(-1);
  stop();
  stop = startRouter();
  emit("READY", { user: { id: "1" }, guilds: [] });
  expect(activate).toHaveBeenCalledTimes(1);
});

test("in-app activation replaces the current entry with the configured default and never replays on traversal", () => {
  const pop = open("/store");
  stop();
  stop = startRouter("/message-requests");
  navigate("/shop");
  navigate("/library");
  pop(-1);
  navigate("/settings/advanced");
  navigate(`${activation}?applicationId=1&openGameProfile=TRUE&redirect=https://example.org`);
  expect(activate).toHaveBeenCalledExactlyOnceWith("1", false);
  expect(useSettingsModal.getState().open).toBe(false);
  expect(location.pathname + location.search).toBe("/message-requests" + search);
  expect(AppService.setLocation).toHaveBeenLastCalledWith("/message-requests");
  pop(1);
  expect(getPath()).toBe("/library");
  pop(-2);
  expect(getPath()).toBe("/store");
  pop(1);
  expect(getPath()).toBe("/message-requests");
  expect(activate).toHaveBeenCalledTimes(1);
  navigate(`${activation}?applicationId=2&openGameProfile=true&openGameProfile=true`);
  expect(activate).toHaveBeenLastCalledWith("2", false);
});

test("malformed Test Mode links cannot activate an application, open settings or persist query values", () => {
  open(`${activation}?applicationId=1&applicationId=2`);
  for (const query of ["", "applicationId=", "applicationId=0", "applicationId=01", "applicationId=-1",
    "applicationId=10000000000000000000", "applicationId=1%0A", "applicationId=1%2F2", "applicationId=1&application%49d=1"]) {
    navigate("/store");
    navigate(`${activation}?${query}`);
    expect(getPath()).toBe("/channels/@me");
  }
  navigate("/shop");
  for (const path of [`https://example.org${activation}`, `/${activation}`, `${activation}/extra`, activation.replace("advanced", "/advanced")]) {
    navigate(`${path}?applicationId=1`);
    expect(getPath()).toBe("/shop");
  }
  expect(activate).not.toHaveBeenCalled();
  expect(useSettingsModal.getState().open).toBe(false);
  expect(vi.mocked(AppService.setLocation).mock.calls.every(([path]) => !path.includes("applicationId"))).toBe(true);
});

test("only the latest deferred link can activate on reconnect, and navigation, logout and account switches retire it", () => {
  open("/store");
  const ready = (id: string) => emit("READY", { user: { id }, guilds: [] });
  const defer = (id: number) => {
    emit("CONNECTION_CLOSED", null);
    navigate(`${activation}?applicationId=${id}`);
  };
  defer(1);
  navigate(`${activation}?applicationId=2`);
  expect(activate).not.toHaveBeenCalled();
  ready("1");
  expect(activate).toHaveBeenCalledExactlyOnceWith("2", false);
  defer(3);
  navigate("/shop");
  ready("1");
  defer(4);
  emit("LOGOUT", null);
  ready("1");
  defer(5);
  ready("2");
  defer(6);
  stop();
  ready("2");
  stop = startRouter();
  expect(activate).toHaveBeenCalledTimes(1);
});

test("family policy fixtures survive navigation without becoming Discord route parameters", () => {
  open("/channels/@me?restrictedHours=active&ageGate=privacy&billingRestriction=spending");
  navigate("/family-center");
  expect(Object.fromEntries(new URLSearchParams(location.search))).toMatchObject({
    restrictedHours: "active", ageGate: "privacy", billingRestriction: "spending",
  });
  expect(getPath()).toBe("/family-center");
  expect(AppService.setLocation).toHaveBeenLastCalledWith("/family-center");
});

test("family invitations save a private choice while history and native restoration store only their destination", () => {
  open("/channels/@me");
  navigate("/feature/family-center/my-family/123/private%2Flink");
  expect(getPath()).toBe("/family-center/my-family");
  expect(getRoute()).toEqual({
    name: "family-center", tab: "requests", connection: { teenId: "123", linkCode: "private/link" }, connectionAccount: "1",
  });
  expect(location.pathname).toBe("/family-center/my-family");
  expect(getPendingFamilyConnection()).toEqual({ teenId: "123", linkCode: "private/link" });
  expect(JSON.stringify(history.state)).not.toContain("private");
  expect(AppService.setLocation).toHaveBeenLastCalledWith("/family-center/my-family");
});

test("successive invitations replace one another without adding private history or accepting a stale dismissal", () => {
  open("/family-center/my-family");
  navigate("/feature/family-center/my-family/123/first");
  const first = getRoute();
  if (first.name !== "family-center" || !first.connection) throw new Error("Missing first invitation");
  navigate("/feature/family-center/my-family/234/second");
  dismissFamilyConnection(first.connection);
  const second = getRoute();
  expect(second).toMatchObject({ connection: { teenId: "234", linkCode: "second" } });
  if (second.name !== "family-center" || !second.connection) throw new Error("Missing replacement");
  dismissFamilyConnection(second.connection);
  expect(getRoute()).toEqual({ name: "family-center", tab: "requests" });
  expect(getPendingFamilyConnection()).toBe(second.connection);
  expect(canGoBack()).toBe(false);
  expect(location.pathname).toBe("/family-center/my-family");
  expect(JSON.stringify(vi.mocked(AppService.setLocation).mock.calls)).not.toContain("second");
});

test("reauthentication drops even an unreviewed route for the same account", () => {
  open("/channels/@me");
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "same" });
  navigate("/feature/family-center/my-family/123/private");
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "same" });
  expect(getRoute()).toEqual({ name: "family-center", tab: "requests" });
});

test("a resumed connection retains the private choice without implicitly reopening a guardian invitation", () => {
  open("/feature/family-center/my-family/123/private");
  emit("CONNECTION_CLOSED", null);
  emit("CONNECTION_OPEN", null);
  expect(getRoute()).toEqual({ name: "family-center", tab: "requests" });
  expect(getPendingFamilyConnection()).toEqual({ teenId: "123", linkCode: "private" });
});

test("cold family invitations are forgotten on history restoration", async () => {
  open("/feature/family-center/my-family/123/private%2Flink");
  expect(getRoute()).toMatchObject({ connection: { teenId: "123", linkCode: "private/link" }, connectionAccount: "1" });
  expect(location.pathname).toBe("/family-center/my-family");
  navigate("/channels/@me");
  goInHistory(-1);
  await Promise.resolve();
  expect(getRoute()).toEqual({ name: "family-center", tab: "requests" });
  expect(JSON.stringify(vi.mocked(AppService.setLocation).mock.calls)).not.toContain("private");
});

test.each(["%", "%FF", "%0A", "%00"])("malformed family invitation %s cannot persist a credential or open a connection", (code) => {
  open(`/feature/family-center/my-family/123/${code}`);
  expect(getPath()).toBe("/family-center/my-family");
  expect(getRoute()).toEqual({ name: "family-center", tab: "requests" });
  expect(getPendingFamilyConnection()).toBeNull();
  expect(AppService.setLocation).toHaveBeenLastCalledWith("/family-center/my-family");
});

test("family choices resume explicitly after restarting the router, without private navigation or an automatic request", () => {
  open("/feature/family-center/my-family/123/private");
  const pending = getPendingFamilyConnection();
  stop();
  stop = startRouter();
  expect(getRoute()).toEqual({ name: "family-center", tab: "requests" });
  expect(getPendingFamilyConnection()).toBe(pending);
  const modals = useContributions.getState().modals.length;
  expect(resumeFamilyConnection()).toBe(true);
  expect(getRoute()).toEqual({ name: "family-center", tab: "requests" });
  expect(useContributions.getState().modals).toHaveLength(modals + 1);
  expect(JSON.stringify(history.state)).not.toContain("private");
  expect(JSON.stringify(vi.mocked(AppService.setLocation).mock.calls)).not.toContain("private");
});

test("family choices cannot survive an account switch or a self-targeted replacement route", () => {
  open("/feature/family-center/my-family/123/private");
  navigate("/feature/family-center/my-family/1/self");
  expect(getPendingFamilyConnection()).toBeNull();
  expect(resumeFamilyConnection()).toBe(false);
  navigate("/feature/family-center/my-family/123/private");
  useUserStore.setState({ currentUserId: "2" });
  expect(getPendingFamilyConnection()).toBeNull();
  expect(resumeFamilyConnection()).toBe(false);
  expect(getRoute()).toMatchObject({ name: "channel" });
});

test("disabled ICYMI and legacy Quest links replace the launch path without replaying redirects", async () => {
  open("/discovery/quests/?quest_id=400&tab=claimed#500");
  const quest = "/quest-home?quest_id=400&tab=claimed#500";
  expect(getPath()).toBe(quest);
  expect(getRoute()).toEqual({ name: "quest-home", questId: "500", search: "?quest_id=400&tab=claimed" });
  expect(location.pathname).toBe("/quest-home");
  expect(canGoBack()).toBe(false);
  navigate("/icymi?feed=private#item");
  expect(getPath()).toBe("/channels/@me");
  expect(getRoute()).toMatchObject({ name: "channel", guildId: null, channelId: null });
  navigate("/icymi");
  goInHistory(-1);
  await Promise.resolve();
  expect(getPath()).toBe(quest);
  expect(vi.mocked(AppService.setLocation).mock.calls.flat()).toEqual([quest, "/channels/@me", quest]);
});

test("Discover serves both entry paths but not arbitrary actions", () => {
  open("/discovery");
  expect(getRoute()).toEqual({ name: "guild-discovery" });
  navigate("/discovery/servers");
  expect(getRoute()).toEqual({ name: "guild-discovery" });
  for (const path of ["/guild-discovery/join", "/discovery/servers/accept", "/discovery//quests", "/discovery/quests/claim", "/icymi/settings"]) {
    navigate(path);
    expect(getPath()).toBe("/discovery/servers");
  }
});

test("legacy Apps links replace the launch URL without losing mock state or replaying one-shot parameters", () => {
  const pop = open("/application-directory/search?category_id=0&page=9&launch=abc#join");
  expect(getRoute()).toEqual({ name: "guild-discovery", tab: "apps", view: { type: "category", categoryId: 0 } });
  expect(location.pathname + location.search + location.hash).toBe("/discovery/applications/categories/0" + search);
  expect(canGoBack()).toBe(false);
  navigate("/application-directory/search?q=&category_id=4&page=9&install=1");
  expect(getRoute()).toMatchObject({ view: { type: "search", query: "", categoryId: 4, page: 1 } });
  expect(getPath()).toBe("/discovery/applications/search?category_id=4");
  navigate("/application-directory/42?preview=true&custom_url=bad");
  expect(getRoute()).toMatchObject({ view: { type: "application", applicationId: "42", section: "about", preview: true } });
  expect(location.pathname + location.search).toBe("/discovery/applications/42" + search);
  expect(AppService.setLocation).toHaveBeenLastCalledWith("/discovery/applications/42");
  pop(-1);
  pop(1);
  expect(getRoute()).toEqual({ name: "guild-discovery", tab: "apps", view: { type: "application", applicationId: "42", section: "about" } });
});

test("server directory preferences follow internal navigation, never links, restored sessions or revoked membership", () => {
  const pop = open("/shop", Infinity, [{ id: "10", name: "Home", owner_id: "1", joined_at: "2025-01-01", roles: [], channels: [] }]);
  openAppDirectory("10");
  expect(getAppDirectoryGuildId()).toBe("10");
  expect(getPath()).toBe("/discovery/applications");
  openApps({ type: "application", applicationId: "42", section: "about" });
  openApps({ type: "application", applicationId: "42", section: "store" }, { replace: true });
  expect(getAppDirectoryGuildId()).toBe("10");
  navigate("/application-directory/43?guild_id=10&install=true");
  expect(getAppDirectoryGuildId()).toBeUndefined();
  pop(-1);
  expect(getAppDirectoryGuildId()).toBe("10");
  navigate("/shop");
  openDiscovery();
  expect(getAppDirectoryGuildId()).toBeUndefined();
  openAppDirectory("10", "42");
  expect(getAppDirectoryGuildId()).toBe("10");
  openAppDirectory(null, "42");
  expect(getAppDirectoryGuildId()).toBeUndefined();
  openAppDirectory("10", "42");
  emit("GUILD_DELETE", { id: "10" });
  expect(getAppDirectoryGuildId()).toBeUndefined();
});

test("Apps Back follows internal visits through replacements, browser traversal and a new branch", async () => {
  const pop = open("/shop");
  openApps();
  openApps({ type: "category", categoryId: 0 });
  const result = { type: "search", query: "music & play", categoryId: 5, page: 3 } as const;
  openApps(result);
  expect(location.search).toBe("?q=music+%26+play&category_id=5&page=3&" + search.slice(1));
  openApps({ type: "application", applicationId: "42", section: "about" });
  openApps({ type: "application", applicationId: "42", section: "store", skuId: "7" }, { replace: true });
  backFromApps();
  await Promise.resolve();
  expect(getRoute()).toEqual({ name: "guild-discovery", tab: "apps", view: result });
  pop(1);
  expect(getPath()).toBe("/discovery/applications/42/store/7");
  pop(-1);
  openApps({ type: "application", applicationId: "43", section: "about" });
  expect(canGoForward()).toBe(false);
  backFromApps();
  await Promise.resolve();
  backFromApps();
  await Promise.resolve();
  expect(getPath()).toBe("/discovery/applications/categories/0");
});

test("Apps restores the active account's last safe view, not a SKU, preview or previous history stack", async () => {
  open("/channels/@me");
  navigate("/discovery/applications/42/store/7?preview=true");
  navigate("/shop");
  openDiscovery();
  expect(getRoute()).toEqual({ name: "guild-discovery", tab: "apps", view: { type: "application", applicationId: "42", section: "store" } });
  backFromApps();
  await Promise.resolve();
  expect(getPath()).toBe("/discovery/applications");
  navigate("/discovery/applications/search?q=first&page=3");
  navigate("/discovery/servers");
  openDiscovery();
  expect(getPath()).toBe("/discovery/servers");
  openApps();
  expect(getPath()).toBe("/discovery/applications/search?q=first&page=3");
  emit("READY", { user: { id: "2" }, guilds: [] });
  openDiscovery();
  expect(getPath()).toBe("/discovery/servers");
  openApps();
  expect(getPath()).toBe("/discovery/applications");
  expect(location.search).toBe(search);
});

test("Shop selects the exact collectible hash, clears it on close and never treats other pages as product links", async () => {
  open("/channels/@me");
  navigate("/shop?tab=avatar-decorations#itemSkuId=18446744073709551615");
  expect(getRoute()).toEqual({ name: "shop", search: "?tab=avatar-decorations", itemSkuId: "18446744073709551615" });
  navigate("/shop?tab=avatar-decorations", { replace: true });
  expect(getRoute()).not.toHaveProperty("itemSkuId", expect.any(String));
  goInHistory(-1);
  await Promise.resolve();
  expect(getPath()).toBe("/channels/@me");
  for (const path of ["/shop?itemSkuId=10", "/shop#itemSkuId=0", "/shop#itemSkuId=010", "/shop#itemSkuId=18446744073709551616",
    "/shop#itemSkuId=10&buy=true", "/store#itemSkuId=10", "/shop/collection/10#itemSkuId=20", "/shop?tab=game-shops&applicationId=10&skuId=22#itemSkuId=21"]) {
    expect(parseRoute(path)).not.toHaveProperty("itemSkuId", expect.any(String));
  }
});

test("collection history keeps the requested collection distinct from tabs and game shop parameters", async () => {
  open("/shop/collection/21/?applicationId=3#pay");
  expect(getRoute()).toEqual({ name: "shop", collectionId: "21", search: "" });
  navigate("/shop/collection/22?tab=orbs&skuId=10");
  expect(getPath()).toBe("/shop/collection/22");
  navigate("/shop?tab=avatar-decorations");
  expect(getRoute()).toEqual({ name: "shop", search: "?tab=avatar-decorations" });
  goInHistory(-1);
  await Promise.resolve();
  expect(getRoute()).toEqual({ name: "shop", collectionId: "22", search: "" });
  navigate("/store/applications/123/old-game?section=orbs");
  expect(getPath()).toBe("/store");
  expect(getRoute()).toEqual({ name: "store", search: "" });
  for (const path of ["/shop/collection/0", "/shop//collection/22", "/shop/collection/22/pay", "/shop/collection/01", "/shop/collection/18446744073709551616"]) {
    expect(parseRoute(path)).toEqual({ name: "not-found", path });
  }
});

test("quest and Nitro destinations preserve native search and quest hashes through history", async () => {
  open("/quest-home?quest_id=400&tab=claimed#500");
  expect(getRoute()).toMatchObject({ name: "quest-home", questId: "500", search: expect.stringContaining("tab=claimed") });
  navigate("/store?section=orbs");
  expect(getRoute()).toEqual({ name: "store", search: "?section=orbs" });
  navigate("/shop?tab=orbs");
  expect(getRoute()).toEqual({ name: "shop", search: "?tab=orbs" });
  navigate("/quest-home?quest_id=600&sort=expiring_soon#700");
  expect(getRoute()).toEqual({ name: "quest-home", questId: "700", search: "?quest_id=600&sort=expiring_soon" });
  expect(location.hash).toBe("#700");
  goInHistory(-1);
  await Promise.resolve();
  expect(getRoute()).toMatchObject({ name: "shop", search: expect.stringContaining("tab=orbs") });
  goInHistory(-1);
  await Promise.resolve();
  expect(getRoute()).toMatchObject({ name: "store", search: expect.stringContaining("section=orbs") });
  goInHistory(-1);
  await Promise.resolve();
  expect(getRoute()).toMatchObject({ name: "quest-home", questId: "500", search: expect.stringContaining("tab=claimed") });
});

test("a cold Orbs Shop link retains native tab state while keeping offline scenarios out of application history", async () => {
  open("/shop?tab=orbs&orbs-marketing=1&console-link=waiting&gameCommands=rpc");
  expect(getRoute()).toEqual({ name: "shop", search: "?tab=orbs" });
  navigate("/quest-home");
  expect(getRoute()).toEqual({ name: "quest-home", questId: null, search: "" });
  goInHistory(-1);
  await Promise.resolve();
  expect(getRoute()).toEqual({ name: "shop", search: "?tab=orbs" });
  expect(vi.mocked(AppService.setLocation).mock.calls.flat()).toEqual(["/shop?tab=orbs", "/quest-home", "/shop?tab=orbs"]);
  const scenarios = new URLSearchParams(location.search);
  expect([scenarios.get("orbs-marketing"), scenarios.get("console-link"), scenarios.get("gameCommands")]).toEqual(["1", "waiting", "rpc"]);
});

test("a direct link is the back boundary, and replacing it keeps forward available", async () => {
  const deepLink = "/channels/10/20/30";
  open(deepLink);
  expect([canGoBack(), canGoForward()]).toEqual([false, false]);
  goInHistory(-1);
  await Promise.resolve();
  expect(getPath()).toBe(deepLink);
  navigate("/shop");
  expect([canGoBack(), canGoForward()]).toEqual([true, false]);
  goInHistory(-1);
  goInHistory(-1);
  await Promise.resolve();
  expect(getRoute()).toMatchObject({ guildId: "10", channelId: "20", messageId: "30" });
  navigate("/message-requests", { replace: true });
  expect([canGoBack(), canGoForward()]).toEqual([false, true]);
  expect(location.search).toBe(search);
  goInHistory(1);
  await Promise.resolve();
  expect(location.pathname + location.search).toBe(`/shop${search}`);
  expect(vi.mocked(AppService.setLocation).mock.calls.flat()).toEqual([deepLink, "/shop", deepLink, "/message-requests", "/shop"]);
});

function shortcut() {
  const route = getRoute();
  if (route.name !== "library" || !route.action) throw new Error("Missing Library shortcut");
  return route.action;
}

test.each(["launch", "test-mode"])("a cold Library %s waits for the account and cannot replay from history", (type) => {
  const pop = open(`/library/123/${type}?branch=4#private`, Infinity, null);
  const action = shortcut();
  expect(location.pathname + location.search + location.hash).toBe("/library" + search);
  expect(action).toEqual({ applicationId: "123", type });
  expect(takeLibraryAction(action)).toBe(false);
  emit("READY", { user: { id: "1" }, guilds: [] });
  expect(takeLibraryAction(action)).toBe(true);
  expect(takeLibraryAction(action)).toBe(false);
  navigate("/shop");
  pop(-1);
  expect(getRoute()).toEqual({ name: "library", tab: "games" });
  expect(activate).not.toHaveBeenCalled();
  expect(vi.mocked(AppService.setLocation).mock.calls.every(([path]) => path === "/library" || path === "/shop")).toBe(true);
});

test("Library actions supersede each other without extra history and fail closed across account changes", () => {
  open("/library");
  const link = "/library/123/test-mode";
  navigate(link);
  const first = shortcut();
  navigate(link);
  const next = shortcut();
  expect(takeLibraryAction(first)).toBe(false);
  expect(takeLibraryAction(next)).toBe(true);
  expect(canGoBack()).toBe(false);
  navigate(link);
  const cancelled = shortcut();
  navigate("/library");
  expect(takeLibraryAction(cancelled)).toBe(false);
  navigate(link);
  const oldLogin = shortcut();
  emit("READY", { user: { id: "1" }, guilds: [] });
  expect(takeLibraryAction(oldLogin)).toBe(false);
  for (const event of ["CONNECTION_CLOSED", "AUTH_SESSION_CHANGE", "LOGOUT"] as const) {
    navigate(link);
    const stale = shortcut();
    emit(event, {});
    emit("READY", { user: { id: "1" }, guilds: [] });
    expect(takeLibraryAction(stale)).toBe(false);
  }
  navigate(link);
  const other = shortcut();
  emit("READY", { user: { id: "2" }, guilds: [] });
  expect(takeLibraryAction(other)).toBe(false);
});

test("Library settings stays in Library history and rejects malformed action paths", async () => {
  open("/library");
  expect(getRoute()).toEqual({ name: "library", tab: "games" });
  navigate("/library/settings?code=private#claim");
  expect(getPath()).toBe("/library/settings");
  expect(getRoute()).toEqual({ name: "library", tab: "settings" });
  expect(useSettingsModal.getState().open).toBe(false);
  navigate("/library/settings/install");
  navigate("/library/launch/123");
  expect(getPath()).toBe("/library/settings");
  goInHistory(-1);
  await Promise.resolve();
  expect(getPath()).toBe("/library");
});

test("a cold dated What's New link replaces its URL and stays out of account restoration", () => {
  open("/changelogs/2026-11-19?code=private#hidden");
  expect(useChangelog.getState().request).toMatchObject({ manual: true, date: "2026-11-19" });
  expect(location.pathname + location.search + location.hash).toBe(`/channels/@me${search}`);
  expect(AppService.setLocation).toHaveBeenCalledExactlyOnceWith("/channels/@me");
  navigate("/settings/changelogs/2026-10-22");
  expect(useChangelog.getState().request?.date).toBe("2026-10-22");
  expect(canGoBack()).toBe(false);
  emit("READY", { user: { id: "2" }, guilds: [] });
  expect(useChangelog.getState().request).toEqual({ account: "2", manual: false });
});

test("library inventory is a one-shot settings destination and never persists a query or gift code", () => {
  open("/library/inventory?code=private#claim");
  expect(useSettingsModal.getState()).toMatchObject({ open: true, requested: "gift-inventory" });
  expect(location.pathname + location.search + location.hash).toBe(`/channels/@me${search}`);
  closeSettings();
  navigate("/library/inventory/private");
  expect(useSettingsModal.getState().open).toBe(false);
  navigate("/library/inventory");
  expect(useSettingsModal.getState().requested).toBe("gift-inventory");
  expect(canGoBack()).toBe(false);
});

test.each(["keybinds", "emails", "notifications/emails", "account-status", "account-standing", "account/account-standing", "inventory", "gift-inventory"])("settings deep link %s opens over Home without stamping a second history entry", (section) => {
  open(`/settings/${section}`);
  expect(useSettingsModal.getState()).toMatchObject({ open: true, requested: section });
  expect(location.pathname + location.search).toBe(`/channels/@me${search}`);
  closeSettings();
  expect(getPath()).toBe("/channels/@me");
  expect(canGoBack()).toBe(false);
});

test("a settings URL normalizes only the supported panel, never the activation command", () => {
  open("/settings/Content%20And_Social/Connected_Games?token=private#claim");
  expect(useSettingsModal.getState().requested).toBe("content-and-social/connected-games");
  expect(location.pathname + location.search + location.hash).toBe(`/channels/@me${search}`);
  closeSettings();
  navigate("/settings/Advanced/Activate_Application_Test_Mode?applicationId=42");
  navigate("/settings/advanced/activate-application-test-mode/");
  navigate("/settings/Account//Sessions");
  expect(useSettingsModal.getState().open).toBe(false);
  expect(canGoBack()).toBe(false);
});

test("settings and unsupported links preserve the conversation and forward stack", () => {
  const pop = open("/channels/@me");
  emit("CHANNEL_CREATE", { id: "20", type: 1 });
  navigate("/channels/@me/20");
  navigate("/shop");
  pop(-1);
  navigate("/settings/extensions");
  expect(useSettingsModal.getState()).toMatchObject({ open: true, requested: "extensions" });
  navigate("/settings/updates");
  expect(useSettingsModal.getState().requested).toBe("updates");
  closeSettings();
  navigate("/channels");
  expect(getPath()).toBe("/channels/@me/20");
  expect(getSelectedChannelId()).toBe("20");
  expect(canGoForward()).toBe(true);
  navigate("/settings");
  pop(1);
  expect(useSettingsModal.getState().open).toBe(false);
  expect(getPath()).toBe("/shop");
});

test("only an authorized notification can dismiss settings", () => {
  open("/settings/appearance");
  emit("CHANNEL_CREATE", { id: "20", type: 1 });
  const target = { accountId: "1", channelId: "20", messageId: "300" };
  openNotification({ ...target, accountId: "2" });
  expect(useSettingsModal.getState().open).toBe(true);
  openNotification(target);
  expect(useSettingsModal.getState().open).toBe(false);
  expect(getPath()).toBe("/channels/@me/20/300");
});

test("browser traversal updates both directions and a new push drops only the forward branch", () => {
  const pop = open("/");
  expect(location.pathname + location.search).toBe(`/channels/@me${search}`);
  navigate("/store");
  navigate("/shop");
  pop(-1);
  expect([canGoBack(), canGoForward()]).toEqual([true, true]);
  navigate("/store");
  expect(canGoForward()).toBe(true);
  navigate("/guild-discovery");
  expect(canGoForward()).toBe(false);
  pop(-2);
  expect(getPath()).toBe("/channels/@me");
  expect(canGoBack()).toBe(false);
  pop(2);
  expect(getPath()).toBe("/guild-discovery");
});

test("restoring a remembered channel on pop replaces the bare guild without losing its position", () => {
  const pop = open("/channels/10");
  navigate("/store");
  emit("GUILD_CREATE", { ...guild, channels: [{ id: "19", type: 0 }, { id: "20", type: 0 }] });
  navigate("/channels/10/20", { replace: true });
  navigate("/channels/@me");
  pop(-2);
  expect(location.pathname + location.search).toBe(`/channels/10/20${search}`);
  expect(getSelectedChannelId()).toBe("20");
  expect(AppService.setLocation).toHaveBeenLastCalledWith("/channels/10/20");
  navigate("/channels/10");
  expect([canGoBack(), canGoForward()]).toEqual([false, true]);
  pop(2);
  expect(getPath()).toBe("/channels/@me");
});

test("server entry skips hidden channels, and a denied link cannot overwrite the last visit", () => {
  open("/channels/@me");
  const deny = [{ id: "10", type: 0, deny: "1024", allow: "0" }];
  emit("GUILD_CREATE", { ...guild, channels: [
    { id: "11", type: 0, permission_overwrites: deny },
    { id: "12", type: 0, nsfw: true },
    { id: "13", type: 0 },
    { id: "14", type: 0 },
  ] });
  navigateToGuild("10", "11");
  expect(getPath()).toBe("/channels/10/13");
  for (const denied of ["/channels/10/11", "/channels/10/12", "/channels/10/99", "/channels/@me/13"]) {
    navigate(denied);
    expect(getSelectedChannelId()).toBeNull();
    expect(getLastChannel("10")).toBe("13");
  }
  expect(getLastChannel(null)).toBeUndefined();
  emit("CHANNEL_UPDATE", { id: "13", permission_overwrites: deny });
  navigateToGuild("10");
  expect(getPath()).toBe("/channels/10/14");
});

const moderatedGuild = {
  ...guild,
  features: ["COMMUNITY"],
  channels: [{ id: "11", type: 0 }, { id: "12", type: 0 }],
  roles: [...guild.roles, { id: "13", permissions: String(Permissions.MANAGE_NICKNAMES) }],
  members: [{ user_id: "1", roles: ["13"] }],
};

test("a Members deep link replaces the old applications URL without selecting a channel", () => {
  open("/channels/10/member-applications", Infinity, [moderatedGuild]);
  expect(location.pathname + location.search).toBe(`/channels/10/member-safety${search}`);
  expect(getRoute()).toEqual({ name: "member-safety", guildId: "10" });
  expect(getSelectedGuildId()).toBe("10");
  expect(getSelectedChannelId()).toBeNull();
  expect(canGoBack()).toBe(false);
  for (const invalid of ["/channels/@me/member-safety", "/channels/not-a-guild/member-applications", "/channels/10/member-safety/42"]) {
    navigate(invalid);
    expect(getPath()).toBe("/channels/10/member-safety");
  }
});

const shopGuild = { ...moderatedGuild, features: ["CREATOR_MONETIZABLE", "PRODUCTS_AVAILABLE_FOR_PURCHASE"] };

test("Server Shop restores product selections without changing the last channel", () => {
  const pop = open("/channels/10/shop", Infinity, [shopGuild]);
  expect(getRoute()).toEqual({ name: "server-shop", guildId: "10" });
  navigate("/channels/10/12");
  navigate("/channels/10/shop/42/?preview=true#checkout");
  expect(getPath()).toBe("/channels/10/shop/42");
  expect(getSelectedGuildId()).toBe("10");
  expect(getSelectedChannelId()).toBeNull();
  expect(getLastChannel("10")).toBe("12");
  pop(-1);
  expect(getSelectedChannelId()).toBe("12");
  pop(1);
  expect(getRoute()).toEqual({ name: "server-shop", guildId: "10", productId: "42" });
  for (const invalid of ["@me/shop", "0/shop", "01/shop", "10//shop", "10/shop/01", "10/shop/18446744073709551616",
    "10/shop//1", "10/shop/1/buy", "10/shop/1//", "10/shop/%31"]) {
    navigate(`/channels/${invalid}`);
    expect(getPath()).toBe("/channels/10/shop/42");
  }
});

test("Server Shop checks page and product eligibility on access changes and history traversal", () => {
  const pop = open("/channels/10/12", Infinity, [shopGuild]);
  navigate("/channels/10/shop/42");
  emit("GUILD_UPDATE", { id: "10", features: ["CREATOR_MONETIZABLE", "COMMUNITY", "ROLE_SUBSCRIPTIONS_AVAILABLE_FOR_PURCHASE"] });
  expect(getPath()).toBe("/channels/10/12");
  navigate("/channels/10/shop");
  expect(getRoute().name).toBe("server-shop");
  navigate("/shop");
  emit("GUILD_UPDATE", { id: "10", features: [] });
  pop(-1);
  expect(getPath()).toBe("/channels/10/12");
  emit("GUILD_UPDATE", shopGuild);
  navigate("/channels/10/shop");
  emit("GUILD_DELETE", { id: "10", unavailable: true });
  expect(getPath()).toBe("/channels/@me");
  expect(getSelectedGuildId()).toBeNull();
});

test.each([{ joined_at: null }, { nsfw_level: 1 }, { geo_restricted: true }])("Server Shop requires a joined, accessible guild (%o)", (restriction) => {
  open("/channels/10/shop", Infinity, [{ ...shopGuild, ...restriction }]);
  expect(getPath()).toBe("/channels/@me");
  navigate("/channels/99/shop/42");
  expect(getSelectedGuildId()).toBeNull();
});

test("community features keep the last chat, strip item jumps and recheck access on back", () => {
  const features = ["COMMUNITY", "GUILD_ONBOARDING", "GUILD_SERVER_GUIDE", "GUILD_ONBOARDING_HAS_PROMPTS"];
  const pop = open("/channels/10/12", Infinity, [{ ...moderatedGuild, features,
    channels: [{ id: "11", type: 0, flags: 128 }, { id: "12", type: 0 }] }]);
  navigate("/channels/10/guide/11");
  expect(getPath()).toBe("/channels/10/@home");
  expect(getRoute()).toEqual({ name: "community", guildId: "10", page: "@home", itemId: "11" });
  navigate("/channels/10/customize/22");
  expect(getRoute()).toMatchObject({ page: "customize-community", itemId: "22" });
  navigate("/channels/10/channel-browser/?flag=1#private");
  expect(getSelectedGuildId()).toBe("10");
  expect(getSelectedChannelId()).toBeNull();
  expect(getLastChannel("10")).toBe("12");
  expect(location.pathname + location.search).toBe(`/channels/10/channel-browser${search}`);
  for (const bad of ["@me/@home", "01/channel-browser", "10/customize-community/12", "10/@home//", "10/guide/01"]) navigate(`/channels/${bad}`);
  expect(getPath()).toBe("/channels/10/channel-browser");
  pop(-1);
  expect(getRoute()).toEqual({ name: "community", page: "customize-community", guildId: "10" });
  emit("CHANNEL_UPDATE", { id: "11", guild_id: "10", flags: 0 });
  pop(-1);
  expect(getPath()).toBe("/channels/10/12");
  emit("CHANNEL_UPDATE", { id: "11", guild_id: "10", flags: 128 });
  navigate("/channels/10/@home");
  expect(getRoute().name).toBe("community");
  emit("CHANNEL_DELETE", { id: "11", guild_id: "10" });
  expect(getPath()).toBe("/channels/10/12");
  navigate("/channels/10/browse");
  expect(getPath()).toBe("/channels/10/channel-browser");
  emit("GUILD_UPDATE", { id: "10", joined_at: null });
  expect(getPath()).toBe("/channels/@me");
});
test("boost details are transient within one server history entry and membership gates restoration", () => {
  const pop = open("/channels/10/12", Infinity, [moderatedGuild]);
  const path = "/channels/10/boosts";
  navigate(path + "?powerupId=42&buy=1");
  expect(getRoute()).toEqual({ name: "boosts", guildId: "10", powerupId: "42" });
  expect(getSelectedChannelId()).toBeNull();
  expect(getLastChannel("10")).toBe("12");
  navigate(path + "?powerupSkuId=43");
  expect(getRoute()).toMatchObject({ name: "boosts", powerupId: "43" });
  for (const invalid of ["/channels/@me/boosts", "/channels/01/boosts", path + "/42", path + "//"]) navigate(invalid);
  expect(getPath()).toBe(path);
  expect(location.pathname + location.search).toBe(path + search);
  pop(-1);
  expect(getPath()).toBe("/channels/10/12");
  pop(1);
  expect(getRoute()).toEqual({ name: "boosts", guildId: "10" });
  emit("GUILD_MEMBER_UPDATE", { guild_id: "10", user: { id: "1" }, pending: true });
  expect(getPath()).toBe("/channels/@me");
  navigate(path + "?powerupId=42");
  expect(getPath()).toBe("/channels/@me");
});

test("a server subscriptions deep link selects its guild without inventing a channel", async () => {
  open("/channels/10/role-subscriptions", Infinity, [moderatedGuild]);
  expect(getRoute()).toEqual({ name: "role-subscriptions", guildId: "10" });
  expect(getSelectedGuildId()).toBe("10");
  expect(getSelectedChannelId()).toBeNull();
  navigate("/channels/10/12");
  navigate("/channels/10/role-subscriptions");
  expect(getSelectedChannelId()).toBeNull();
  expect(getLastChannel("10")).toBe("12");
  for (const invalid of ["/channels/@me/role-subscriptions", "/channels/not-a-guild/role-subscriptions", "/channels/10/role-subscriptions/42"]) {
    navigate(invalid);
    expect(getPath()).toBe("/channels/10/role-subscriptions");
  }
  goInHistory(-1);
  await Promise.resolve();
  expect(getPath()).toBe("/channels/10/12");
  expect(getSelectedChannelId()).toBe("12");
});

const gamesHash = murmurhash3("2026-10-game-discovery");
function gamesExperiment(bucket: number, flags = 0): ApexExperiments {
  return { assignments: { 1: { "1": { assignments: [[gamesHash, bucket, flags]] } } } };
}

test.each([undefined, gamesExperiment(0), gamesExperiment(1, 8), gamesExperiment(2)])("Discover Games replaces disabled or ineligible launches with Servers", (experiment) => {
  open("/discovery/games", Infinity, [], experiment);
  expect(getPath()).toBe("/discovery/servers");
  expect(canGoBack()).toBe(false);
  navigate("/discovery/games/launch");
  expect(getPath()).toBe("/discovery/servers");
});

test("the compass restores the active Discover tab, not another account's assignment", () => {
  const pop = open("/discovery/games", Infinity, [], gamesExperiment(1));
  expect(getRoute()).toEqual({ name: "guild-discovery", tab: "games" });
  navigate("/channels/@me");
  openDiscovery();
  expect(getPath()).toBe("/discovery/games");
  navigate("/discovery/servers?game=22");
  navigate("/channels/@me");
  pop(-1);
  expect(getPath()).toBe("/discovery/servers?game=22");
  navigate("/discovery/games");
  emit("READY", { user: { id: "1" }, guilds: [], apex_experiments: gamesExperiment(0) });
  expect(getPath()).toBe("/discovery/servers");
  pop(-1);
  expect(getPath()).toBe("/discovery/servers?game=22");
  emit("READY", { user: { id: "2" }, guilds: [], apex_experiments: gamesExperiment(1) });
  openDiscovery();
  expect(getPath()).toBe("/discovery/servers");
});

const officialHash = murmurhash3("2026-03_guild_official_messages");
const officialEligibility: ApexExperiments = { assignments: { 1: { "1": { assignments: [[officialHash, 0, 8]] } } } };
const officialGuild = { ...guild, channels: moderatedGuild.channels, features: ["VERIFIED"],
  experiments: { assignments: [[officialHash, 1]] } };
const officialPath = "/channels/10/official-messages";

test("Official Messages opens for readers without replacing the guild's remembered channel", () => {
  open(`${officialPath}?officialMessages`, Infinity, [officialGuild], officialEligibility);
  expect(getRoute()).toEqual({ name: "official-messages", guildId: "10" });
  expect(getPath()).toBe(officialPath);
  expect(getSelectedGuildId()).toBe("10");
  expect(getSelectedChannelId()).toBeNull();
  navigate("/channels/10/12");
  navigate(officialPath);
  expect(getRoute().name).toBe("official-messages");
  expect(getSelectedChannelId()).toBeNull();
  expect(getLastChannel("10")).toBe("12");
  expect(new URLSearchParams(location.search).has("officialMessages")).toBe(true);
  for (const path of ["/channels/@me/official-messages", "/channels/01/official-messages", "/channels/bad/official-messages",
    `${officialPath}/42`, `${officialPath}/threads/42`]) {
    expect(parseRoute(path)).toEqual({ name: "not-found", path });
  }
});

test.each([
  { name: "user eligibility", guild: officialGuild, eligibility: undefined },
  { name: "guild rollout", guild: { ...officialGuild, experiments: { assignments: [[officialHash, 0]] } }, eligibility: officialEligibility },
  { name: "verification", guild: { ...officialGuild, features: ["COMMUNITY"] }, eligibility: officialEligibility },
])("Official Messages requires $name on direct entry", ({ guild, eligibility }) => {
  open(officialPath, Infinity, [guild], eligibility);
  expect(getPath()).toBe("/channels/10/11");
});

test("Official Messages closes on rollout loss and rechecks verification on history traversal", async () => {
  const pop = open("/channels/10/12", Infinity, [officialGuild], officialEligibility);
  navigate(officialPath);
  emit("GUILD_CREATE", { ...officialGuild, experiments: { assignments: [[officialHash, 0]] } });
  await Promise.resolve();
  expect(getPath()).toBe("/channels/10/12");
  emit("GUILD_CREATE", officialGuild);
  navigate(officialPath);
  navigate("/shop");
  emit("GUILD_UPDATE", { id: "10", features: [] });
  pop(-1);
  expect(getPath()).toBe("/channels/10/12");
});

test("Official Messages cannot retain an inaccessible guild", async () => {
  open(officialPath, Infinity, [officialGuild], officialEligibility);
  emit("GUILD_DELETE", { id: "10", unavailable: true });
  await Promise.resolve();
  expect(getPath()).toBe("/channels/@me");
});

const hubHash = murmurhash3("2026-09-guild-spaces");
const hubEligibility: ApexExperiments = { assignments: { 1: { "1": { assignments: [[hubHash, 0, 8]] } } } };
const hubGuild = { ...moderatedGuild, guild_space_settings: { enabled: true, publish_status: 1 },
  experiments: { assignments: [[hubHash, 1]] } };

test("Server Hub has a real guild route without selecting or remembering a hidden channel", async () => {
  open("/channels/10/guild-space", Infinity, [hubGuild], hubEligibility);
  expect(getRoute()).toEqual({ name: "guild-space", guildId: "10" });
  expect(getSelectedGuildId()).toBe("10");
  expect(getSelectedChannelId()).toBeNull();
  navigate("/channels/10/12");
  navigate("/channels/10/guild-space");
  expect(getSelectedChannelId()).toBeNull();
  expect(getLastChannel("10")).toBe("12");
  for (const invalid of ["/channels/@me/guild-space", "/channels/not-a-guild/guild-space", "/channels/10/guild-space/42"]) {
    navigate(invalid);
    expect(getPath()).toBe("/channels/10/guild-space");
  }
  goInHistory(-1);
  await Promise.resolve();
  expect(getPath()).toBe("/channels/10/12");
});

test.each([
  { name: "user eligibility", guild: hubGuild, eligibility: undefined },
  { name: "guild rollout", guild: { ...hubGuild, experiments: { assignments: [[hubHash, 0]] } }, eligibility: hubEligibility },
  { name: "publication", guild: { ...hubGuild, guild_space_settings: { enabled: true, publish_status: 0 } }, eligibility: hubEligibility },
])("Server Hub requires $name for a regular member", ({ guild, eligibility }) => {
  open("/channels/10/guild-space", Infinity, [guild], eligibility);
  expect(getPath()).toBe("/channels/10/11");
});

test("managers can open an unpublished Hub, but disabling it still closes access", async () => {
  const manager = { ...hubGuild, guild_space_settings: undefined,
    roles: [{ id: "10", permissions: String(Permissions.MANAGE_GUILD | Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY) }] };
  open("/channels/10/guild-space", Infinity, [manager], hubEligibility);
  expect(getRoute()).toEqual({ name: "guild-space", guildId: "10" });
  emit("GUILD_UPDATE", { id: "10", guild_space_settings: { enabled: false, publish_status: 0 } });
  await Promise.resolve();
  expect(getPath()).toBe("/channels/10/11");
});

test("history rechecks Hub publication instead of reopening a revoked page", async () => {
  const pop = open("/channels/10/12", Infinity, [hubGuild], hubEligibility);
  navigate("/channels/10/guild-space");
  navigate("/shop");
  emit("GUILD_UPDATE", { id: "10", guild_space_settings: { enabled: true, publish_status: 0 } });
  pop(-1);
  await Promise.resolve();
  expect(getPath()).toBe("/channels/10/12");
  expect(getSelectedChannelId()).toBe("12");
});

test("losing guild access closes subscriptions and history cannot reopen the storefront", () => {
  const pop = open("/channels/@me", Infinity, [moderatedGuild]);
  navigate("/channels/10/role-subscriptions");
  navigate("/shop");
  emit("GUILD_UPDATE", { id: "10", nsfw_level: 1 });
  pop(-1);
  expect(getPath()).toBe("/channels/@me");
  emit("GUILD_UPDATE", { id: "10", nsfw_level: 0 });
  navigate("/channels/10/role-subscriptions");
  emit("GUILD_DELETE", { id: "10", unavailable: true });
  expect(getPath()).toBe("/channels/@me");
  expect(getSelectedGuildId()).toBeNull();
});

test("losing a moderation role returns to the last channel and history cannot reopen Members", () => {
  const pop = open("/channels/@me");
  emit("GUILD_CREATE", moderatedGuild);
  navigate("/channels/10/12");
  navigate("/channels/10/member-safety");
  expect(getSelectedChannelId()).toBeNull();
  expect(getLastChannel("10")).toBe("12");
  navigate("/shop");
  emit("GUILD_MEMBER_UPDATE", { guild_id: "10", user_id: "1", roles: [] });
  pop(-1);
  expect(getPath()).toBe("/channels/10/12");
  expect(getSelectedChannelId()).toBe("12");
  emit("GUILD_MEMBER_UPDATE", { guild_id: "10", user_id: "1", roles: ["13"] });
  navigate("/channels/10/member-safety");
  expect(getRoute().name).toBe("member-safety");
  emit("GUILD_MEMBER_UPDATE", { guild_id: "10", user_id: "1", roles: [] });
  expect(getPath()).toBe("/channels/10/12");
  emit("GUILD_MEMBER_UPDATE", { guild_id: "10", user_id: "1", roles: ["13"] });
  pop(-1);
  pop(1);
  expect(getPath()).toBe("/channels/10/12");
});

test("Members requires an eligible guild and closes when access to guild content ends", () => {
  open("/channels/@me");
  emit("GUILD_CREATE", { ...moderatedGuild, features: [] });
  navigate("/channels/10/member-safety");
  expect(getPath()).toBe("/channels/10/11");
  emit("GUILD_UPDATE", { id: "10", features: ["ENABLED_MODERATION_EXPERIENCE_FOR_NON_COMMUNITY"] });
  navigate("/channels/10/member-safety");
  expect(getRoute().name).toBe("member-safety");
  emit("GUILD_ROLE_UPDATE", { guild_id: "10", role: { id: "13", permissions: String(Permissions.MANAGE_CHANNELS) } });
  expect(getPath()).toBe("/channels/10/11");
  emit("GUILD_ROLE_UPDATE", { guild_id: "10", role: { id: "13", permissions: String(Permissions.MODERATE_MEMBERS) } });
  navigate("/channels/10/member-safety");
  expect(getRoute().name).toBe("member-safety");
  emit("GUILD_UPDATE", { id: "10", nsfw_level: 1 });
  expect(getPath()).toBe("/channels/@me");
  navigate("/channels/10/member-applications");
  expect(getPath()).toBe("/channels/@me");
  emit("GUILD_UPDATE", { id: "10", nsfw_level: 0, features: ["MEMBER_VERIFICATION_MANUAL_APPROVAL"] });
  navigate("/channels/10/member-safety");
  expect(getRoute().name).toBe("member-safety");
  emit("GUILD_DELETE", { id: "10", unavailable: true });
  expect(getPath()).toBe("/channels/@me");
  expect(getSelectedGuildId()).toBeNull();
});

const onboardingGuild = {
  ...guild, features: ["COMMUNITY", "GUILD_ONBOARDING"], channels: [{ id: "11", type: 0 }, { id: "12", type: 0 }],
  members: [{ user_id: "1", roles: [], flags: 8, joined_at: "2025-01-01T00:00:00Z" }],
};

test("onboarding resumes before channel selection and restores only a still-accessible invite destination", () => {
  const pop = open("/channels/@me", Infinity, [onboardingGuild]);
  navigateToInviteChannel("10", { id: "12", type: 0 });
  expect(getPath()).toBe("/channels/10/onboarding");
  expect(getSelectedChannelId()).toBeNull();
  emit("GUILD_MEMBER_UPDATE", { guild_id: "10", user: { id: "1" }, roles: ["13"] });
  expect(getRoute().name).toBe("onboarding");
  emit("GUILD_MEMBER_UPDATE", { guild_id: "10", user: { id: "1" }, flags: 10 });
  expect(getPath()).toBe("/channels/10/12");
  expect(getSelectedChannelId()).toBe("12");
  pop(-1);
  expect(getPath()).toBe("/channels/@me");
  pop(1);
  expect(getPath()).toBe("/channels/10/12");
});

test("an unstarted member needs a real join, not a crafted onboarding link", () => {
  open("/channels/10/11", Infinity, [{ ...onboardingGuild, members: [{ user_id: "1", roles: [], flags: 0 }] }]);
  navigate("/channels/10/onboarding?returnChannelId=12");
  expect(getPath()).toBe("/channels/10/11");
  for (const bad of ["@me/onboarding", "01/onboarding", "10/onboarding/11", "10/onboarding//"]) {
    expect(parseRoute(`/channels/${bad}`).name).toBe("not-found");
  }
  emit("GUILD_ONBOARDING_START", { guildId: "10" });
  expect(getPath()).toBe("/channels/10/onboarding");
  navigate("/channels/10/12/123");
  expect(getSelectedChannelId()).toBeNull();
  emit("GUILD_MEMBER_UPDATE", { guild_id: "10", user: { id: "1" }, flags: 2, pending: true });
  expect(getPath()).toBe("/member-verification/10");
});

test("an accepted invite can precede the guild; onboarding neither restores deleted channels nor survives membership loss", () => {
  open("/channels/@me");
  emit("GUILD_ONBOARDING_START", { guildId: "10" });
  navigateToGuild("10");
  emit("GUILD_CREATE", { ...onboardingGuild, members: [{ user_id: "1", flags: 0, roles: [] }] });
  expect(getPath()).toBe("/channels/10/onboarding");
  navigate("/channels/@me");
  navigate("/channels/10/12");
  emit("CHANNEL_DELETE", { id: "12", guild_id: "10" });
  emit("GUILD_MEMBER_UPDATE", { guild_id: "10", user: { id: "1" }, flags: 2 });
  expect(getPath()).toBe("/channels/10/11");
  emit("GUILD_MEMBER_UPDATE", { guild_id: "10", user: { id: "1" }, flags: 8 });
  expect(getPath()).toBe("/channels/10/onboarding");
  emit("GUILD_MEMBER_REMOVE", { guild_id: "10", user: { id: "1" } });
  expect(getPath()).toBe("/channels/@me");
});

test("an invite overrides the last visit only for the approved visible channel after screening", () => {
  open("/channels/@me");
  emit("GUILD_CREATE", { ...guild, channels: [{ id: "11", type: 0 }, { id: "12", type: 0 }, { id: "13", type: 0, nsfw: true }],
    members: [{ user_id: "1", roles: [] }] });
  navigate("/channels/10/11");
  navigateToInviteChannel("10", { id: "12", type: 0 });
  expect(getPath()).toBe("/channels/10/12");
  navigateToInviteChannel("10", { id: "11", type: 2 });
  expect(getPath()).toBe("/channels/10/12");
  navigateToInviteChannel("10", { id: "13", type: 0 });
  expect(getPath()).toBe("/channels/10/12");
  emit("GUILD_MEMBER_UPDATE", { guild_id: "10", user: { id: "1" }, pending: true });
  navigateToInviteChannel("10", { id: "11", type: 0 });
  expect(getPath()).toBe("/member-verification/10");
});

test("an application never selects the invite channel and only a joined server can replace it", () => {
  const pop = open("/guild-discovery");
  const request = { guild_id: "10", user_id: "1", join_request_id: "30", application_status: "STARTED" };
  emit("GUILD_JOIN_REQUEST_CREATE", { guild_id: "10", request });
  navigateToGuild("10", "20");
  expect(getPath()).toBe("/member-verification/10");
  expect(getSelectedChannelId()).toBeNull();
  emit("GUILD_JOIN_REQUEST_UPDATE", { guild_id: "10", request: { ...request, application_status: "APPROVED" } });
  expect(getPath()).toBe("/member-verification/10");
  emit("GUILD_CREATE", { ...guild, channels: [{ id: "20", type: 0 }], members: [{ user_id: "1", pending: false }] });
  expect(getPath()).toBe("/channels/10/20");
  expect(getSelectedChannelId()).toBe("20");
  pop(-1);
  expect(getPath()).toBe("/guild-discovery");
});

test("withdrawal clears the application route even on forward navigation", () => {
  const pop = open("/channels/@me");
  const request = { guild_id: "10", user_id: "1", join_request_id: "30", application_status: "SUBMITTED" };
  emit("GUILD_JOIN_REQUEST_CREATE", { guild_id: "10", request });
  navigateToGuild("10");
  pop(-1);
  emit("GUILD_JOIN_REQUEST_DELETE", { guild_id: "10", user_id: "1", id: "30" });
  pop(1);
  expect(getPath()).toBe("/channels/@me");
  expect(getSelectedChannelId()).toBeNull();
});

test("a server joined before its channels arrive replaces the empty landing in history", () => {
  const pop = open("/guild-discovery");
  navigateToGuild("10");
  emit("GUILD_CREATE", { ...guild, channels: [{ id: "20", type: 0 }] });
  expect(getPath()).toBe("/channels/10/20");
  expect(getSelectedChannelId()).toBe("20");
  pop(-1);
  expect(getPath()).toBe("/guild-discovery");
});

test("deleting an open channel replaces its history entry with a visible sibling, then the empty guild", () => {
  const pop = open("/shop");
  emit("GUILD_CREATE", { ...guild, channels: [
    { id: "11", type: 0, permission_overwrites: [{ id: "10", type: 0, deny: "1024", allow: "0" }] },
    { id: "12", type: 0 }, { id: "13", type: 0 }, { id: "14", type: 0 },
  ] });
  navigate("/channels/10/13/30");
  dispatch({ t: "CHANNEL_DELETE", s: 1, d: { id: "14" } });
  expect(getPath()).toBe("/channels/10/13/30");
  dispatch({ t: "CHANNEL_DELETE", s: 2, d: { id: "13" } });
  expect(getPath()).toBe("/channels/10/12");
  expect(getSelectedChannelId()).toBe("12");
  dispatch({ t: "CHANNEL_DELETE", s: 3, d: { id: "12" } });
  expect(getPath()).toBe("/channels/10");
  expect(getSelectedChannelId()).toBeNull();
  pop(-1);
  expect(getPath()).toBe("/shop");
});

test("deleting a category preserves a child message link but deleting a thread parent exits the thread", () => {
  open("/channels/@me");
  emit("GUILD_CREATE", { ...guild, channels: [
    { id: "11", type: 4 }, { id: "12", type: 0, parent_id: "11" }, { id: "13", type: 0 },
  ], threads: [{ id: "14", type: 11, parent_id: "12" }] });
  navigate("/channels/10/12/123");
  dispatch({ t: "CHANNEL_DELETE", s: 1, d: { id: "11" } });
  expect(getPath()).toBe("/channels/10/12/123");
  navigate("/channels/10/14");
  dispatch({ t: "CHANNEL_DELETE", s: 2, d: { id: "12" } });
  expect(getPath()).toBe("/channels/10/13");
});

test("notification clicks recheck the account and limit jumps to readable history", () => {
  open("/shop");
  const target = { accountId: "1", channelId: "11", messageId: "300" };
  emit("GUILD_CREATE", { ...guild, channels: [{ id: "11", type: 0 }] });
  openNotification({ ...target, accountId: "2" });
  expect(getPath()).toBe("/shop");
  openNotification(target);
  expect(getPath()).toBe("/channels/10/11/300");
  const deny = (deny: string) => emit("CHANNEL_UPDATE", {
    id: "11", permission_overwrites: [{ id: "10", type: 0, allow: "0", deny }],
  });
  deny("65536");
  navigate("/shop");
  openNotification({ ...target, kind: "reaction" });
  expect(getPath()).toBe("/shop");
  openNotification(target);
  expect(getPath()).toBe("/channels/10/11");
  navigate("/shop");
  deny("1024");
  openNotification(target);
  expect(getPath()).toBe("/shop");
  emit("CHANNEL_CREATE", { id: "20", type: 1, flags: 32 });
  openNotification({ ...target, channelId: "20" });
  expect(getPath()).toBe("/shop");
  emit("CHANNEL_UPDATE", { id: "20", flags: 0 });
  openNotification({ ...target, channelId: "20" });
  expect(getPath()).toBe("/channels/@me/20/300");
  dispatch({ t: "CHANNEL_DELETE", s: 1, d: { id: "20" } });
  openNotification({ ...target, channelId: "20" });
  expect(getPath()).toBe("/channels/@me");
});

test("post alerts follow the current split-view preference and cannot open a revoked forum", () => {
  open("/shop");
  const target = { accountId: "1", channelId: "13", messageId: "13", kind: "forum" as const };
  emit("GUILD_CREATE", { ...guild, channels: [{ id: "12", type: 15 }] });
  emit("THREAD_CREATE", { id: "13", type: 11, guild_id: "10", parent_id: "12" });
  openNotification({ ...target, accountId: "2" });
  expect(getPath()).toBe("/shop");
  openNotification(target);
  expect(getPath()).toBe("/channels/10/12/threads/13");
  mergeSettingsLocal({ textAndImages: { useThreadSidebar: false } });
  openNotification(target);
  expect(getPath()).toBe("/channels/10/13");
  navigate("/shop");
  emit("CHANNEL_UPDATE", { id: "12", permission_overwrites: [{ id: "10", type: 0, allow: "0", deny: "1024" }] });
  openNotification(target);
  expect(getPath()).toBe("/shop");
});

test("Stage and voice alerts open the room without a message jump and expire on replacement or permission loss", () => {
  open("/shop");
  const target = { accountId: "1", guildId: "10", channelId: "12", resourceId: "71", kind: "stage" as const };
  emit("READY", { user: { id: "1" }, session_id: "current", guilds: [{
    ...guild, roles: [{ id: "10", permissions: String(Permissions.VIEW_CHANNEL | Permissions.CONNECT) }],
    channels: [{ id: "12", type: 13 }, { id: "14", type: 2 }],
  }] });
  const stage = { guild_id: "10", channel_id: "12", id: "71" };
  emit("STAGE_INSTANCE_CREATE", stage);
  openNotification({ ...target, kind: "stage-invite" });
  expect(getPath()).toBe("/shop");
  const voice = { guild_id: "10", channel_id: "12", user_id: "1", session_id: "current", suppress: false, request_to_speak_timestamp: "2026-06-03T10:00:00Z" };
  emit("VOICE_STATE_UPDATE", voice);
  openNotification({ ...target, kind: "stage-invite" });
  expect(getPath()).toBe("/channels/10/12");
  navigate("/shop");
  emit("VOICE_STATE_UPDATE", { ...voice, suppress: true });
  openNotification({ ...target, kind: "stage-invite" });
  expect(getPath()).toBe("/shop");
  openNotification(target);
  expect(getPath()).toBe("/channels/10/12");
  navigate("/shop");
  emit("STAGE_INSTANCE_CREATE", { ...stage, id: "72" });
  openNotification(target);
  expect(getPath()).toBe("/shop");
  const event = { ...target, channelId: "14", kind: "event" as const, resourceId: "81" };
  emit("GUILD_SCHEDULED_EVENT_CREATE", { guild_id: "10", id: "81", entity_type: 2, channel_id: "14", status: 2 });
  openNotification(event);
  expect(getPath()).toBe("/channels/10/14");
  navigate("/shop");
  emit("CHANNEL_UPDATE", { id: "14", permission_overwrites: [{ id: "10", type: 0, allow: "0", deny: String(Permissions.CONNECT) }] });
  openNotification(event);
  expect(getPath()).toBe("/shop");
});

test("a cold post link keeps its reply across thread resolution and traversal, but not when history access changes", () => {
  const parent = { id: "12", type: 15 };
  const path = "/channels/10/12/threads/13/30";
  const pop = open(path + "?source=share#private", Infinity, [{ ...guild, channels: [parent] }]);
  expect(getPath()).toBe(path);
  expect(getRoute()).toMatchObject({ channelId: "12", threadId: "13", messageId: "30" });
  emit("THREAD_CREATE", { id: "13", type: 11, parent_id: "12", guild_id: "10" });
  expect(getPath()).toBe(path);
  expect(getSelectedChannelId()).toBe("12");
  navigate("/shop");
  pop(-1);
  expect(getRoute()).toMatchObject({ threadId: "13", messageId: "30" });
  pop(1);
  emit("CHANNEL_UPDATE", { ...parent, permission_overwrites: [{ id: "10", type: 0, allow: "0", deny: "65536" }] });
  pop(-1);
  expect(getPath()).toBe("/channels/10/12/threads/13");
  expect(getRoute()).toMatchObject({ channelId: "12", threadId: "13", messageId: null });
});

test("direct nested routes require canonical IDs, a guild, and the correct parent", () => {
  open("/shop", Infinity, [{ ...guild, channels: [{ id: "11", type: 0 }, { id: "12", type: 0 }],
    threads: [{ id: "13", type: 11, parent_id: "11" }] }]);
  for (const suffix of ["@me/11/threads/13/45", "10/11/threads/11/45", "10/11/threads/13/45/46", "10/11/threads/013/45",
    "10/11/threads/13/0", "10/11/threads/13/18446744073709551616", "10//11/threads/13/45", "10/11/threads/"]) {
    expect(parseRoute(`/channels/${suffix}`)).toMatchObject({ name: "not-found" });
  }
  navigate("/channels/10/12/threads/13/45");
  expect(getPath()).toBe("/channels/10/12");
  expect(getRoute()).toMatchObject({ threadId: null, messageId: null });
});

test("thread sync retires only known open threads inside its parent scope", () => {
  const pop = open("/shop");
  emit("GUILD_CREATE", { ...guild, channels: [{ id: "11", type: 0 }, { id: "12", type: 0 }] });
  for (const path of ["/channels/10/12/threads/13", "/channels/10/12/threads/13/30", "/channels/10/13/30"]) {
    emit("THREAD_CREATE", { id: "13", type: 11, guild_id: "10", parent_id: "12" });
    navigate(path);
    dispatch({ t: "THREAD_LIST_SYNC", s: 1, d: { guild_id: "10", channel_ids: ["11"], threads: [] } });
    expect(getPath()).toBe(path);
    dispatch({ t: "THREAD_LIST_SYNC", s: 2, d: { guild_id: "10", channel_ids: ["12"], threads: [] } });
    expect(getPath()).toBe("/channels/10/12");
    expect(getSelectedChannelId()).toBe("12");
    pop(-1);
    expect(getPath()).toBe("/shop");
  }
  navigate("/channels/10/99");
  dispatch({ t: "THREAD_LIST_SYNC", s: 3, d: { guild_id: "10", threads: [] } });
  expect(getPath()).toBe("/channels/10/99");
});

test("deleted threads return to their parent in split and full view without redirecting unresolved links", () => {
  open("/channels/10/99");
  emit("GUILD_CREATE", { ...guild, channels: [{ id: "11", type: 0 }, { id: "12", type: 0 }] });
  expect(getPath()).toBe("/channels/10/99");
  for (const path of ["/channels/10/12/threads/13", "/channels/10/13"]) {
    const thread = { id: "13", type: 11, parent_id: "12", guild_id: "10" };
    emit("THREAD_CREATE", thread);
    navigate(path);
    dispatch({ t: "THREAD_DELETE", s: 1, d: thread });
    expect(getPath()).toBe("/channels/10/12");
  }
  dispatch({ t: "GUILD_DELETE", s: 2, d: { id: "10", unavailable: true } });
  expect(getPath()).toBe("/channels/10/12");
  dispatch({ t: "GUILD_DELETE", s: 3, d: { id: "10" } });
  expect(getPath()).toBe("/channels/@me");
  emit("CHANNEL_CREATE", { id: "20", type: 1 });
  navigate("/channels/@me/20");
  dispatch({ t: "CHANNEL_DELETE", s: 4, d: { id: "20" } });
  expect(getPath()).toBe("/channels/@me");
});

test("closing the open DM selects the one above it, then the one below, then the friends list", () => {
  open("/channels/@me");
  for (const [id, last] of [["20", "300"], ["21", "200"], ["22", "100"]]) emit("CHANNEL_CREATE", { id, type: 1, last_message_id: last });
  const close = (id: string) => dispatch({ t: "CHANNEL_DELETE", s: 1, d: { id } });
  navigate("/channels/@me/21");
  close("21");
  expect(getPath()).toBe("/channels/@me/20");
  close("20");
  expect(getPath()).toBe("/channels/@me/22");
  close("22");
  expect(getPath()).toBe("/channels/@me");
});

test("closing a DM keeps the list or the page in front and leaves another open DM alone", () => {
  open("/channels/@me");
  for (const [id, last] of [["20", "300"], ["21", "200"], ["22", "100"]]) emit("CHANNEL_CREATE", { id, type: 1, last_message_id: last });
  const close = (id: string) => dispatch({ t: "CHANNEL_DELETE", s: 1, d: { id } });
  navigate("/channels/@me/21");
  showPane("list");
  const panes: string[] = [];
  const off = usePanes.subscribe(({ pane }) => panes.push(pane));
  close("22");
  expect(getPath()).toBe("/channels/@me/21");
  close("21");
  expect(getPath()).toBe("/channels/@me/20");
  off();
  expect(panes).toEqual([]);
  expect(usePanes.getState().pane).toBe("list");
});

test("a new account cannot select the old DM on startup or by browser traversal", () => {
  const pop = open("/channels/@me/20");
  navigate("/channels/@me/21");
  navigate("/channels/@me/22");
  pop(-1);
  stop();
  emit("LOGOUT", null);
  emit("READY", { user: { id: "2" }, guilds: [] });
  stop = startRouter();
  expect(getPath()).toBe("/channels/@me");
  expect([canGoBack(), canGoForward()]).toEqual([false, false]);
  pop(1);
  pop(-2);
  expect(getLastChannel(null)).toBeUndefined();
  expect(AppService.setLocation).toHaveBeenLastCalledWith("/channels/@me");
});

function keepStorage() {
  const values = new Map<string, string>();
  storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
  };
  vi.stubGlobal("localStorage", storage);
}

const text = { id: "11", type: 0, guild_id: "10", position: 0 }, other = { ...text, id: "12", position: 1 };
const dm = { id: "21", type: 1, recipient_ids: ["9"], last_message_id: "500" };

function start({ path = "/", user = "1", channels = [text, other], guilds = [{ ...guild, channels }], private_channels = [dm] }: {
  path?: string; user?: string; channels?: object[]; guilds?: object[]; private_channels?: object[];
} = {}) {
  emit("READY", { user: { id: user }, guilds, private_channels, users: [{ id: "9", username: "friend" }] });
  open(path, Infinity, null);
  return getPath();
}

test("a fresh start returns to the last channel or DM, but links open their own page", () => {
  keepStorage();
  expect(start()).toBe("/channels/@me");
  navigate("/channels/10/12/900");
  stop();
  expect(start()).toBe("/channels/10/12");
  navigate("/channels/@me/21");
  navigate("/shop");
  stop();
  expect(start()).toBe("/channels/@me/21");
  expect(getSelectedChannelId()).toBe("21");
  stop();
  expect(start({ path: "/channels/10/11" })).toBe("/channels/10/11");
  navigateToGuild(null);
  expect(getPath()).toBe("/channels/@me/21");
  navigate("/channels/@me");
  stop();
  expect(start()).toBe("/channels/@me");
  navigateToGuild(null);
  expect(getPath()).toBe("/channels/@me/21");
});

test("a fresh start falls back when the last channel, DM or server is gone", () => {
  for (const [path, change, expected] of [
    ["/channels/10/12", { channels: [text] }, "/channels/10/11"],
    ["/channels/10/12", { guilds: [] }, "/channels/@me"],
    ["/channels/@me/21", { private_channels: [] }, "/channels/@me"],
  ] as const) {
    keepStorage();
    start();
    navigate(path);
    stop();
    expect(start({ ...change, channels: "channels" in change ? [...change.channels] : undefined,
      guilds: "guilds" in change ? [] : undefined, private_channels: "private_channels" in change ? [] : undefined })).toBe(expected);
    stop();
  }
});

test("a fresh start opens a thread that isn't loaded yet beside its parent", () => {
  keepStorage();
  start();
  emit("THREAD_CREATE", { id: "13", type: 11, guild_id: "10", parent_id: "11", member: { id: "13", user_id: "1" } });
  for (const [path, expected] of [["/channels/10/13", "/channels/10/11/threads/13"], ["/channels/10/11/threads/13", "/channels/10/11/threads/13"]]) {
    navigate(path);
    stop();
    expect(start()).toBe(expected);
  }
  navigate("/channels/10/11/threads/13");
  stop();
  expect(start({ channels: [other] })).toBe("/channels/10/12");
});

test("starting from a settings link keeps the last channel", () => {
  keepStorage();
  start();
  navigate("/channels/10/12");
  stop();
  expect(start({ path: "/settings/advanced" })).toBe("/channels/10/12");
  stop();
  expect(start()).toBe("/channels/10/12");
});

test("each account starts in its own last channel, and logging out forgets it", () => {
  keepStorage();
  start();
  navigate("/channels/10/12");
  stop();
  emit("LOGOUT", { isSwitchingAccount: true });
  expect(start({ user: "2" })).toBe("/channels/@me");
  navigate("/channels/@me/21");
  stop();
  emit("LOGOUT", { isSwitchingAccount: true });
  expect(start()).toBe("/channels/10/12");
  stop();
  emit("LOGOUT", null);
  expect(start()).toBe("/channels/@me");
  stop();
  expect(start({ user: "2" })).toBe("/channels/@me/21");
});

test("a reconnect retains history but a changed identity or new sign-in starts a fresh stack", () => {
  const pop = open("/store");
  navigate("/shop");
  emit("READY", { user: { id: "1" }, guilds: [] });
  expect(canGoBack()).toBe(true);
  emit("READY", { user: { id: "2" }, guilds: [] });
  expect(getPath()).toBe("/channels/@me");
  expect(canGoBack()).toBe(false);
  navigate("/channels/@me/42");
  navigate("/shop");
  stop();
  stop = startRouter();
  expect(canGoBack()).toBe(false);
  pop(-1);
  expect(getSelectedChannelId()).toBeNull();
});

test("eviction in a bounded webview leaves no back action at the oldest surviving entry", () => {
  const pop = open("/", 3);
  navigate("/store");
  navigate("/shop");
  navigate("/guild-discovery");
  pop(-2);
  expect(getPath()).toBe("/store");
  expect([canGoBack(), canGoForward()]).toEqual([false, true]);
});
