import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { settingsProto } from "@/discord/proto";
import { familyCenterRoutes, mockFamilyCenter } from "@/platform/mock/rest/familyCenter";
import { fail, type Req } from "@/platform/mock/rest/core";
import { createState } from "@/platform/mock/state";
import { ME, U } from "@/platform/mock/fixtures/users";
import type { APIResponse } from "@/platform/types";
import { emit } from "@/stores/dispatcher";
import { getPath } from "@/router";
import { updateUserSettings } from "@/stores/actions/misc";
import { acceptSettingsPatch } from "@/stores/actions/settingsTestServer";
import { setting } from "@/stores/userSettings";
import { resumeGatewaySession, useLurkingStore } from "@/stores/lurking";
import { getUser, useUserStore } from "@/stores/user";
import {
  canChangeFamilyConnection, changeFamilyConnection, ensureFamilyCenter, familyGuardianCount, fetchFamilyActivity, fetchFamilyCenter, fetchFamilyLinkCode, fetchFamilyLinkedUsers, fetchFamilySettings,
  changeFamilySchedule, fetchMoreFamilyActivity, initializeDowntimeSettings, inspectFamilyConnection, messageFamilyGuardians,
  canInviteGuardian, currentFamilyInvite, familyWarningDays, incomingFamilyRequests, onIncomingFamilyRequest,
  familyShortcutEnabled, retryFamilyProducts, selectFamilyTab, setFamilyShortcut,
  showDowntimeSettings,
  updateFamilyConsent, updateFamilySettings, useFamilyCenter,
} from "@/stores/familyCenter";
import { decodeFamilySettings, encodeFamilySettings, familyMediaValues } from "./proto";
import { LinkStatus, LinkType, type FamilyActivity, type FamilyInvoice } from "./types";
import { familyGiftValue, familyInvoiceItem } from "./activityData";
import { capAmount, capDisplay, capInput, familyMoney } from "./money";
import { familyLinkTime } from "./Connections";
import { scheduleChoices, scheduleConflicts, scheduleLabels, scheduleTime } from "./schedule";
import { messagePermissions } from "@/stores/actions/privacy";
import { useDataRestrictions } from "@/stores/dataRestrictions";
import { sensitiveMediaPatch } from "../settings/sensitiveMediaPolicy";
import { getChannel } from "@/stores";
import { copyFamilyInvite } from "./FamilyInviteActions";
import { useStreamerMode } from "@/views/settings/streamerMode";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn(), updateUserSettings: vi.fn() }));
const prompt = vi.hoisted(() => vi.fn());
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: prompt }));
vi.mock("@/platform/native", () => ({ DiscordService: native, AppService: { setLocation: async () => {} }, proxied: (url: string) => url }));
let server = createState();
function request(method: string, path: string, query: Record<string, string[]> | null, body: unknown): APIResponse {
  for (const route of familyCenterRoutes) {
    const match = route.pattern.exec(path);
    if (!match || route.method !== method) continue;
    const req: Req = { method, path, query: query ?? {}, body: (body ?? {}) as Record<string, unknown>, params: match.slice(1) };
    return structuredClone(route.handler(req, server));
  }
  return fail(404, 0, "Unknown offline route.");
}
function delayNextRequest() {
  let finish!: (response: APIResponse) => void;
  native.request.mockImplementationOnce(() => new Promise<APIResponse>((resolve) => { finish = resolve; }));
  return (response: APIResponse) => finish(response);
}
function connected(status: number = LinkStatus.Active, type: number = LinkType.Child) {
  const fixture = mockFamilyCenter(server);
  fixture.age = type === LinkType.Parent ? "teen" : "adult";
  fixture.links = [{ user_id: U.nova.id, requestor_id: type === LinkType.Parent ? U.nova.id : ME.id, link_type: type, link_status: status, created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z", teen_requires_parental_consent: true }];
  if (type === LinkType.Child) fixture.activity.set(U.nova.id, { teen_user_id: U.nova.id, range_start_id: "1450000000000000000", totals: {}, actions: [], users: [U.nova], guilds: [] });
  return fixture;
}
beforeEach(() => {
  emit("LOGOUT", null);
  server = createState();
  useUserStore.setState({ currentUserId: ME.id, users: new Map([[ME.id, ME]]), authSession: { hash: "family-login" } });
  useLurkingStore.setState({ generation: useLurkingStore.getState().generation + 1, sessionId: "family-tests", connected: true });
  native.request.mockReset().mockImplementation(request);
  native.requestWithOptions.mockReset();
  prompt.mockReset();
  native.updateUserSettings.mockReset().mockImplementation(acceptSettingsPatch);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); useStreamerMode.setState({ enabled: false }); });

test("only adult visits with a loaded, unset preference default the shortcut on; hiding it survives later visits", async () => {
  const fixture = connected();
  emit("READY", { user: ME, guilds: [], session_id: "family-visit", user_settings: {} });
  await fetchFamilyCenter();
  await setFamilyShortcut("default");
  expect(native.updateUserSettings).not.toHaveBeenCalled();
  emit("USER_SETTINGS_PROTO_UPDATE", { settings: { type: 1 }, decoded: { versions: { dataVersion: 1 } } });
  fixture.age = "unconfirmed";
  await fetchFamilyCenter();
  await setFamilyShortcut("default");
  expect(native.updateUserSettings).not.toHaveBeenCalled();
  fixture.age = "adult";
  await fetchFamilyCenter();
  await setFamilyShortcut("default");
  expect(familyShortcutEnabled()).toBe(true);
  await setFamilyShortcut(false);
  await setFamilyShortcut("default");
  expect(setting("privacy", "familyCenterEnabledV2")).toBe(false);
  expect(native.updateUserSettings).toHaveBeenCalledTimes(2);
});

test("a queued shortcut default cannot override a newer explicit opt-out or a new family session", async () => {
  connected();
  emit("READY", { user: ME, guilds: [], session_id: "family-queue", user_settings: { versions: { dataVersion: 1 } } });
  await fetchFamilyCenter();
  const optOut = setFamilyShortcut(false), automatic = setFamilyShortcut("default");
  await optOut;
  await expect(automatic).rejects.toMatchObject({ name: "AbortError" });
  expect(setting("privacy", "familyCenterEnabledV2")).toBe(false);
  const otherEdit = updateUserSettings({ appearance: { developerMode: true } });
  const queued = setFamilyShortcut(true);
  useLurkingStore.setState({ generation: useLurkingStore.getState().generation + 1 });
  await otherEdit;
  await expect(queued).rejects.toMatchObject({ name: "AbortError" });
  expect(familyShortcutEnabled()).toBe(false);
  expect(native.updateUserSettings).toHaveBeenCalledTimes(2);
});

test("the Family Center badge counts only incoming requests, and warning banners include the last day", () => {
  const { links } = connected(LinkStatus.Pending, LinkType.Parent);
  emit("READY", { user: ME, guilds: [], session_id: "family-summary", linked_users: links });
  expect(incomingFamilyRequests(useFamilyCenter.getState())).toBe(1);
  const state = useFamilyCenter.getState();
  expect(incomingFamilyRequests({ ...state, links: [{ ...links[0], requestor_id: ME.id }] })).toBe(0);
  expect(incomingFamilyRequests({ ...state, links: [{ ...links[0], link_status: LinkStatus.Active }] })).toBe(0);
  const warning = { in_grace: true, days_remaining: 0, surfaces: ["banner"] };
  expect(familyWarningDays({ ...state, warning })).toBe(0);
  expect(familyWarningDays({ ...state, warning: { ...warning, days_remaining: 3 } })).toBe(3);
  expect(familyWarningDays({ ...state, warning: { ...warning, days_remaining: -1 } })).toBeNull();
  expect(familyWarningDays({ ...state, warning: { ...warning, days_remaining: null } })).toBeNull();
  expect(familyWarningDays({ ...state, warning: { ...warning, surfaces: [] } })).toBeNull();
  expect(familyWarningDays({ ...state, warning: { ...warning, surfaces: ["modal"] } })).toBeNull();
  expect(familyWarningDays({ ...state, warning, links: [{ ...links[0], link_status: LinkStatus.Active }] })).toBeNull();
  emit("LOGOUT", null);
  expect(incomingFamilyRequests(useFamilyCenter.getState())).toBe(0);
});

test("server prerequisites do not create a connection until the explicit request, and the request stays pending", async () => {
  const fixture = mockFamilyCenter(server);
  await fetchFamilyCenter();
  const { send } = await inspectFamilyConnection(U.nova.id, fixture.code, () => true);
  expect(useFamilyCenter.getState().links).toEqual([]);
  if (!send) throw new Error("Missing request action");
  const sent = send();
  await expect(send()).rejects.toMatchObject({ name: "InvalidStateError" });
  await sent;
  await expect(send()).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request.mock.calls.filter(([method]) => method === "POST")).toEqual([
    ["POST", "/users/@me/linked-users", null, { recipient_id: U.nova.id, code: fixture.code }],
  ]);
  expect(useFamilyCenter.getState().links[0]).toMatchObject({ user_id: U.nova.id, link_type: LinkType.Child, link_status: LinkStatus.Pending });
  expect(useFamilyCenter.getState().activity?.teen_audit_log).toBeUndefined();
  expect(getUser(U.nova.id)).toBeUndefined();
});

test.each(["requires_adult_verification", "verified_teen_blocked"] as const)("%s never submits a family link", async (prerequisites) => {
  const fixture = mockFamilyCenter(server);
  fixture.prerequisites = prerequisites;
  await fetchFamilyCenter();
  const { send, result } = await inspectFamilyConnection(U.nova.id, fixture.code, () => true);
  expect(result).toHaveProperty(prerequisites);
  expect(send).toBeNull();
  expect(fixture.links).toEqual([]);
});

test.each([
  { ready: false }, { ready: {}, requires_adult_verification: {} }, { ready: {}, verified_teen_blocked: {} },
  { ready: {}, teen_identity: U.milo }, { ready: {}, teen_identity: { id: U.nova.id } }, { unknown: {} },
])("malformed or conflicting prerequisites never expose a send action: %o", async (body) => {
  native.request.mockResolvedValueOnce({ status: 200, body });
  await expect(inspectFamilyConnection(U.nova.id, "private", () => true)).rejects.toThrow(/family connection/i);
  expect(native.request.mock.calls.map(([method]) => method)).toEqual(["GET"]);
});

test("closing, reauthenticating, or opening another invitation retires the original send action", async () => {
  const fixture = mockFamilyCenter(server);
  let open = true;
  const inspect = () => inspectFamilyConnection(U.nova.id, fixture.code, () => open);
  const first = await inspect(), second = await inspect();
  if (!first.send || !second.send) throw new Error("Missing request actions");
  await expect(first.send()).rejects.toMatchObject({ name: "AbortError" });
  useUserStore.setState({ authSession: { hash: "family-login" } });
  await expect(second.send()).rejects.toMatchObject({ name: "AbortError" });
  const third = await inspect();
  if (!third.send) throw new Error("Missing request action");
  open = false;
  await expect(third.send()).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request.mock.calls.map(([method]) => method)).toEqual(["GET", "GET", "GET"]);
});

test("a superseded read or write cannot publish eligibility or links for the new invitation", async () => {
  const fixture = mockFamilyCenter(server);
  const inspect = () => inspectFamilyConnection(U.nova.id, fixture.code, () => true);
  const finishRead = delayNextRequest(), first = inspect();
  const { send } = await inspect();
  finishRead({ status: 200, body: { ready: {} } });
  await expect(first).rejects.toMatchObject({ name: "AbortError" });
  if (!send) throw new Error("Missing request action");
  const finishWrite = delayNextRequest(), sent = send();
  fixture.prerequisites = "verified_teen_blocked";
  const blocked = await inspect();
  finishWrite({ status: 200, body: { linked_users: connected(LinkStatus.Pending).links, users: [U.nova] } });
  await expect(sent).rejects.toMatchObject({ name: "AbortError" });
  expect(blocked.send).toBeNull();
  expect(useFamilyCenter.getState().links).toEqual([]);
  expect(useFamilyCenter.getState().users.has(U.nova.id)).toBe(false);
});

test("an expired server invitation cannot be submitted", async () => {
  const fixture = mockFamilyCenter(server);
  fixture.expires = Date.now() - 1;
  await fetchFamilyCenter();
  const { result, send } = await inspectFamilyConnection(U.nova.id, fixture.code, () => true);
  expect(result).toHaveProperty("invalid_link_code");
  expect(send).toBeNull();
  expect(fixture.links).toEqual([]);
});

test.each([
  [0, "< 1 minute ago"], [59, "< 1 minute ago"], [60, "1 minute ago"], [3599, "59 minutes ago"],
  [3600, "1 hour ago"], [86399, "23 hours ago"], [86400, "yesterday"], [172799, "yesterday"],
  [172800, "2 days ago"], [604799, "6 days ago"], [604800, "on December 1, 2026"],
] as const)("family link timestamps use elapsed seconds (%i) and the most recent status change", (seconds, expected) => {
  const { links: [link] } = connected();
  const then = new Date(2026, 11, 1, 12).getTime(), now = then + seconds * 1000;
  const updated = { ...link, created_at: "2020-05-01T10:00:00Z", updated_at: new Date(then).toISOString() };
  expect(familyLinkTime(updated, now)).toBe(`Connected ${expected}`);
  expect(familyLinkTime({ ...updated, link_status: LinkStatus.Pending }, now)).toBe(`Request sent ${expected}`);
});

test.each([
  { teen_requires_parental_consent: true }, { updated_at: "2026-12-01T12:01:00Z" },
  { requestor_id: U.milo.id }, { link_type: LinkType.Parent }, { link_status: LinkStatus.Pending },
])("changed terms or replacement links retire an earlier disconnect confirmation (%o)", async (change) => {
  const fixture = connected();
  fixture.links[0].teen_requires_parental_consent = false;
  await fetchFamilyCenter();
  const reviewed = useFamilyCenter.getState().links[0];
  emit("USER_UPDATE", { id: ME.id, linked_users: [{ ...reviewed, ...change }] });
  await expect(changeFamilyConnection(reviewed, "disconnect", () => true)).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request.mock.calls.map(([method]) => method)).toEqual(["GET"]);
});

test("declining is still possible at the guardian limit, but accepting and cancelling are not", async () => {
  const fixture = connected(LinkStatus.Pending, LinkType.Parent);
  const pending = fixture.links[0];
  for (const { id } of [U.ada, U.milo, U.juno]) fixture.links.push({ ...pending, user_id: id, requestor_id: id, link_status: LinkStatus.Active });
  await fetchFamilyCenter();
  expect(canChangeFamilyConnection(pending, "accept")).toBe(false);
  expect(canChangeFamilyConnection(pending, "cancel")).toBe(false);
  await changeFamilyConnection(pending, "decline", () => true);
  expect(native.request.mock.calls.at(-1)?.slice(0, 4)).toEqual(["PATCH", "/users/@me/linked-users", null, { linked_user_id: pending.user_id, link_status: LinkStatus.Declined }]);
  expect(familyGuardianCount()).toBe(3);
});

test("an identical refresh preserves confirmation but closed dialogs and replacement logins cannot mutate private links", async () => {
  const fixture = connected(LinkStatus.Pending, LinkType.Parent);
  await fetchFamilyCenter();
  const reviewed = useFamilyCenter.getState().links[0];
  await fetchFamilyCenter();
  await expect(changeFamilyConnection(reviewed, "accept", () => false)).rejects.toMatchObject({ name: "AbortError" });
  const finish = delayNextRequest();
  const accepting = changeFamilyConnection(reviewed, "accept", () => true);
  useUserStore.setState({ authSession: { hash: "family-login" } });
  finish({ status: 200, body: [{ ...fixture.links[0], link_status: LinkStatus.Active }] });
  await expect(accepting).rejects.toMatchObject({ name: "AbortError" });
  expect(familyGuardianCount()).toBe(0);
});

test("accepting an incoming connection uses the server result and a rejection leaves it pending", async () => {
  const fixture = connected(LinkStatus.Pending, LinkType.Parent);
  await fetchFamilyCenter();
  fixture.failMutation = true;
  const reviewed = useFamilyCenter.getState().links[0];
  await expect(changeFamilyConnection(reviewed, "accept", () => true)).rejects.toMatchObject({ status: 403 });
  expect(useFamilyCenter.getState().links[0].link_status).toBe(LinkStatus.Pending);
  expect(messagePermissions(null).locked).toBe(false);
  fixture.failMutation = false;
  await changeFamilyConnection(reviewed, "accept", () => true);
  expect(useFamilyCenter.getState().links[0].link_status).toBe(LinkStatus.Active);
  expect(messagePermissions(null).locked).toBe(true);
  expect(messagePermissions("100").locked).toBe(false);
  expect(showDowntimeSettings()).toBe(true);
  await changeFamilyConnection(useFamilyCenter.getState().links[0], "disconnect", () => true);
  expect(messagePermissions(null).locked).toBe(false);
  expect(showDowntimeSettings()).toBe(false);
});

test("opening Notifications first hydrates the managed account's age once without fetching unrelated family activity", async () => {
  await initializeDowntimeSettings();
  expect(native.request).not.toHaveBeenCalled();
  const fixture = connected(LinkStatus.Active, LinkType.Parent);
  emit("USER_UPDATE", { id: ME.id, linked_users: fixture.links, username: ME.username });
  expect(showDowntimeSettings()).toBe(false);
  native.request.mockClear();
  await Promise.all([initializeDowntimeSettings(), initializeDowntimeSettings()]);
  expect(showDowntimeSettings()).toBe(true);
  await initializeDowntimeSettings();
  expect(native.request.mock.calls.map(([, path]) => path)).toEqual(["/family-center/@me"]);
});

test("unknown family age limits repeated fetches for 30 seconds, without leaking a previous session's cooldown", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(100_000);
  const fixture = connected(LinkStatus.Active, LinkType.Parent);
  fixture.age = null;
  await fetchFamilyCenter();
  fixture.age = "teen";
  now.mockReturnValue(130_000);
  await initializeDowntimeSettings();
  expect(showDowntimeSettings()).toBe(false);
  now.mockReturnValue(130_001);
  await initializeDowntimeSettings();
  expect(showDowntimeSettings()).toBe(true);
  useUserStore.setState({ authSession: { hash: "new-session" } });
  await fetchFamilyLinkedUsers();
  expect(showDowntimeSettings()).toBe(false);
  await initializeDowntimeSettings();
  expect(showDowntimeSettings()).toBe(true);
});

test("a sidebar revisit preserves the picked teen until 30 seconds after the last selection", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(100_000);
  const fixture = connected();
  fixture.links.push({ ...fixture.links[0], user_id: U.taro.id });
  fixture.activity.set(U.taro.id, { teen_user_id: U.taro.id, range_start_id: "1450000000000000000", totals: {}, actions: [], users: [U.taro], guilds: [] });
  await Promise.all([fetchFamilyCenter({ ifStale: true }), fetchFamilyCenter({ ifStale: true })]);
  now.mockReturnValue(115_000);
  const finish = delayNextRequest();
  const selection = fetchFamilyActivity(U.taro.id);
  now.mockReturnValue(135_000);
  await fetchFamilyCenter({ ifStale: true });
  finish(request("GET", `/family-center/${U.taro.id}/activity`, null, undefined));
  await selection;
  now.mockReturnValue(165_000);
  await fetchFamilyCenter({ ifStale: true });
  expect(selectedActivity().teen_audit_log?.teen_user_id).toBe(U.taro.id);
  expect(native.request.mock.calls.map(([, path]) => path)).toEqual(["/family-center/@me", `/family-center/${U.taro.id}/activity`]);
  now.mockReturnValue(165_001);
  await fetchFamilyCenter({ ifStale: true });
  expect(selectedActivity().teen_audit_log?.teen_user_id).toBe(U.nova.id);
});

test("only a resolved change in the signed-in verification class retires a reviewed household", async () => {
  connected();
  emit("USER_UPDATE", { id: ME.id, age_verification_status: 4 });
  await fetchFamilyCenter();
  await fetchFamilySettings(U.nova.id);
  selectFamilyTab("privacy");
  const reviewed = selectedActivity();
  native.request.mockClear();
  emit("USER_UPDATE", { id: U.nova.id, age_verification_status: 1 });
  emit("USER_UPDATE_PROFILE", { user: { id: ME.id, age_verification_status: 1 } });
  emit("USER_UPDATE", { id: ME.id, age_verification_status: 99999 });
  emit("USER_UPDATE", { id: ME.id, age_verification_status: 3 });
  await fetchFamilyCenter({ ifStale: true });
  expect(selectedActivity()).toBe(reviewed);
  expect(native.request).not.toHaveBeenCalled();
  const finish = delayNextRequest();
  const pending = updateFamilyConsent(U.nova.id, "personalization", true, () => true);
  emit("USER_UPDATE", { id: ME.id, age_verification_status: 2 });
  expect(useFamilyCenter.getState()).toMatchObject({ initialized: false, tab: "activity", activity: null, ageGroup: null });
  expect(useFamilyCenter.getState().settings.size).toBe(0);
  expect(native.request).toHaveBeenCalledTimes(1);
  await fetchFamilyCenter({ ifStale: true });
  expect(selectedActivity()).not.toBe(reviewed);
  finish({ status: 200, body: { personalization: { consented: true } } });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(useFamilyCenter.getState().consents.size).toBe(0);
});

test("an old snapshot cannot undo verification or drop a managed account's live guardian restrictions", async () => {
  const fixture = connected(LinkStatus.Active, LinkType.Parent);
  emit("USER_UPDATE", { id: ME.id, age_verification_status: 1 });
  await fetchFamilyCenter();
  const stale = request("GET", "/family-center/@me", null, undefined);
  const finish = delayNextRequest(), pending = fetchFamilyCenter();
  emit("USER_UPDATE", { id: ME.id, age_verification_status: 5 });
  expect(messagePermissions(null).locked).toBe(true);
  fixture.age = "unconfirmed";
  await fetchFamilyCenter({ ifStale: true });
  finish(stale);
  await pending;
  expect(useFamilyCenter.getState()).toMatchObject({ ageGroup: "unconfirmed", loading: false });
  expect(messagePermissions(null).locked).toBe(true);
});

test("a late acceptance cannot reinstate a connection revoked on another device", async () => {
  const fixture = connected(LinkStatus.Pending, LinkType.Parent);
  await fetchFamilyCenter();
  const finish = delayNextRequest();
  const accepting = changeFamilyConnection(useFamilyCenter.getState().links[0], "accept", () => true);
  const accepted = { ...fixture.links[0], link_status: LinkStatus.Active };
  fixture.links = [];
  emit("USER_UPDATE", { id: ME.id, linked_users: [] });
  finish({ status: 200, body: [accepted] });
  await expect(accepting).rejects.toMatchObject({ name: "AbortError" });
  expect(messagePermissions(null).locked).toBe(false);
  expect(useFamilyCenter.getState().links).toEqual([]);
});

test("new guardian profiles stay private and a late profile refresh cannot undo an unlink", async () => {
  const fixture = connected(LinkStatus.Active, LinkType.Parent);
  const finish = delayNextRequest();
  emit("USER_UPDATE", { id: ME.id, linked_users: fixture.links });
  expect(messagePermissions(null).locked).toBe(true);
  expect(native.request.mock.calls[0].slice(0, 2)).toEqual(["GET", "/users/@me/linked-users"]);
  emit("USER_UPDATE", { id: ME.id, linked_users: [] });
  finish({ status: 200, body: { linked_users: fixture.links, users: [U.nova] } });
  await vi.waitFor(() => expect(useFamilyCenter.getState().linksLoading).toBe(false));
  expect(messagePermissions(null).locked).toBe(false);
  expect(useFamilyCenter.getState().users.has(U.nova.id)).toBe(false);
  expect(getUser(U.nova.id)).toBeUndefined();
});

test("a same-size guardian replacement resolves known accounts locally and hydrates unknown ones without reading activity", async () => {
  const fixture = connected(LinkStatus.Active, LinkType.Parent);
  await fetchFamilyCenter();
  native.request.mockClear();
  const guardian = (id: string) => ({ ...fixture.links[0], user_id: id, requestor_id: id });
  emit("USER_UPDATE_PROFILE", { user: U.milo });
  emit("CURRENT_USER_UPDATE", { user: { id: ME.id, linked_users: [guardian(U.milo.id)] } });
  expect([...useFamilyCenter.getState().users.keys()]).toEqual([U.milo.id]);
  expect(native.request).not.toHaveBeenCalled();
  const finish = delayNextRequest();
  const replacement = guardian(U.ada.id);
  emit("USER_UPDATE", { id: ME.id, linked_users: [replacement] });
  expect(native.request.mock.calls.map(([, path]) => path)).toEqual(["/users/@me/linked-users"]);
  expect(useFamilyCenter.getState().users.size).toBe(0);
  finish({ status: 200, body: { linked_users: [replacement], users: [U.ada, U.nova] } });
  await vi.waitFor(() => expect(useFamilyCenter.getState().users.get(U.ada.id)?.username).toBe(U.ada.username));
  expect(useFamilyCenter.getState().users.has(U.nova.id)).toBe(false);
  expect(getUser(U.ada.id)).toBeUndefined();
  emit("USER_UPDATE", { id: ME.id, linked_users: [{ ...replacement, link_status: LinkStatus.Inactive }] });
  expect(useFamilyCenter.getState().users.size).toBe(0);
  expect(native.request).toHaveBeenCalledOnce();
});

test("pending-to-active gateway updates share the profile read without rolling back acceptance", async () => {
  const { links: [pending] } = connected(LinkStatus.Pending, LinkType.Parent);
  const finish = delayNextRequest();
  emit("USER_UPDATE", { id: ME.id, linked_users: [pending] });
  const link = { ...pending, link_status: LinkStatus.Active, updated_at: "2026-12-01T14:00:00Z" };
  emit("CURRENT_USER_UPDATE", { user: { id: ME.id, linked_users: [link] } });
  emit("USER_UPDATE", { id: ME.id, linked_users: [{ ...link }] });
  expect(native.request).toHaveBeenCalledOnce();
  finish({ status: 200, body: { linked_users: [pending], users: [U.nova] } });
  await vi.waitFor(() => expect(useFamilyCenter.getState().linksLoading).toBe(false));
  expect(useFamilyCenter.getState().users.get(link.user_id)?.username).toBe(U.nova.username);
  expect(useFamilyCenter.getState().links).toEqual([link]);
  expect(messagePermissions(null).locked).toBe(true);
});

test("resuming without READY reloads only account links and logout clears management", async () => {
  const fixture = connected(LinkStatus.Active, LinkType.Parent);
  emit("READY", { user: ME, guilds: [], session_id: "family-before", linked_users: fixture.links });
  expect(messagePermissions(null).locked).toBe(true);
  expect(showDowntimeSettings()).toBe(false);
  emit("CONNECTION_CLOSED", null);
  emit("CONNECTION_OPEN", null);
  await resumeGatewaySession(async () => "family-resumed");
  await vi.waitFor(() => expect(messagePermissions(null).locked).toBe(true));
  expect(native.request.mock.calls.map((call) => call[1])).toEqual(["/users/@me/linked-users"]);
  expect(messagePermissions(null).locked).toBe(true);
  expect(useFamilyCenter.getState().activity).toBeNull();
  expect(getUser(U.nova.id)).toBeUndefined();
  emit("LOGOUT", null);
  expect(messagePermissions(null).locked).toBe(false);
});

test.each(["unchanged", "replaced", "relinked", "closed"])("a renewed guardian chat checks the reviewed connection on demand (%s)", async (change) => {
  const fixture = connected(LinkStatus.Active, LinkType.Parent);
  await fetchFamilyCenter();
  native.request.mockClear();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "family-login" });
  expect(native.request).not.toHaveBeenCalled();
  if (change === "replaced") fixture.links[0].user_id = U.ada.id;
  if (change === "relinked") fixture.links[0].created_at = "2026-12-03T12:00:00Z";
  const finish = delayNextRequest();
  let open = true;
  const opening = messageFamilyGuardians(() => open);
  if (change === "closed") open = false;
  expect(native.request.mock.calls.map(([, path]) => path)).toEqual(["/users/@me/linked-users"]);
  native.request.mockResolvedValueOnce({ status: 200, body: { id: "98764", type: 1, recipient_ids: [U.nova.id] } });
  finish({ status: 200, body: { linked_users: fixture.links, users: [U.nova, U.ada] } });
  if (change === "unchanged") {
    await opening;
    expect(getChannel("98764")?.recipient_ids).toEqual([U.nova.id]);
    emit("CHANNEL_DELETE", { id: "98764" });
  } else {
    await expect(opening).rejects.toMatchObject({ name: "AbortError" });
    expect(native.request).toHaveBeenCalledOnce();
    expect(getChannel("98764")).toBeUndefined();
  }
});

test("a revoked guardian cannot receive a late private-channel transition", async () => {
  connected(LinkStatus.Active, LinkType.Parent);
  await fetchFamilyCenter();
  const finish = delayNextRequest(), dismiss = vi.fn();
  const opening = messageFamilyGuardians(() => true, dismiss);
  expect(native.request.mock.calls.at(-1)?.slice(0, 4)).toEqual(["POST", "/users/@me/channels", null, { recipients: [U.nova.id] }]);
  emit("USER_UPDATE", { id: ME.id, linked_users: [] });
  finish({ status: 200, body: { id: "98765", type: 1, recipient_ids: [U.nova.id] } });
  await expect(opening).rejects.toMatchObject({ name: "AbortError" });
  expect(dismiss).not.toHaveBeenCalled();
  expect(getChannel("98765")).toBeUndefined();
});

test.each(["reauth", "dismissed", "relinked", "added recipient"])("guardian chat discards a late response after %s", async (change) => {
  const fixture = connected(LinkStatus.Active, LinkType.Parent);
  await fetchFamilyCenter();
  const finish = delayNextRequest(), dismiss = vi.fn();
  let open = true;
  const opening = messageFamilyGuardians(() => open, dismiss);
  if (change === "reauth") useUserStore.setState({ authSession: { hash: "family-login" } });
  if (change === "dismissed") open = false;
  if (change === "relinked") {
    emit("USER_UPDATE", { id: ME.id, linked_users: [] });
    emit("USER_UPDATE", { id: ME.id, linked_users: fixture.links });
  }
  if (change === "added recipient") emit("CHANNEL_CREATE", { id: "98765", type: 3, recipient_ids: [U.nova.id, U.milo.id] });
  finish({ status: 200, body: { id: "98765", type: 1, recipients: [U.nova] } });
  await expect(opening).rejects.toMatchObject({ name: "AbortError" });
  expect(dismiss).not.toHaveBeenCalled();
  expect(getChannel("98765")?.recipient_ids).toEqual(change === "added recipient" ? [U.nova.id, U.milo.id] : undefined);
  expect(useFamilyCenter.getState().busy).toBeNull();
  emit("CHANNEL_DELETE", { id: "98765" });
});

test("a revoked guardian cannot be contacted on a challenge retry", async () => {
  connected(LinkStatus.Active, LinkType.Parent);
  await fetchFamilyCenter();
  const ticket = "offline-challenge";
  native.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket, methods: [{ type: "totp" }] } } });
  prompt.mockImplementationOnce(async (_challenge, verify) => {
    emit("USER_UPDATE", { id: ME.id, linked_users: [] });
    return verify({ ticket, mfa_type: "totp", data: "offline" });
  });
  await expect(messageFamilyGuardians(() => true)).rejects.toMatchObject({ name: "AbortError" });
  expect(prompt).toHaveBeenCalledOnce();
  expect(native.requestWithOptions).not.toHaveBeenCalled();
});

test.each([
  { type: 1, recipients: [U.ada] },
  { type: 1, recipient_ids: [U.nova.id], recipients: [U.ada] },
  { type: 1, recipient_ids: [U.nova.id], guild_id: "99" },
  { type: 1 }, { type: 3, recipient_ids: [U.nova.id] },
])("a response for another conversation is not cached or opened: %j", async (body) => {
  connected(LinkStatus.Active, LinkType.Parent);
  await fetchFamilyCenter();
  native.request.mockResolvedValueOnce({ status: 200, body: { id: "98765", ...body } });
  const dismiss = vi.fn();
  await expect(messageFamilyGuardians(() => true, dismiss)).rejects.toThrow("Unexpected guardian conversation");
  expect(getChannel("98765")).toBeUndefined();
  expect(dismiss).not.toHaveBeenCalled();
});

test("a single guardian opens the returned DM and reuses it without a second request", async () => {
  connected(LinkStatus.Active, LinkType.Parent);
  await fetchFamilyCenter();
  const dismiss = vi.fn();
  native.request.mockClear().mockResolvedValueOnce({ status: 200, body: { id: "98766", type: 1, recipients: [U.nova] } });
  await messageFamilyGuardians(() => true, dismiss);
  expect(getPath()).toBe("/channels/@me/98766");
  expect(getChannel("98766")?.recipient_ids).toEqual([U.nova.id]);
  await messageFamilyGuardians(() => true, dismiss);
  expect(dismiss).toHaveBeenCalledTimes(2);
  expect(native.request).toHaveBeenCalledTimes(1);
  emit("CHANNEL_DELETE", { id: "98766" });
});

test.each([ME.id, U.nova.id, "invalid"])("invalid guardian %s cannot create a group", async (id) => {
  const fixture = connected(LinkStatus.Active, LinkType.Parent);
  fixture.links.push({ ...fixture.links[0], user_id: id, requestor_id: id });
  await fetchFamilyCenter();
  native.request.mockClear();
  await expect(messageFamilyGuardians(() => true)).rejects.toMatchObject({ name: "InvalidStateError" });
  expect(native.request).not.toHaveBeenCalled();
});

test("guardian group matching ignores order, not duplicates or extra participants", async () => {
  const fixture = connected(LinkStatus.Active, LinkType.Parent);
  fixture.links.push({ ...fixture.links[0], user_id: U.ada.id, requestor_id: U.ada.id });
  await fetchFamilyCenter();
  const repeated = { id: "98767", type: 3, recipient_ids: [U.nova.id, U.nova.id] };
  emit("CHANNEL_CREATE", repeated);
  emit("CHANNEL_CREATE", { id: "98768", type: 3, recipient_ids: [U.ada.id, U.nova.id, U.milo.id] });
  native.request.mockClear().mockResolvedValueOnce({ status: 200, body: repeated });
  await expect(messageFamilyGuardians(() => true)).rejects.toThrow("Unexpected guardian conversation");
  expect(native.request).toHaveBeenCalledWith("POST", "/users/@me/channels", null, { recipients: [U.nova.id, U.ada.id] });
  emit("CHANNEL_CREATE", { id: "98769", type: 3, recipient_ids: [U.ada.id, U.nova.id] });
  await messageFamilyGuardians(() => true);
  expect(getPath()).toBe("/channels/@me/98769");
  expect(native.request).toHaveBeenCalledTimes(1);
  for (const id of ["98767", "98768", "98769"]) emit("CHANNEL_DELETE", { id });
});

test("an outgoing request cannot be approved by its sender", async () => {
  connected(LinkStatus.Pending);
  await fetchFamilyCenter();
  const reviewed = useFamilyCenter.getState().links[0];
  await expect(changeFamilyConnection(reviewed, "accept", () => true)).rejects.toMatchObject({ name: "AbortError" });
  await changeFamilyConnection(reviewed, "cancel", () => true);
  expect(useFamilyCenter.getState().links).toEqual([]);
});

test("disconnect clears the previous teen's activity but keeps My Family open", async () => {
  connected();
  await fetchFamilyCenter();
  selectFamilyTab("requests");
  await changeFamilyConnection(useFamilyCenter.getState().links[0], "disconnect", () => true);
  expect(useFamilyCenter.getState()).toMatchObject({ tab: "requests", activity: null });
});

test("pagination retains its server range, appends unseen actions and revokes access after disconnection", async () => {
  const fixture = connected();
  fixture.activity.set(U.nova.id, { teen_user_id: U.nova.id, range_start_id: "1450000000000000000", totals: { 3: 6 }, actions: Array.from({ length: 6 }, (_, index) => ({ event_id: String(1460000000000000000n - BigInt(index)), display_type: 3 as const, entity_id: U.milo.id })), users: [U.nova, U.milo], guilds: [] });
  await fetchFamilyCenter();
  expect(useFamilyCenter.getState().activity?.teen_audit_log?.actions).toHaveLength(4);
  await fetchMoreFamilyActivity(3);
  expect(useFamilyCenter.getState().activity?.teen_audit_log?.actions.map((action) => action.event_id)).toEqual(["1460000000000000000", "1459999999999999999", "1459999999999999998", "1459999999999999997", "1459999999999999996", "1459999999999999995"]);
  await changeFamilyConnection(useFamilyCenter.getState().links[0], "disconnect", () => true);
  expect(useFamilyCenter.getState().activity).toBeNull();
  await expect(fetchFamilyActivity(U.nova.id)).rejects.toMatchObject({ name: "AbortError" });
});

test("losing the final guardian clears the teen's audit log and a delayed overview cannot restore it on relink", async () => {
  const fixture = connected(LinkStatus.Active, LinkType.Parent);
  fixture.activity.set(ME.id, { teen_user_id: ME.id, range_start_id: "1450000000000000000", users: [U.kai], guilds: [], actions: [] });
  await fetchFamilyCenter();
  expect(useFamilyCenter.getState().activity?.teen_audit_log?.users).toEqual([U.kai]);
  const previous = request("GET", "/family-center/@me", null, undefined);
  const finish = delayNextRequest(), overview = fetchFamilyCenter();
  emit("USER_UPDATE", { id: ME.id, linked_users: [] });
  expect(useFamilyCenter.getState().activity).toBeNull();
  emit("USER_UPDATE", { id: ME.id, linked_users: fixture.links });
  finish(previous);
  await overview;
  expect(useFamilyCenter.getState()).toMatchObject({ loading: false, activity: null });
  expect(getUser(U.kai.id)).toBeUndefined();
});

test("a replaced link retires a pending teen selection even if the same account reconnects before the reply", async () => {
  const fixture = connected();
  await fetchFamilyCenter();
  await fetchFamilySettings(U.nova.id);
  const previous = request("GET", `/family-center/${U.nova.id}/activity`, null, undefined);
  const finish = delayNextRequest(), loading = fetchFamilyActivity(U.nova.id);
  emit("USER_UPDATE", { id: ME.id, linked_users: [{ ...fixture.links[0], created_at: "2026-12-03T22:00:00Z" }] });
  expect(useFamilyCenter.getState().loadingTeenId).toBeNull();
  expect(useFamilyCenter.getState().settings.size).toBe(0);
  finish(previous);
  await loading;
  expect(useFamilyCenter.getState().activity).toBeNull();
});

test("a failed selection survives a quiet refresh but not a replacement link to the same account", async () => {
  const fixture = connected();
  const earlier = { ...fixture.links[0], user_id: U.taro.id, updated_at: "2026-12-01T10:00:00Z" };
  fixture.links.push(earlier);
  await fetchFamilyCenter();
  expect(useFamilyCenter.getState().links.map((link) => link.user_id)).toEqual([U.taro.id, U.nova.id]);
  expect(selectedActivity().teen_audit_log?.teen_user_id).toBe(U.nova.id);
  await expect(fetchFamilyActivity(U.taro.id)).rejects.toMatchObject({ status: 403 });
  await fetchFamilyCenter({ background: true });
  expect(useFamilyCenter.getState()).toMatchObject({ failedTeenId: U.taro.id, activity: null });
  emit("USER_UPDATE", { id: ME.id, linked_users: [fixture.links[0], { ...earlier, created_at: "2026-12-02T00:00:00Z" }] });
  expect(useFamilyCenter.getState().failedTeenId).toBeNull();
});

test("a late overview failure cannot replace a newer member's activity with a global error", async () => {
  connected();
  await fetchFamilyCenter();
  const finish = delayNextRequest(), overview = fetchFamilyCenter();
  await fetchFamilyActivity(U.nova.id);
  finish(fail(503, 0, "Offline"));
  await expect(overview).rejects.toMatchObject({ status: 503 });
  expect(useFamilyCenter.getState()).toMatchObject({ loading: false, error: null, activity: { teen_audit_log: { teen_user_id: U.nova.id } } });
});

test("the first overview cannot publish an earlier connection's audit log or products after a relink", async () => {
  const { links, activity } = connected();
  const log = activity.get(U.nova.id);
  if (!log) throw new Error("Missing audit log");
  log.gifts = [{ entitlement_id: "old", sku_id: "101", offered_at: "2026-12-01T08:30:00Z", claimed: false }];
  const previous = request("GET", "/family-center/@me", null, undefined);
  const finish = delayNextRequest(), overview = fetchFamilyCenter();
  links[0] = { ...links[0], created_at: "2026-12-02T12:00:00Z" };
  emit("USER_UPDATE", { id: ME.id, linked_users: links });
  finish(previous);
  await overview;
  expect(useFamilyCenter.getState().activity).toBeNull();
  expect(native.request.mock.calls.map(([, path]) => path)).not.toContain("/collectibles-products/101");
});

test("activity profiles cannot rename household members or follow a teen switch", async () => {
  const fixture = connected();
  fixture.links.push({ ...fixture.links[0], user_id: U.taro.id });
  const log = fixture.activity.get(U.nova.id);
  if (!log) throw new Error("Missing audit log");
  log.users = [U.milo, { ...U.taro, username: "audit-only" }];
  fixture.activity.set(U.taro.id, { ...log, teen_user_id: U.taro.id, users: [U.taro] });
  await fetchFamilyCenter();
  expect(useFamilyCenter.getState().users.get(U.taro.id)?.username).toBe(U.taro.username);
  expect(useFamilyCenter.getState().users.has(U.milo.id)).toBe(false);
  await fetchFamilyActivity(U.taro.id);
  expect(useFamilyCenter.getState().activity?.teen_audit_log?.users).toEqual([U.taro]);
  expect(getUser(U.milo.id)).toBeUndefined();
});

test("activity compacts whole overview prices only, retaining the detailed price and atomic units", () => {
  vi.stubGlobal("navigator", { language: "en-US" });
  expect(familyMoney({ amount: 1000, currency: "usd" })).toBe("$10.00");
  expect(familyMoney({ amount: 1000, currency: "usd" }, true)).toBe("$10");
  expect(familyMoney({ amount: 900, currency: "usd" }, true)).toBe("$9.00");
  expect(familyMoney({ amount: 1050, currency: "usd" }, true)).toBe("$10.50");
  expect(familyMoney({ amount: 3100, currency: "jpy" })).toBe("¥3,100");
  expect(familyMoney({ amount: 1200, currency: "discord_orb" })).toBe("1200");
});

test("activity uses net SKU totals and prioritizes positive Nitro, not a refunded plan or a boost", () => {
  const item = (invoice_items: FamilyInvoice["invoice_items"]) => familyInvoiceItem({ id: "1", currency: "usd", total: 500, invoice_items });
  const nitro = { subscription_plan_id: "511651880837840896", amount: 999 };
  const boost = { subscription_plan_id: "590665532894740483", amount: 400 };
  const shop = { sku_id: "3", amount: 220 };
  expect(item([boost, shop, nitro])).toEqual(nitro);
  expect(item([boost, shop, nitro, { ...nitro, amount: -999 }, shop])).toEqual(shop);
  expect(item([shop, boost, { ...boost, amount: -400 }, { ...shop, amount: -220 }])).toEqual(shop);
  expect(item([])).toBeUndefined();
});

test("more activity keeps identical IDs in distinct sections, ignores repeats and never doubles gift prices", async () => {
  const fixture = connected();
  const prior = { event_id: "1460000000000000000", display_type: 3 as const, entity_id: U.milo.id };
  const gift = { entitlement_id: "gift", offered_at: "2026-12-01T00:00:00Z", claimed: false, price: { amount: 399, currency: "usd" } };
  const log: FamilyActivity = {
    teen_user_id: U.nova.id, range_start_id: "1450000000000000000", totals: { 3: 7, 8: 2 },
    actions: [prior, prior, { ...prior, display_type: 8, entity_id: gift.entitlement_id }], users: [U.milo], guilds: [], gifts: [gift, gift],
  };
  fixture.activity.set(U.nova.id, log);
  await fetchFamilyCenter();
  const next = { ...prior, event_id: "1459999999999999999", entity_id: U.juno.id };
  const page = { ...log, actions: [{ ...prior, entity_id: U.kai.id }, next], users: [U.juno], gifts: [{ ...gift, claimed: true }] };
  const response = { status: 200, body: { teen_audit_log: page } };
  native.request.mockResolvedValueOnce(response);
  expect(await fetchMoreFamilyActivity(3)).toBe(true);
  const merged = useFamilyCenter.getState().activity?.teen_audit_log;
  expect(merged?.actions).toEqual([prior, log.actions[2], next]);
  expect(merged?.gifts).toEqual([{ ...gift, claimed: true }]);
  expect(familyGiftValue(merged?.gifts)).toEqual(gift.price);
  expect(merged?.users).toEqual([U.milo, U.juno]);
  expect(useFamilyCenter.getState().users.has(U.juno.id)).toBe(false);
  native.request.mockResolvedValueOnce(response);
  expect(await fetchMoreFamilyActivity(3)).toBe(false);
  expect(native.request.mock.calls.at(-1)?.[1]).toBe(`/family-center/more-activity/${U.nova.id}/3/${log.range_start_id}/${next.event_id}`);
  const unpriced = { ...gift, price: undefined };
  expect(familyGiftValue([unpriced])).toBeUndefined();
  expect(familyGiftValue([gift, unpriced, gift])).toEqual({ currency: "usd", amount: 798 });
  expect(familyGiftValue([gift, { ...gift, price: { amount: 399, currency: "cad" } }])).toBeUndefined();
  expect(gift.price.amount).toBe(399);
});

test("activity never looks up an unselected SKU or publishes product data after connection revocation", async () => {
  const fixture = connected();
  const log = fixture.activity.get(U.nova.id);
  if (!log) throw new Error("Missing audit log");
  log.invoices = [{ id: "1", total: 600, currency: "usd", invoice_items: [{ sku_id: "101", amount: 200 }, { sku_id: "102", amount: 400 }] }];
  const root = request("GET", "/family-center/@me", null, undefined);
  native.request.mockResolvedValueOnce(root);
  const finish = delayNextRequest();
  const started = fetchFamilyCenter();
  await vi.waitFor(() => expect(native.request.mock.calls.at(-1)?.[1]).toBe("/collectibles-products/102"));
  expect(native.request.mock.calls.map((call) => call[1])).toEqual(["/family-center/@me", "/collectibles-products/102"]);
  emit("USER_UPDATE", { id: ME.id, linked_users: [] });
  finish({ status: 200, body: { sku_id: "102", type: 0, name: "Private item" } });
  await started;
  expect(useFamilyCenter.getState().activity).toBeNull();
  expect(useFamilyCenter.getState().products.size).toBe(0);
});

test("retrying products fetches only missing SKUs in the selected log and never the default child", async () => {
  const fixture = connected();
  fixture.links.push({ ...fixture.links[0], user_id: U.taro.id });
  fixture.activity.set(U.taro.id, {
    teen_user_id: U.taro.id, range_start_id: "1450000000000000000", totals: {}, actions: [], users: [U.taro], guilds: [],
    gifts: ["101", "102"].map((id) => ({ entitlement_id: id, sku_id: id, offered_at: "2026-12-02T08:30:00Z", claimed: false })),
  });
  await fetchFamilyCenter();
  native.request.mockResolvedValueOnce(request("GET", `/family-center/${U.taro.id}/activity`, null, undefined))
    .mockResolvedValueOnce({ status: 200, body: { sku_id: "101", name: "Aurora" } })
    .mockResolvedValueOnce(fail(503, 0, "Offline"));
  await fetchFamilyActivity(U.taro.id);
  const log = selectedActivity().teen_audit_log;
  if (!log) throw new Error("Missing audit log");
  expect(useFamilyCenter.getState().productError).toBe(true);
  const finish = delayNextRequest();
  const retry = retryFamilyProducts(log);
  await retryFamilyProducts(log);
  expect(native.request.mock.calls.map(([, path]) => path)).toEqual([
    "/family-center/@me", `/family-center/${U.taro.id}/activity`, "/collectibles-products/101", "/collectibles-products/102", "/collectibles-products/102",
  ]);
  finish({ status: 200, body: { sku_id: "102", name: "Starlight" } });
  await retry;
  expect(selectedActivity().teen_audit_log).toBe(log);
  expect(useFamilyCenter.getState().products.get("102")?.name).toBe("Starlight");
  expect(useFamilyCenter.getState().productError).toBe(false);
  await fetchFamilyActivity(U.nova.id);
  await retryFamilyProducts(log);
  expect(native.request.mock.calls.at(-1)?.[1]).toBe(`/family-center/${U.nova.id}/activity`);
  expect(useFamilyCenter.getState().products.size).toBe(0);
});

test("a fresh overview supersedes an earlier page, even for the same person and date range", async () => {
  const fixture = connected();
  const log = fixture.activity.get(U.nova.id);
  if (!log) throw new Error("Missing audit log");
  const first = { event_id: "1460000000000000000", display_type: 3 as const, entity_id: U.milo.id };
  log.actions = [first];
  await fetchFamilyCenter();
  const finish = delayNextRequest();
  const page = fetchMoreFamilyActivity(3);
  log.actions = [{ ...first, event_id: "1460000000000000001", entity_id: U.juno.id }];
  await fetchFamilyCenter();
  finish({ status: 200, body: { teen_audit_log: { ...log, actions: [first] } } });
  await expect(page).rejects.toMatchObject({ name: "AbortError" });
  expect(useFamilyCenter.getState().activity?.teen_audit_log?.actions).toEqual(log.actions);
});

test("parent settings preserve unedited fields, represent false wrappers and only change after server acceptance", async () => {
  const fixture = connected();
  await fetchFamilyCenter();
  await fetchFamilySettings(U.nova.id);
  await updateFamilySettings(U.nova.id, "privacy", { defaultGuildsRestrictedV2: true }, () => true);
  await updateFamilySettings(U.nova.id, "privacy", { quests3pDataOptedOut: true }, () => true);
  await updateFamilySettings(U.nova.id, "privacy", { dropsOptedOut: true }, () => true);
  expect(useFamilyCenter.getState().settings.get(U.nova.id)?.privacy).toMatchObject({ defaultGuildsRestrictedV2: true, friendSourceFlags: 14, defaultMessageRequestRestricted: false, dropsOptedOut: true, quests3pDataOptedOut: true });
  expect(messagePermissions(null)).toMatchObject({ messages: true, locked: false });
  fixture.failMutation = true;
  await expect(updateFamilySettings(U.nova.id, "privacy", { friendSourceFlags: 6 }, () => true)).rejects.toMatchObject({ status: 403 });
  expect(useFamilyCenter.getState().settings.get(U.nova.id)?.privacy?.friendSourceFlags).toBe(14);
  fixture.failMutation = false;
  await updateFamilyConsent(U.nova.id, "personalization", true, () => true);
  expect(useFamilyCenter.getState().consents.get(U.nova.id)?.personalization?.consented).toBe(true);
});

test("an omitted default uint64 is zero inside a spending limit, not permission to spend", () => {
  const block = settingsProto({ safetySettings: { spendingLimitSettings: { oneTimePurchaseLimit: { currency: "usd" } } } });
  const off = settingsProto({ safetySettings: { spendingLimitSettings: {} } });
  expect(decodeFamilySettings(block).safetySettings?.spendingLimitSettings?.oneTimePurchaseLimit).toEqual({ currency: "usd", amount: "0" });
  expect(decodeFamilySettings(off).safetySettings?.spendingLimitSettings?.oneTimePurchaseLimit).toBeUndefined();
});

test("clearing a cap and blocking all purchases are distinct, and unrelated subscription permission is preserved", async () => {
  connected();
  await fetchFamilyCenter();
  await fetchFamilySettings(U.nova.id);
  const set = (changes: Record<string, unknown>) => updateFamilySettings(U.nova.id, "safetySettings", changes, () => true);
  const safety = () => useFamilyCenter.getState().settings.get(U.nova.id)?.safetySettings;
  const blocked = { oneTimePurchaseLimit: { currency: "usd", amount: "0" } };
  await set({ spendingLimitSettings: blocked });
  expect(safety()).toEqual({ spendingLimitSettings: blocked, subscriptionPurchasesAllowed: false });
  await set({ subscriptionPurchasesAllowed: true });
  expect(safety()).toEqual({ spendingLimitSettings: blocked, subscriptionPurchasesAllowed: true });
  await set({ spendingLimitSettings: {} });
  await fetchFamilySettings(U.nova.id);
  expect(safety()).toEqual({ spendingLimitSettings: {}, subscriptionPurchasesAllowed: true });
});

test("an untouched cap keeps hidden fractions and all unsigned 64-bit digits", () => {
  const cap = { amount: "1250", currency: "usd" };
  expect(capInput(cap)).toBe("12");
  expect(capAmount(null, cap.amount, cap.currency)).toBe("1250");
  expect(capAmount("12", cap.amount, cap.currency)).toBe("1200");
  expect(capAmount("", cap.amount, cap.currency)).toBeNull();
  expect(capAmount("000", undefined, "usd")).toBe("0");
  expect(capAmount("10", undefined, "JpY")).toBe("10");
  expect(capAmount("10", undefined, "bhd")).toBe("10000");
  expect(capAmount("18446744073709551615", undefined, "jpy")).toBe("18446744073709551615");
  expect(capAmount("18446744073709551616", undefined, "jpy")).toBeUndefined();
  expect(capAmount("184467440737095517", undefined, "usd")).toBeUndefined();
  expect(capDisplay({ amount: "9007199254740993", currency: "usd" }, 0, true).text).toBe("$90,071,992,547,409.93 / Month");
});

test("monthly labels distinguish disabled, blocked, spent, and the ten-unit remaining threshold", () => {
  const label = (amount: number, spent: number, extended = true) => capDisplay({ amount, currency: "USD" }, spent, extended);
  expect(capDisplay(null, 0, true)).toEqual({ text: "Off" });
  expect(label(0, 0, false).detail).toBe("Spending blocked");
  expect(label(0, 0)).toEqual({ text: "$0 / Month", detail: "Spending disabled", warning: false });
  expect(label(1450, 449)).toEqual({ text: "$14.50 / Month" });
  expect(label(1450, 450)).toEqual({ text: "$14.50 / Month", detail: "$10 left", warning: true });
  expect(label(1450, 1449).detail).toBe("$0.01 left");
  expect(label(1450, 1450)).toEqual({ text: "$14.50 / Month", detail: "Spent", warning: false });
  expect(label(1450, 2000).detail).toBe("Spent");
  expect(capDisplay({ amount: 110, currency: "jpy" }, 100, true).detail).toBe("¥10 left");
});

test("late settings cannot replace a different teen's controls, even on a failed or repeated read", async () => {
  const fixture = connected();
  fixture.links.push({ ...fixture.links[0], user_id: U.taro.id });
  fixture.activity.set(U.taro.id, { teen_user_id: U.taro.id, range_start_id: "1450000000000000000", totals: {}, actions: [], users: [U.taro], guilds: [] });
  await fetchFamilyCenter();
  const finish = delayNextRequest();
  const old = Promise.allSettled([fetchFamilySettings(U.nova.id), fetchFamilySettings(U.nova.id)]);
  await Promise.resolve();
  await fetchFamilyActivity(U.taro.id);
  await fetchFamilySettings(U.taro.id);
  finish({ status: 403, body: { message: "private" } });
  expect(await old).toMatchObject([{ status: "rejected", reason: { name: "AbortError" } }, { status: "rejected", reason: { name: "AbortError" } }]);
  expect(native.request.mock.calls.filter(([, path]) => path.endsWith("/settings-and-consents")).map(([, path]) => path))
    .toEqual([`/family-center/${U.nova.id}/settings-and-consents`, `/family-center/${U.taro.id}/settings-and-consents`]);
  expect(useFamilyCenter.getState().settingsError).toBeNull();
  expect([...useFamilyCenter.getState().settings.keys()]).toEqual([U.taro.id]);
  await expect(updateFamilyConsent(U.nova.id, "personalization", true, () => true)).rejects.toMatchObject({ name: "AbortError" });
  await updateFamilySettings(U.taro.id, "safetySettings", { subscriptionPurchasesAllowed: true }, () => true);
  await updateFamilyConsent(U.taro.id, "personalization", true, () => true);
  await fetchFamilyActivity(U.nova.id);
  await fetchFamilySettings(U.nova.id);
  expect(useFamilyCenter.getState().settings.get(U.nova.id)?.safetySettings?.subscriptionPurchasesAllowed).toBe(false);
  expect(useFamilyCenter.getState().consents.get(U.nova.id)?.personalization?.consented).toBe(false);
});

test("unmounted controls and superseded settings or consent replies cannot change guardian state", async () => {
  connected();
  await fetchFamilyCenter();
  await fetchFamilySettings(U.nova.id);
  const change = (open: boolean) => updateFamilySettings(U.nova.id, "safetySettings", { subscriptionPurchasesAllowed: true }, () => open);
  await expect(change(false)).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request.mock.calls.some(([method]) => method === "PATCH")).toBe(false);
  const finish = delayNextRequest(), saving = change(true);
  await fetchFamilySettings(U.nova.id);
  finish({ status: 200, body: { settings: settingsProto({ safetySettings: { subscriptionPurchasesAllowed: true } }) } });
  await expect(saving).rejects.toMatchObject({ name: "AbortError" });
  expect(useFamilyCenter.getState().settings.get(U.nova.id)?.safetySettings?.subscriptionPurchasesAllowed).toBe(false);
  const finishConsent = delayNextRequest(), pending = updateFamilyConsent(U.nova.id, "personalization", true, () => true);
  useUserStore.setState({ authSession: { hash: "family-login" } });
  finishConsent({ status: 200, body: { personalization: { consented: true } } });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(useFamilyCenter.getState().settings.size).toBe(0);
  expect(useFamilyCenter.getState().consents.size).toBe(0);
});

test("only active guardians count for unconfirmed downtime and a changed relationship revokes saved teen controls", async () => {
  const fixture = connected();
  await fetchFamilyCenter();
  await fetchFamilySettings(U.nova.id);
  selectFamilyTab("content");
  const guardian = { ...fixture.links[0], link_type: LinkType.Parent };
  emit("USER_UPDATE", { id: ME.id, linked_users: [guardian, { ...guardian, user_id: U.milo.id, link_status: LinkStatus.Pending }] });
  expect(useFamilyCenter.getState().tab).toBe("activity");
  expect(useFamilyCenter.getState().settings.size).toBe(0);
  expect(familyGuardianCount()).toBe(1);
  expect(showDowntimeSettings()).toBe(false);
  useFamilyCenter.setState({ ageGroup: "unconfirmed" });
  expect(showDowntimeSettings()).toBe(true);
  await expect(updateFamilySettings(U.nova.id, "privacy", { friendSourceFlags: 6 }, () => true)).rejects.toMatchObject({ name: "AbortError" });
});

test("disabling a teen's message requests checks the acting account's age, never the teen's", async () => {
  connected();
  emit("USER_UPDATE", { id: ME.id, age_verification_status: 1 });
  await fetchFamilyCenter();
  await fetchFamilySettings(U.nova.id);
  useDataRestrictions.setState({ ageGates: 4 });
  await expect(updateFamilySettings(U.nova.id, "privacy", { defaultMessageRequestRestricted: true }, () => true)).rejects.toMatchObject({ name: "NotAllowedError" });
  expect(native.request.mock.calls.some(([method]) => method === "PATCH")).toBe(false);
  emit("USER_UPDATE", { id: ME.id, age_verification_status: 4 });
  await expect(updateFamilySettings(U.nova.id, "privacy", { defaultMessageRequestRestricted: true }, () => true)).rejects.toMatchObject({ name: "AbortError" });
  await fetchFamilyCenter({ ifStale: true });
  await fetchFamilySettings(U.nova.id);
  await updateFamilySettings(U.nova.id, "privacy", { defaultMessageRequestRestricted: true }, () => true);
  expect(useFamilyCenter.getState().settings.get(U.nova.id)?.privacy?.defaultMessageRequestRestricted).toBe(true);
});

test.each([[0, 2, 2], [1, 2, 3], [2, 3, 3]])("parent edits preserve legacy explicit DM choices for filter %i and always blur servers", (legacy, friends, others) => {
  const { textAndImages } = decodeFamilySettings(encodeFamilySettings({ textAndImages: { explicitContentFilter: legacy, explicitContentSettings: { explicitContentGuilds: 1 } } }));
  const values = familyMediaValues("explicit", textAndImages);
  expect(values).toEqual({ friends, others, servers: 2 });
  expect(familyMediaValues("gore", textAndImages)).toEqual({ friends: 2, others: 3, servers: 2 });
  const patch = sensitiveMediaPatch("explicit", values, "others", 3);
  expect(decodeFamilySettings(encodeFamilySettings(patch)).textAndImages?.explicitContentSettings).toEqual({ explicitContentFriendDm: friends, explicitContentNonFriendDm: 3, explicitContentGuilds: 2 });
});

const bedtime = { label: "", enabled: true, days: [1, 2], start_time: scheduleTime(1320), end_time: scheduleTime(420) };
function selectedActivity() {
  const { activity } = useFamilyCenter.getState();
  if (!activity) throw new Error("Missing selected teen");
  return activity;
}
function currentRules() {
  const { restricted_schedule } = selectedActivity();
  if (!restricted_schedule) throw new Error("Missing schedule");
  return restricted_schedule.rules;
}

test("time search offers AM and PM, preserves non-grid selections and rejects invalid hours and minutes", () => {
  const { time } = scheduleLabels();
  const values = (query: string) => scheduleChoices(800, query, time).map((choice) => Number(choice.value));
  expect(values("")).toContain(800);
  expect(values("1:3")).toEqual([90, 810]);
  expect(values("12:09")).toEqual([9, 729]);
  expect(values("23:55")).toEqual([1435]);
  expect(values("24:05")).toEqual([]);
  expect(values("4:63")).toEqual([]);
  expect(values("0:0")).toEqual([0]);
  expect(scheduleTime(1435)).toEqual({ hours: 23, minutes: 55, seconds: 0, nanos: 0 });
});

test("end times follow the start through midnight and show elapsed durations", () => {
  const { time } = scheduleLabels();
  const ends = scheduleChoices(420, "", time, 1410);
  expect(ends.slice(0, 3).map(({ value, duration }) => [value, duration])).toEqual([["0", "0.5 hrs"], ["30", "1 hr"], ["60", "1.5 hrs"]]);
  expect(ends.at(-1)?.value).toBe("1380");
  expect(ends.find((entry) => entry.value === "420")?.duration).toBe("7.5 hrs");
  expect(scheduleChoices(420, "2:16", time, 780).map(({ value }) => value)).toEqual(["856", "136"]);
});

test("repeats and overlap alerts are Sunday-first and include disabled rules but not the edited rule", () => {
  const { repeat } = scheduleLabels();
  expect(repeat([6, 7])).toBe("Weekends");
  expect(repeat([3, 5, 1, 4, 2])).toBe("Weekdays");
  expect(repeat([1, 2, 3, 4, 5, 6, 7])).toBe("Every day");
  expect(repeat([6, 3, 7])).toBe("Sun, Wed, Sat");
  const rules = [{ ...bedtime, rule_id: "one" }, { ...bedtime, enabled: false, rule_id: "two", days: [7, 5, 6] }];
  const days = [6, 7, 3, 1, 2];
  expect(scheduleConflicts(days, rules).map(({ index, rule }) => [index, rule.rule_id])).toEqual([[0, "two"], [1, "one"], [2, "one"], [6, "two"]]);
  expect(scheduleConflicts(days, rules, "two").map(({ index }) => index)).toEqual([1, 2]);
});

test("schedule changes apply returned replacements, toggle only enabled, and never reuse a removed rule id", async () => {
  connected();
  await fetchFamilyCenter();
  const edit = (change: Parameters<typeof changeFamilySchedule>[1]) => changeFamilySchedule(selectedActivity(), change, () => true);
  await edit({ kind: "save", rule: bedtime });
  const id = currentRules()[0].rule_id;
  await edit({ kind: "save", rule: { ...bedtime, days: [2, 3], start_time: scheduleTime(1380), end_time: scheduleTime(480) } });
  expect(currentRules().map((rule) => rule.days)).toEqual([[1], [2, 3]]);
  await edit({ kind: "toggle", id, enabled: false });
  expect(native.request.mock.calls.at(-1)?.slice(0, 4)).toEqual(["PATCH", `/family-center/${U.nova.id}/restricted-schedule/rules/${id}`, null, { enabled: false }]);
  expect(currentRules().find((rule) => rule.rule_id === id)).toMatchObject({ ...bedtime, enabled: false, days: [1] });
  await edit({ kind: "save", id, rule: { ...bedtime, days: [4], start_time: scheduleTime(1415) } });
  expect(currentRules().find((rule) => rule.rule_id === id)?.start_time).toEqual({ hours: 23, minutes: 35, seconds: 0, nanos: 0 });
  await edit({ kind: "delete", id });
  await edit({ kind: "save", rule: { ...bedtime, days: [5] } });
  expect(currentRules().map((rule) => rule.days)).toEqual([[2, 3], [5]]);
  await expect(edit({ kind: "toggle", id, enabled: true })).rejects.toMatchObject({ name: "AbortError" });
});

test("schedule confirmations cannot cross identities or follow the selected family member", async () => {
  const fixture = connected();
  fixture.links.push({ ...fixture.links[0], user_id: U.taro.id });
  fixture.activity.set(U.taro.id, { teen_user_id: U.taro.id, range_start_id: "1450000000000000000", totals: {}, actions: [], users: [U.taro], guilds: [] });
  await fetchFamilyCenter();
  const nova = selectedActivity();
  await expect(changeFamilySchedule(nova, { kind: "save", rule: bedtime }, () => false)).rejects.toMatchObject({ name: "AbortError" });
  await changeFamilySchedule(nova, { kind: "save", rule: bedtime }, () => true);
  const updated = selectedActivity(), id = currentRules()[0].rule_id;
  await fetchFamilyActivity(U.taro.id);
  await expect(changeFamilySchedule(updated, { kind: "delete", id }, () => true)).rejects.toMatchObject({ name: "AbortError" });
  expect(currentRules()).toEqual([]);
  emit("USER_RESTRICTED_SCHEDULE_UPDATE", { userId: U.nova.id, restrictedSchedule: updated.restricted_schedule });
  expect(currentRules()).toEqual([]);
  await fetchFamilyActivity(U.nova.id);
  expect(currentRules()[0]).toMatchObject(bedtime);
  const finish = delayNextRequest();
  const pending = changeFamilySchedule(selectedActivity(), { kind: "save", rule: bedtime }, () => true);
  useUserStore.setState({ authSession: { hash: "family-login" } });
  finish({ status: 200, body: { rules: [] } });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(useFamilyCenter.getState().activity).toBeNull();
  await fetchFamilyCenter();
  expect(currentRules()[0]).toMatchObject(bedtime);
});

test("a newer server schedule retires unsubmitted changes and wins over an in-flight write and an older family snapshot", async () => {
  connected();
  await fetchFamilyCenter();
  const old = selectedActivity();
  const finishRoot = delayNextRequest(), reading = fetchFamilyCenter();
  const finishWrite = delayNextRequest(), saving = changeFamilySchedule(old, { kind: "save", rule: bedtime }, () => true);
  const updated = { rules: [{ ...bedtime, rule_id: "external", days: [2, 4] }] };
  emit("USER_RESTRICTED_SCHEDULE_UPDATE", { userId: U.nova.id, restrictedSchedule: updated });
  finishWrite({ status: 200, body: { rules: [] } });
  await expect(saving).rejects.toMatchObject({ name: "AbortError" });
  finishRoot(request("GET", "/family-center/@me", null, undefined));
  await reading;
  expect(currentRules()).toEqual(updated.rules);
  await expect(changeFamilySchedule(old, { kind: "save", rule: bedtime }, () => true)).rejects.toMatchObject({ name: "AbortError" });
  emit("USER_UPDATE", { id: U.nova.id, restricted_schedule: null });
  expect(selectedActivity().restricted_schedule).toBeNull();
  expect(native.request.mock.calls.map(([method]) => method)).toEqual(["GET", "GET", "POST"]);
});

test("first load keeps the default member's latest schedule, including repeated removal during a refresh", async () => {
  const fixture = connected();
  fixture.schedules.set(U.nova.id, { rules: [{ ...bedtime, rule_id: "old" }] });
  const updated = { rules: [{ ...bedtime, days: [5], rule_id: "new" }] };
  const finish = delayNextRequest(), loading = fetchFamilyCenter();
  emit("USER_RESTRICTED_SCHEDULE_UPDATE", { userId: U.nova.id, restrictedSchedule: updated });
  emit("USER_UPDATE", { id: U.taro.id, restricted_schedule: null });
  finish(request("GET", "/family-center/@me", null, undefined));
  await loading;
  expect(currentRules()).toEqual(updated.rules);

  emit("USER_UPDATE", { id: U.nova.id, restricted_schedule: null });
  const complete = delayNextRequest(), refresh = fetchFamilyCenter({ background: true });
  emit("USER_UPDATE", { id: U.nova.id, restricted_schedule: null });
  complete(request("GET", "/family-center/@me", null, undefined));
  await refresh;
  expect(selectedActivity().restricted_schedule).toBeNull();
  await fetchFamilyCenter();
  expect(currentRules()[0].rule_id).toBe("old");
});

test("only events for the outstanding selection override its response and a failed read leaves no pending edits", async () => {
  const fixture = connected();
  fixture.links.push({ ...fixture.links[0], user_id: U.taro.id });
  fixture.activity.set(U.taro.id, { teen_user_id: U.taro.id, range_start_id: "1450000000000000000", totals: {}, actions: [], users: [U.taro], guilds: [] });
  await fetchFamilyCenter();
  const updated = { rules: [{ ...bedtime, days: [3], rule_id: "other-device" }] };
  const finish = delayNextRequest(), loading = fetchFamilyActivity(U.taro.id);
  emit("USER_RESTRICTED_SCHEDULE_UPDATE", { userId: U.taro.id, restrictedSchedule: updated });
  emit("USER_UPDATE", { id: U.nova.id, restricted_schedule: null });
  expect(useFamilyCenter.getState().activity).toBeNull();
  finish(request("GET", `/family-center/${U.taro.id}/activity`, null, undefined));
  await loading;
  expect(currentRules()).toEqual(updated.rules);

  const complete = delayNextRequest(), reload = fetchFamilyActivity(U.taro.id);
  emit("USER_RESTRICTED_SCHEDULE_UPDATE", { userId: U.taro.id, restrictedSchedule: updated });
  emit("USER_UPDATE", { id: U.taro.id, restricted_schedule: null });
  complete(request("GET", `/family-center/${U.taro.id}/activity`, null, undefined));
  await reload;
  expect(selectedActivity().restricted_schedule).toBeNull();

  const reject = delayNextRequest(), failed = fetchFamilyActivity(U.nova.id);
  emit("USER_RESTRICTED_SCHEDULE_UPDATE", { userId: U.nova.id, restrictedSchedule: updated });
  reject(fail(503, 0, "Offline"));
  await expect(failed).rejects.toMatchObject({ status: 503 });
  await fetchFamilyActivity(U.nova.id);
  expect(currentRules()).toEqual([]);
});

test("a replacement family link cannot inherit a pending schedule from the old connection", async () => {
  const fixture = connected();
  await fetchFamilyCenter();
  const finish = delayNextRequest(), loading = fetchFamilyCenter();
  emit("USER_RESTRICTED_SCHEDULE_UPDATE", { userId: U.nova.id, restrictedSchedule: { rules: [{ ...bedtime, rule_id: "former" }] } });
  fixture.links[0] = { ...fixture.links[0], created_at: "2026-12-10T00:00:00Z" };
  finish(request("GET", "/family-center/@me", null, undefined));
  await loading;
  expect(currentRules()).toEqual([]);
});

test("a read-only teen can inspect the schedule but cannot change it", async () => {
  const fixture = connected(LinkStatus.Active, LinkType.Parent);
  fixture.activity.set(ME.id, { teen_user_id: ME.id, range_start_id: "1450000000000000000", totals: {}, actions: [], users: [ME], guilds: [] });
  fixture.schedules.set(ME.id, { rules: [{ ...bedtime, rule_id: "week" }] });
  await fetchFamilyCenter();
  await expect(changeFamilySchedule(selectedActivity(), { kind: "delete", id: "week" }, () => true)).rejects.toMatchObject({ name: "AbortError" });
  expect(currentRules()[0]).toMatchObject(bedtime);
  expect(native.request).toHaveBeenCalledTimes(1);
});

test("banner and QR dialog share one code read without locking pending connection actions", async () => {
  connected(LinkStatus.Pending, LinkType.Parent);
  await fetchFamilyCenter();
  const finish = delayNextRequest();
  const pending = Promise.all([fetchFamilyLinkCode(), fetchFamilyLinkCode()]);
  expect(useFamilyCenter.getState().busy).toBeNull();
  expect(native.request.mock.calls.filter((call) => call[1] === "/family-center/@me/link-code")).toHaveLength(1);
  finish({ status: 200, body: { link_code: "opaque/?#", expires_at: Date.now() + 10000 } });
  await pending;
  expect(currentFamilyInvite()?.url).toBe(`https://discord.com/feature/family-center/my-family/${ME.id}/opaque%2F%3F%23`);
});

test("a requested URL reaches only the explicit copy action, never after expiry, rotation or in streamer mode", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const now = vi.spyOn(Date, "now").mockReturnValue(100_000);
  const fixture = connected(LinkStatus.Active, LinkType.Parent);
  fixture.expires = 101_000;
  await fetchFamilyCenter();
  await fetchFamilyLinkCode();
  const invite = currentFamilyInvite();
  if (!invite) throw new Error("Missing active invitation");
  expect(writeText).not.toHaveBeenCalled();
  useStreamerMode.setState({ enabled: true, hideInstantInvites: true });
  expect(await copyFamilyInvite(invite)).toBe(false);
  useStreamerMode.setState({ enabled: false });
  expect(await copyFamilyInvite(invite)).toBe(true);
  expect(writeText).toHaveBeenCalledWith(`https://discord.com/feature/family-center/my-family/${ME.id}/${fixture.code}`);
  now.mockReturnValue(101_000);
  expect(currentFamilyInvite()).toBeNull();
  expect(await copyFamilyInvite(invite)).toBe(false);
  await fetchFamilyLinkCode();
  expect(currentFamilyInvite()?.url).not.toBe(invite.url);
  expect(await copyFamilyInvite(invite)).toBe(false);
  expect(writeText).toHaveBeenCalledTimes(1);
});

test("a failed refresh preserves only a still-live code and cannot spin on an expired response", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(100_000);
  connected(LinkStatus.Active, LinkType.Parent).expires = 110_000;
  await fetchFamilyCenter();
  await fetchFamilyLinkCode();
  const invite = currentFamilyInvite();
  native.request.mockResolvedValueOnce(fail(503, 0, "Offline"));
  await expect(fetchFamilyLinkCode()).rejects.toMatchObject({ status: 503 });
  expect(currentFamilyInvite()).toBe(invite);
  now.mockReturnValue(110_000);
  native.request.mockResolvedValueOnce({ status: 200, body: { link_code: "expired", expires_at: 109_999 } });
  await expect(fetchFamilyLinkCode()).rejects.toThrow("Invalid family invitation");
  expect(useFamilyCenter.getState().linkCode).toBeNull();
  expect(native.request.mock.calls.filter((call) => call[1] === "/family-center/@me/link-code")).toHaveLength(3);
});

test.each(["", ".", "..", "a\nb", "x".repeat(2300)])("rejects malformed or oversized QR payloads (%#)", async (code) => {
  connected(LinkStatus.Active, LinkType.Parent).code = code;
  await fetchFamilyCenter();
  await expect(fetchFamilyLinkCode()).rejects.toThrow();
  expect(currentFamilyInvite()).toBeNull();
});

test("the QR dialog closes only for an increase in incoming requests, not a local request or refresh", async () => {
  const { links } = connected(LinkStatus.Active, LinkType.Parent);
  await fetchFamilyCenter();
  const close = vi.fn();
  const off = onIncomingFamilyRequest(close);
  const other = { ...links[0], user_id: U.ada.id, link_status: LinkStatus.Pending };
  try {
    emit("USER_UPDATE", { id: ME.id, linked_users: [...links, { ...other, requestor_id: ME.id }] });
    expect(close).not.toHaveBeenCalled();
    emit("USER_UPDATE", { id: ME.id, linked_users: [...links, other] });
    emit("USER_UPDATE", { id: ME.id, linked_users: [...links, other] });
    expect(close).toHaveBeenCalledTimes(1);
  } finally { off(); }
});

test("new guardian limit and role changes invalidate the old link and a late replacement", async () => {
  const { links } = connected(LinkStatus.Active, LinkType.Parent);
  await fetchFamilyCenter();
  await fetchFamilyLinkCode();
  expect(canInviteGuardian()).toBe(true);
  const finish = delayNextRequest();
  const loading = fetchFamilyLinkCode();
  emit("USER_UPDATE", { id: ME.id, linked_users: [U.nova, U.ada, U.kai].map(({ id }) => ({ ...links[0], user_id: id })) });
  expect(canInviteGuardian()).toBe(false);
  expect(useFamilyCenter.getState().linkCode).toBeNull();
  await expect(fetchFamilyLinkCode()).rejects.toMatchObject({ name: "InvalidStateError" });
  emit("USER_UPDATE", { id: ME.id, linked_users: links });
  finish({ status: 200, body: { link_code: "too-late", expires_at: Date.now() + 60000 } });
  await expect(loading).rejects.toMatchObject({ name: "AbortError" });
  expect(currentFamilyInvite()).toBeNull();
  emit("USER_UPDATE", { id: ME.id, linked_users: [{ ...links[0], link_type: LinkType.Child }] });
  await expect(fetchFamilyLinkCode()).rejects.toMatchObject({ name: "InvalidStateError" });
});

test("same-hash reauthentication retires invitation authority without dropping guardian restrictions", async () => {
  useUserStore.setState({ authSession: { hash: "same" } });
  connected(LinkStatus.Active, LinkType.Parent);
  await fetchFamilyCenter();
  await fetchFamilyLinkCode();
  const before = currentFamilyInvite();
  if (!before) throw new Error("Missing active invitation");
  const finish = delayNextRequest();
  const pending = fetchFamilyLinkCode();
  useUserStore.setState({ authSession: { hash: "same" } });
  finish({ status: 200, body: { link_code: "discard", expires_at: Date.now() + 60000 } });
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(currentFamilyInvite()).toBeNull();
  expect(await copyFamilyInvite(before)).toBe(false);
  expect(familyGuardianCount()).toBe(1);
});

test("a renewed login retains guardian policy while checking links, even when the new lookup fails", async () => {
  const fixture = connected(LinkStatus.Active, LinkType.Parent);
  await fetchFamilyCenter();
  const reviewed = useFamilyCenter.getState().links[0];
  const finish = delayNextRequest();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "family-login" });
  const readiness = ensureFamilyCenter();
  expect(messagePermissions(null).locked).toBe(true);
  expect(canChangeFamilyConnection(reviewed, "disconnect")).toBe(false);
  expect(useFamilyCenter.getState().users.size).toBe(0);
  finish(fail(503, 0, "Unavailable"));
  await expect(readiness).rejects.toMatchObject({ status: 503 });
  expect(messagePermissions(null).locked).toBe(true);
  expect(canChangeFamilyConnection(reviewed, "disconnect")).toBe(false);
  fixture.links = [];
  await ensureFamilyCenter();
  expect(messagePermissions(null).locked).toBe(false);
  expect(native.request.mock.calls.map(([, path]) => path)).toEqual(["/family-center/@me", "/users/@me/linked-users", "/users/@me/linked-users"]);
});

test.each(["overview", "selection"])("a late %s cannot restore private data or a stale visit after same-hash renewal", async (kind) => {
  const fixture = connected();
  await fetchFamilyCenter();
  await fetchFamilySettings(U.nova.id);
  selectFamilyTab("privacy");
  const old = request("GET", kind === "overview" ? "/family-center/@me" : `/family-center/${U.nova.id}/activity`, null, undefined);
  const finish = delayNextRequest();
  const reading = kind === "overview" ? fetchFamilyCenter() : fetchFamilyActivity(U.nova.id);
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "family-login" });
  const renewed = useFamilyCenter.getState();
  expect(renewed).toMatchObject({ initialized: false, ageGroup: null, loading: false, loadingTeenId: null, activity: null, tab: "activity" });
  expect(renewed.users.size + renewed.settings.size + renewed.consents.size).toBe(0);
  fixture.links = [];
  await fetchFamilyCenter({ ifStale: true });
  finish(old);
  await expect(reading).rejects.toMatchObject({ name: "AbortError" });
  expect(useFamilyCenter.getState()).toMatchObject({ initialized: true, links: [], activity: {}, error: null });
  expect(useFamilyCenter.getState().activity?.teen_audit_log).toBeUndefined();
});

test("a pending old activity page cannot release the renewed session's mutation lock", async () => {
  const fixture = connected();
  const log = fixture.activity.get(U.nova.id);
  if (!log) throw new Error("Missing fixture activity");
  log.actions = [{ event_id: "1460000000000000000", display_type: 3, entity_id: U.milo.id }];
  await fetchFamilyCenter();
  const finishPage = delayNextRequest(), page = fetchMoreFamilyActivity(3);
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "family-login" });
  await fetchFamilyCenter();
  const finishWrite = delayNextRequest(), writing = changeFamilySchedule(selectedActivity(), { kind: "save", rule: bedtime }, () => true);
  finishPage({ status: 200, body: { teen_audit_log: log } });
  await expect(page).rejects.toMatchObject({ name: "AbortError" });
  expect(useFamilyCenter.getState().busy).toBe("schedule");
  finishWrite({ status: 200, body: { rules: [{ ...bedtime, rule_id: "new" }] } });
  await writing;
  expect(currentRules()[0].rule_id).toBe("new");
  expect(useFamilyCenter.getState().busy).toBeNull();
});

test("session replacement discards an in-flight link code and every private family value", async () => {
  connected(LinkStatus.Active, LinkType.Parent);
  await fetchFamilyCenter();
  const finish = delayNextRequest();
  const loading = fetchFamilyLinkCode();
  expect(messagePermissions(null).locked).toBe(true);
  useUserStore.setState({ authSession: { hash: "replaced-session" } });
  expect(messagePermissions(null).locked).toBe(false);
  finish({ status: 200, body: { link_code: "must-not-survive", expires_at: Date.now() + 60000 } });
  await expect(loading).rejects.toMatchObject({ name: "AbortError" });
  expect(useFamilyCenter.getState().linkCode).toBeNull();
  expect(useFamilyCenter.getState().users.size).toBe(0);
  expect(useFamilyCenter.getState().links).toEqual([]);
});

test("a successful focus refresh replaces a failed initial read and a missing age blocks guardian writes", async () => {
  const fixture = connected();
  fixture.failInitial = true;
  await expect(fetchFamilyCenter()).rejects.toMatchObject({ status: 503 });
  fixture.failInitial = false;
  fixture.age = null;
  await fetchFamilyCenter({ background: true });
  expect(useFamilyCenter.getState()).toMatchObject({ initialized: true, error: null, ageGroup: null });
  await expect(updateFamilySettings(U.nova.id, "privacy", { friendSourceFlags: 6 }, () => true)).rejects.toMatchObject({ name: "AbortError" });
  expect(native.request.mock.calls.every(([method]) => method === "GET")).toBe(true);
});

test("quiet refresh respects a newly selected teen, failed reads, and later loss of access", async () => {
  const fixture = connected();
  fixture.links.push({ ...fixture.links[0], user_id: U.taro.id });
  fixture.activity.set(U.taro.id, { teen_user_id: U.taro.id, range_start_id: "1450000000000000000", totals: {}, actions: [], users: [U.taro], guilds: [] });
  await fetchFamilyCenter();
  const previous = request("GET", "/family-center/@me", null, undefined);
  const finish = delayNextRequest(), refresh = fetchFamilyCenter({ background: true });
  expect(useFamilyCenter.getState().loading).toBe(false);
  await fetchFamilyActivity(U.taro.id);
  selectFamilyTab("privacy");
  finish(previous);
  await refresh;
  await fetchFamilyCenter({ background: true });
  expect(useFamilyCenter.getState().activity?.teen_audit_log?.teen_user_id).toBe(U.taro.id);
  native.request.mockResolvedValueOnce(fail(503, 0, "Offline"));
  await expect(fetchFamilyCenter({ background: true })).rejects.toMatchObject({ status: 503 });
  expect(useFamilyCenter.getState()).toMatchObject({ error: null, tab: "privacy" });
  native.request.mockResolvedValueOnce(fail(503, 0, "Offline"));
  await expect(fetchFamilyCenter()).rejects.toMatchObject({ status: 503 });
  await fetchFamilyCenter({ background: true });
  expect(useFamilyCenter.getState().error).toBeNull();
  expect(useFamilyCenter.getState().activity?.teen_audit_log?.teen_user_id).toBe(U.taro.id);
  fixture.links.pop();
  await fetchFamilyCenter({ background: true });
  expect(useFamilyCenter.getState().tab).toBe("activity");
  expect(useFamilyCenter.getState().activity?.teen_audit_log?.teen_user_id).toBe(U.nova.id);
});

test("a delayed initial response cannot restore activity after the current user revokes the family link", async () => {
  connected();
  await fetchFamilyCenter();
  const previous = request("GET", "/family-center/@me", null, undefined);
  const finish = delayNextRequest();
  const loading = fetchFamilyCenter();
  emit("USER_UPDATE", { id: ME.id, linked_users: [] });
  finish(previous);
  await loading;
  expect(useFamilyCenter.getState().links).toEqual([]);
  expect(useFamilyCenter.getState().activity).toBeNull();
  expect(useFamilyCenter.getState().users.has(U.nova.id)).toBe(false);
});

test("READY linkage supplies native sidebar eligibility and incoming counts before opening Family Center", async () => {
  const fixture = connected(LinkStatus.Pending, LinkType.Parent);
  emit("READY", { user: ME, guilds: [], session_id: "family-ready", linked_users: fixture.links });
  const state = useFamilyCenter.getState();
  expect(state.linksInitialized).toBe(true);
  expect(state.links.filter((link) => link.link_status === LinkStatus.Pending && link.requestor_id !== ME.id)).toEqual(fixture.links);
  expect(state.initialized).toBe(false);
  await ensureFamilyCenter();
  expect(native.request).not.toHaveBeenCalled();
  expect(getUser(U.nova.id)).toBeUndefined();
});

test("unknown READY linkage fetches canonical links once without fetching activity", async () => {
  const fixture = connected();
  emit("READY", { user: ME, guilds: [], session_id: "family-unknown" });
  expect(useFamilyCenter.getState().linksInitialized).toBe(false);
  const finish = delayNextRequest();
  const first = ensureFamilyCenter(), second = ensureFamilyCenter();
  expect(native.request).toHaveBeenCalledTimes(1);
  expect(native.request.mock.calls[0].slice(0, 2)).toEqual(["GET", "/users/@me/linked-users"]);
  expect(useFamilyCenter.getState().linksLoading).toBe(true);
  finish({ status: 200, body: { linked_users: fixture.links, users: [U.nova] } });
  await Promise.all([first, second]);
  expect(useFamilyCenter.getState().linksInitialized).toBe(true);
  expect(useFamilyCenter.getState().links).toEqual(fixture.links);
  expect(useFamilyCenter.getState().activity).toBeNull();
  expect(getUser(U.nova.id)).toBeUndefined();
});

test("an explicit empty READY list is authoritative, and cached current-user linkage supersedes original READY linkage", async () => {
  const fixture = connected();
  emit("READY", { user: { ...ME, linked_users: [] }, guilds: [], session_id: "family-empty", linked_users: fixture.links });
  expect(useFamilyCenter.getState().linksInitialized).toBe(true);
  expect(useFamilyCenter.getState().links).toEqual([]);
  await ensureFamilyCenter();
  expect(native.request).not.toHaveBeenCalled();
});

test("only explicit current-user linkage updates replace the private list", () => {
  const fixture = connected();
  emit("READY", { user: ME, guilds: [], session_id: "family-updates", linked_users: fixture.links });
  emit("USER_UPDATE", { id: ME.id, global_name: "Updated name" });
  emit("USER_UPDATE", { id: U.nova.id, linked_users: [] });
  expect(useFamilyCenter.getState().links).toEqual(fixture.links);
  emit("CURRENT_USER_UPDATE", { user: { id: ME.id, linked_users: [] } });
  expect(useFamilyCenter.getState().linksInitialized).toBe(true);
  expect(useFamilyCenter.getState().links).toEqual([]);
});

test("a failed readiness request remains unknown and can be retried", async () => {
  connected();
  native.request.mockImplementationOnce(() => fail(503, 0, "Family Center is unavailable."));
  await expect(ensureFamilyCenter()).rejects.toMatchObject({ status: 503 });
  expect(useFamilyCenter.getState().linksInitialized).toBe(false);
  expect(useFamilyCenter.getState().linksError).not.toBeNull();
  await ensureFamilyCenter();
  expect(useFamilyCenter.getState().linksInitialized).toBe(true);
  expect(useFamilyCenter.getState().linksError).toBeNull();
});

test("a delayed linked-users response cannot restore a revoked current-user link", async () => {
  const fixture = connected();
  emit("READY", { user: ME, guilds: [], session_id: "family-revocation", linked_users: fixture.links });
  const previous = request("GET", "/users/@me/linked-users", null, undefined);
  const finish = delayNextRequest();
  const loading = fetchFamilyLinkedUsers();
  emit("USER_UPDATE", { id: ME.id, linked_users: [] });
  finish(previous);
  await loading;
  expect(useFamilyCenter.getState().linksInitialized).toBe(true);
  expect(useFamilyCenter.getState().links).toEqual([]);
  expect(useFamilyCenter.getState().users.has(U.nova.id)).toBe(false);
});

test.each(["family-login", "new-family-session"])("auth replacement never reuses or applies old sidebar readiness (%s)", async (hash) => {
  connected();
  const finish = delayNextRequest();
  const previous = ensureFamilyCenter();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: hash });
  await ensureFamilyCenter();
  finish({ status: 200, body: { linked_users: [], users: [] } });
  await expect(previous).rejects.toMatchObject({ name: "AbortError" });
  expect(useFamilyCenter.getState().linksInitialized).toBe(true);
  expect(useFamilyCenter.getState().links).toHaveLength(1);
});
test("family protobuf retains all server fields in edited subsections, including empty wrappers and large amounts", () => {
  const decoded = decodeFamilySettings(encodeFamilySettings({ privacy: { defaultGuildsRestrictedV2: false, passwordless: false, friendSourceFlags: 6 }, safetySettings: { spendingLimitSettings: { oneTimePurchaseLimit: { amount: "9007199254740993", currency: "jpy" } }, subscriptionPurchasesAllowed: false } }));
  expect(decoded.privacy).toMatchObject({ defaultGuildsRestrictedV2: false, passwordless: false, friendSourceFlags: 6 });
  expect(decoded.safetySettings?.spendingLimitSettings?.oneTimePurchaseLimit?.amount).toBe("9007199254740993");
  expect(decoded.safetySettings?.subscriptionPurchasesAllowed).toBe(false);
});
