import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Browser } from "@wailsio/runtime";
import { confirmActivityLink } from "@/views/links/ConfirmExternalLink";
import { activityFrameURL, activityInstance, isSelfActivity, WHITEBOARD_APPLICATION_ID, WHITEBOARD_SCOPES, type ActivityLaunchContext, type EmbeddedActivityAuthorization, type EmbeddedActivityInstance } from "@/discord/embeddedActivities";
import { ChannelType } from "@/discord/types";
import { emit } from "@/stores/dispatcher";
import { getUser } from "@/stores/user";
import { getMember } from "@/stores/member";
import { enrollQuest, fetchQuests } from "@/stores/quests";
import { guildSpaceEntry } from "@/stores/guildSpace";
import { launchGuildWhiteboard, requireConnectedActivity } from "@/stores/actions/embeddedActivities";
import { guildWhiteboard, registerActivityLaunch, requireActivitySession, useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { Permissions } from "@/utils/permissions";
import { activityHandshake, EmbeddedActivityRPC, parseActivityCommand } from "./protocol";
import { chooseActivityImage, openActivityPurchase, shareActivityMoment } from "./dialogs";
import { authorizeApplicationTestMode, resetApplicationTestMode } from "@/stores/testMode";
import { mainActivityEligible } from "@/discord/mainActivity";

const native = vi.hoisted(() => ({ open: vi.fn(), wait: vi.fn(), close: vi.fn(), verify: vi.fn(), request: vi.fn(), setActivity: vi.fn(), quest: vi.fn(),
  ticket: vi.fn(), store: vi.fn(), receipt: vi.fn(), subscribeGrants: vi.fn(), nextGrant: vi.fn() }));
const gating = vi.hoisted(() => ({ contentFilter: false }));
vi.mock("@/stores/embeddedActivityAccess", () => ({ isEmbeddedActivityContentFilterEnabled: () => gating.contentFilter }));
vi.mock("@wailsio/runtime", () => ({ Browser: { OpenURL: vi.fn() } }));
vi.mock("@/platform/native", () => ({ AppService: {}, DiscordService: { openEmbeddedActivity: native.open, waitEmbeddedActivityEnd: native.wait, closeEmbeddedActivity: native.close,
  verifyEmbeddedActivityToken: native.verify, request: native.request, setEmbeddedActivity: native.setActivity, readEmbeddedActivityQuest: native.quest,
  readEmbeddedActivityStore: native.store, embeddedActivityReceipt: native.receipt, subscribeBoardGrants: native.subscribeGrants,
  nextBoardGrant: native.nextGrant, refreshBoardTicket: native.ticket }, NativeEvents: {}, proxied: (value: string) => value }));
vi.mock("./dialogs", () => ({ authorizeActivity: vi.fn(), confirmActivityAge: vi.fn(), chooseActivityImage: vi.fn(), openActivityInvite: vi.fn(), shareActivityMoment: vi.fn(), openActivityPurchase: vi.fn() }));
vi.mock("@/views/links/ConfirmExternalLink", () => ({ confirmActivityLink: vi.fn() }));

const instance: EmbeddedActivityInstance = {
  application_id: WHITEBOARD_APPLICATION_ID, launch_id: "900", composite_instance_id: "gc:101:900",
  location: { id: "101", kind: "gc", channel_id: "101", guild_id: "100" }, participants: [{ user_id: "10", session_id: "gateway-session", nonce: "participant" }],
};
const application = { id: WHITEBOARD_APPLICATION_ID, name: "Whiteboard", description: "",
  embedded_activity_config: { supported_platforms: ["web"] }, integration_types_config: { "1": { oauth2_install_params: { scopes: ["identify"] } } } };
const authorization: EmbeddedActivityAuthorization = {
  application, user: { id: "10", username: "artist", discriminator: "0", public_flags: 0 }, scopes: [...WHITEBOARD_SCOPES], expires: "2999-01-01T00:00:00Z",
};
let incoming: ((event: MessageEvent<unknown>) => void) | undefined;
let rpc: EmbeddedActivityRPC | undefined;
const post = vi.fn();
const guest = { postMessage: post };

function signIn(id = "10", sessionId = "gateway-session") {
  emit("READY", { session_id: sessionId, user: { id, username: "artist", discriminator: "0", nsfw_allowed: true }, guilds: [{
    id: "100", owner_id: "20", name: "Artists", roles: [{ id: "100", permissions: String(Permissions.VIEW_CHANNEL | Permissions.USE_EMBEDDED_ACTIVITIES) }],
    channels: [{ id: "101", type: ChannelType.GUILD_SPACE, name: "Whiteboard" }], members: [{ user: { id }, roles: [] }],
  }] });
  guildSpaceEntry("100").space = { guild_id: "100", channel_id: "101", header: { custom_banner_hash: null }, widgets: [] };
}
function whiteboard() { return guildWhiteboard("100", "101"); }
function connected(): ActivityLaunchContext {
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", instance);
  registerActivityLaunch(instance, application);
  const context = whiteboard();
  if (!context) throw new Error("Activity context was not established by the gateway fixture");
  return context;
}
function receive(data: unknown, source: unknown = guest, origin = `https://${WHITEBOARD_APPLICATION_ID}.discordsays.com`) {
  incoming?.({ source, origin, data } as MessageEvent<unknown>);
}
async function host(context = connected()) {
  rpc = new EmbeddedActivityRPC(context, "registered-frame", { contentWindow: guest } as unknown as HTMLIFrameElement, vi.fn());
  receive([0, { v: 1, encoding: "json", client_id: WHITEBOARD_APPLICATION_ID, frame_id: "registered-frame" }]);
  await flush(); post.mockClear();
  return rpc;
}
async function flush() { for (let i = 0; i < 8; i++) await Promise.resolve(); }

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
  gating.contentFilter = false;
  vi.stubGlobal("window", { addEventListener(type: string, handler: (event: MessageEvent<unknown>) => void, options: { signal: AbortSignal }) {
    if (type !== "message") return;
    incoming = handler;
    options.signal.addEventListener("abort", () => { incoming = undefined; }, { once: true });
  } });
  vi.stubGlobal("screen", { orientation: new EventTarget() });
  vi.stubGlobal("document", { visibilityState: "visible" });
  native.open.mockResolvedValue({ status: 200, body: { lease: "native-frame-lease" } });
  native.wait.mockImplementation(() => new Promise<void>(() => {}));
  native.close.mockResolvedValue({ status: 200, body: null });
  native.verify.mockResolvedValue({ status: 200, body: authorization });
  native.setActivity.mockResolvedValue({ status: 200, body: null });
  signIn();
});
afterEach(() => { rpc?.dispose(); rpc = undefined; emit("LOGOUT", null); vi.clearAllMocks(); vi.unstubAllGlobals(); });

async function enableTestOrigin(id = WHITEBOARD_APPLICATION_ID, origin = "https://localhost:3000") {
  native.request.mockImplementation(async (method: string, path: string) => {
    if (method === "GET" && path === `/activities/${id}/test-mode`) return { status: 204, body: null };
    if (method === "GET" && path === `/applications/${id}/public`) return { status: 200, body: { ...application, id, embedded_surfaces: [0, 5] } };
    throw new Error("Unexpected developer request");
  });
  expect(await authorizeApplicationTestMode(id, origin)).not.toBeNull();
}

test("authorized test origins bind URL and both message directions without granting OAuth", async () => {
  await enableTestOrigin();
  const context = connected();
  expect(mainActivityEligible({ ...application, embedded_surfaces: [0], flags: 0 }, true)).toBe(true);
  expect(mainActivityEligible({ ...application, id: "123", embedded_surfaces: [0], flags: 0 }, true)).toBe(false);
  expect(mainActivityEligible({ ...application, embedded_surfaces: [5], flags: 0 }, true)).toBe(false);
  expect(new URL(activityFrameURL(context, "frame")).origin).toBe("https://localhost:3000");
  rpc = new EmbeddedActivityRPC(context, "registered-frame", { contentWindow: guest } as unknown as HTMLIFrameElement, vi.fn());
  const hello = [0, { v: 1, client_id: WHITEBOARD_APPLICATION_ID, frame_id: "registered-frame" }];
  receive(hello);
  receive(hello, {}, "https://localhost:3000");
  await flush();
  expect(post).not.toHaveBeenCalled();
  receive(hello, guest, "https://localhost:3000");
  await flush();
  expect(post).toHaveBeenLastCalledWith([1, expect.objectContaining({ evt: "READY" })], "https://localhost:3000");
  receive([1, { cmd: "GET_CHANNEL_PERMISSIONS", nonce: "needs-consent" }], guest, "https://localhost:3000");
  await flush();
  expect(post).toHaveBeenLastCalledWith([1, expect.objectContaining({ nonce: "needs-consent", evt: "ERROR", data: expect.objectContaining({ code: 4009 }) })], "https://localhost:3000");
  expect(native.verify).not.toHaveBeenCalled();
});

test.each([true, false])("only the launch decides whether the native store uses Test Mode (%s)", async (testMode) => {
  if (testMode) await enableTestOrigin(WHITEBOARD_APPLICATION_ID, `https://${WHITEBOARD_APPLICATION_ID}.discordsays.com`);
  await host();
  const result = await command("AUTHENTICATE", { access_token: "test-delegation", test_mode: !testMode });
  expect(result.evt).toBeNull();
  expect(native.verify.mock.calls[0][3]).toBe(testMode);
  expect(await command("GET_SKUS", { test_mode: !testMode })).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
  vi.mocked(openActivityPurchase).mockResolvedValueOnce({ outcome: "canceled" });
  await command("START_PURCHASE", { sku_id: "77" });
  expect(vi.mocked(openActivityPurchase).mock.calls[0][0].testMode).toBe(testMode);
});

test("developer paths and queries are preserved but cannot forge instance identity", async () => {
  await enableTestOrigin(WHITEBOARD_APPLICATION_ID, "https://localhost:3000/dev/index.html?room=art&guild_id=999");
  const url = new URL(activityFrameURL(connected(), "registered-frame"));
  expect(url.pathname).toBe("/dev/index.html");
  expect(url.searchParams.get("room")).toBe("art");
  expect(url.searchParams.get("guild_id")).toBe("100");
  rpc = new EmbeddedActivityRPC(connected(), "registered-frame", { contentWindow: guest } as unknown as HTMLIFrameElement, vi.fn());
  receive([0, { v: 1, client_id: WHITEBOARD_APPLICATION_ID, frame_id: "registered-frame" }], guest, "https://localhost:3000");
  await flush();
  expect(post).toHaveBeenLastCalledWith([1, expect.objectContaining({ evt: "READY" })], "https://localhost:3000");
});

test("a developer frame cannot inherit the authenticated renderer origin", async () => {
  await enableTestOrigin();
  Object.assign(window, { location: { origin: "https://localhost:3000" } });
  expect(() => activityFrameURL(connected(), "registered-frame")).toThrow(/client origin/);
});

test.each(["reset", "replacement", "same-app", "logout", "session"])("test runtime retires immediately on %s", async (change) => {
  await enableTestOrigin();
  const removed = vi.fn(), failure = vi.fn();
  rpc = new EmbeddedActivityRPC(connected(), "registered-frame", { contentWindow: guest, removeAttribute: removed } as unknown as HTMLIFrameElement, failure);
  receive([0, { v: 1, client_id: WHITEBOARD_APPLICATION_ID, frame_id: "registered-frame" }], guest, "https://localhost:3000");
  await flush();
  post.mockClear();
  if (change === "reset") resetApplicationTestMode();
  else if (change === "replacement") await enableTestOrigin("123");
  else if (change === "same-app") await enableTestOrigin();
  else if (change === "logout") emit("LOGOUT", null);
  else signIn("10", "new-gateway-session");
  expect(removed).toHaveBeenCalledWith("src");
  expect(failure).toHaveBeenCalledOnce();
  const opens = native.open.mock.calls.length;
  rpc.hello();
  expect(native.open).toHaveBeenCalledTimes(opens);
  receive([0, { v: 1, client_id: WHITEBOARD_APPLICATION_ID, frame_id: "registered-frame" }], guest, "https://localhost:3000");
  await flush();
  expect(post).not.toHaveBeenCalled();
  expect(native.close).toHaveBeenCalled();
});

test("other and denied apps never inherit a developer origin", async () => {
  await enableTestOrigin("123");
  const context = connected();
  expect(new URL(activityFrameURL(context, "frame")).origin).toBe(`https://${WHITEBOARD_APPLICATION_ID}.discordsays.com`);
  native.request.mockResolvedValue({ status: 403, body: { message: "denied" } });
  expect(await authorizeApplicationTestMode(WHITEBOARD_APPLICATION_ID, "https://localhost:4444")).toBeNull();
  expect(new URL(activityFrameURL(context, "frame")).origin).toBe(`https://${WHITEBOARD_APPLICATION_ID}.discordsays.com`);
});

test("gateway instance parsing preserves composite and participant session authority", () => {
  expect(activityInstance(instance)).toBe(instance);
  expect(activityInstance({ ...instance, participants: [{ user_id: "10" }] })).toBeUndefined();
  expect(isSelfActivity(instance, "10", "other-session")).toBe(false);
  expect(isSelfActivity(instance, "11", "gateway-session")).toBe(false);
  expect(isSelfActivity(instance, "10", "gateway-session")).toBe(true);
  const url = new URL(activityFrameURL(connected(), "frame"));
  expect(url.searchParams.get("instance_id")).toBe("gc:101:900");
  expect(url.searchParams.get("surface")).toBe("5");
  expect(() => activityFrameURL({ ...connected(), instance: { ...instance, composite_instance_id: "900" } }, "frame")).toThrow(/current activity instance/);
});

test("an old session, a replacement launch or a removed participant cannot reuse a proxy ticket", () => {
  const other = { ...instance, participants: [{ user_id: "10", session_id: "another-device" }] };
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", other);
  expect(() => registerActivityLaunch(other, application)).toThrow(/session changed/);
  const first = connected();
  expect(guildWhiteboard("100", "102")).toBeUndefined();
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...instance, launch_id: "901" });
  expect(whiteboard()).toBeUndefined();
  expect(() => requireConnectedActivity(first)).toThrow(/ended/);
  connected();
  emit("READY_SUPPLEMENTAL", { guilds: [{ id: "100", activity_instances: [] }] });
  expect(whiteboard()).toBeUndefined();
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", instance);
  expect(whiteboard()).toBeUndefined();
  registerActivityLaunch(instance, application);
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { application_id: WHITEBOARD_APPLICATION_ID, location: instance.location, participants: [], launch_id: null, composite_instance_id: null });
  expect(whiteboard()).toBeUndefined();
});

test("flat updates hydrate only matching members and missing participants end the lease", () => {
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { instance });
  expect(whiteboard()).toBeUndefined();
  connected();
  const member = { joined_at: "2026-03-19T13:00:00Z", user: { id: "12", username: "guest" }, nick: "Artist", roles: [] };
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...instance, participants: [
    ...instance.participants, { user_id: "12", session_id: "second", member },
    { user_id: "13", session_id: "third", member: { ...member, user: { id: "14", username: "wrong" } } },
  ] });
  expect(getUser("12")?.username).toBe("guest");
  expect(getMember("100", "12")?.nick).toBe("Artist");
  expect(getUser("14")).toBeUndefined();
  expect(whiteboard()?.instance.participants).toHaveLength(3);
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { application_id: WHITEBOARD_APPLICATION_ID, location: instance.location });
  expect(whiteboard()).toBeUndefined();
});

test("a private snapshot restores the latest instance only until deletion or replacement", () => {
  const dm = { ...instance, application_id: "42", location: { id: "14", channel_id: "14", kind: "pc" }, composite_instance_id: "pc:14:900" };
  emit("READY", { session_id: "gateway-session", user: { id: "10" }, guilds: [], cached_dm_activities: [dm] });
  const current = () => useEmbeddedActivitiesStore.getState().instances.get("42:14");
  expect(current()?.composite_instance_id).toBe("pc:14:900");
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...dm, launch_id: "901", composite_instance_id: "pc:14:901" });
  expect(current()?.composite_instance_id).toBe("pc:14:901");
  emit("CHANNEL_DELETE", { id: "14" });
  expect(current()).toBeUndefined();
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", dm);
  emit("READY_SUPPLEMENTAL", { guilds: [] });
  expect(current()).toBeUndefined();
});

test("the content filter waits for loaded ratings and hides adult instances", () => {
  gating.contentFilter = true;
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", instance);
  expect(() => registerActivityLaunch(instance, application)).toThrow(/session changed/);
  const allowed = { ...instance, content_classification: { loaded: true, data: {} } };
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", allowed);
  registerActivityLaunch(allowed, application);
  expect(whiteboard()?.instance).toBe(allowed);
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...instance, content_classification: { loaded: true, data: { discord_classifications: "8" } } });
  expect(whiteboard()).toBeUndefined();
});

const grant = { id: "901", scopes: ["identify"], application };
const auto = () => ({ channelId: "101", signal: new AbortController().signal });
const others = { ...instance, participants: [{ user_id: "12", session_id: "remote" }] };
const publish = (row: EmbeddedActivityInstance) => emit("EMBEDDED_ACTIVITY_UPDATE_V2", row);
function launchRequests(options: { grants?: typeof grant[]; metadata?: unknown; ticket?: () => void; accept?: () => number } = {}) {
  const writes: string[] = [];
  native.request.mockImplementation(async (method: string, path: string, query: unknown) => {
    if (method === "GET") {
      if (path === `/applications/${application.id}/public`) return { status: 200, body: options.metadata ?? application };
      if (path === "/oauth2/tokens") {
        expect(query).toEqual({ application_ids: [application.id] });
        return { status: 200, body: options.grants ?? [grant] };
      }
      if (path === `/applications/${application.id}/application-command-index`) return { status: 200, body: {
        application_commands: [{ id: "202", application_id: application.id, type: 4, name: "Launch", handler: 2, version: "203" }],
      } };
    }
    if (method === "POST") {
      writes.push(path);
      if (path === `/applications/${application.id}/proxy-tickets`) {
        options.ticket?.();
        return { status: 200, body: { ticket: "session-only" } };
      }
      if (path === "/interactions" || path === `/activities/101/${application.id}`) return { status: options.accept?.() ?? 204, body: null };
    }
    throw new Error(`Unexpected Whiteboard request: ${method} ${path}`);
  });
  return writes;
}

test("only the newest grant's scopes allow automatic entry; manual launch waits for the gateway", async () => {
  const writes = launchRequests({ grants: [{ ...grant, id: "902", scopes: [] }, grant] });
  await launchGuildWhiteboard("100", auto());
  expect(writes).toEqual([]);
  const launch = launchGuildWhiteboard("100");
  await vi.waitFor(() => expect(writes.at(-1)).toBe("/interactions"));
  expect(whiteboard()).toBeUndefined();
  publish(instance);
  await launch;
  expect(whiteboard()?.proxyTicket).toBe("session-only");
  expect(writes).toEqual([`/applications/${application.id}/proxy-tickets`, "/interactions"]);
});

test("simultaneous entry joins once, even when membership precedes the HTTP response", async () => {
  publish(others);
  const writes = launchRequests({ accept() {
    publish(instance);
    expect(whiteboard()).toBeUndefined();
    return 204;
  } });
  await Promise.all([launchGuildWhiteboard("100", auto()), launchGuildWhiteboard("100", auto())]);
  expect(writes).toEqual([`/applications/${application.id}/proxy-tickets`, `/activities/101/${application.id}`]);
  expect(whiteboard()?.instance).toBe(instance);
  publish({ ...instance, composite_instance_id: "gc:101:next" });
  expect(whiteboard()).toBeUndefined();
});

test("a denied join cannot lend a ticket to an early or late gateway participant", async () => {
  publish(others);
  launchRequests({ accept() { publish(instance); return 403; } });
  await expect(launchGuildWhiteboard("100")).rejects.toMatchObject({ status: 403 });
  expect(whiteboard()).toBeUndefined();
  publish(instance);
  expect(whiteboard()).toBeUndefined();
});

test.each(["grant", "target", "channel", "unmounted"])("automatic entry stops when %s changes during ticket issuance", async (reason) => {
  publish(others);
  const controller = new AbortController();
  const writes = launchRequests({ ticket() {
    if (reason === "grant") emit("OAUTH2_TOKEN_DELETE", { id: grant.id, application_id: application.id });
    if (reason === "target") publish({ ...others, launch_id: "901", composite_instance_id: "gc:101:901" });
    if (reason === "channel") emit("CHANNEL_DELETE", { id: "101", guild_id: "100" });
    if (reason === "unmounted") controller.abort();
  }, accept() { publish(instance); return 204; } });
  await expect(launchGuildWhiteboard("100", { channelId: "101", signal: controller.signal })).rejects.toBeInstanceOf(Error);
  expect(writes).toEqual([`/applications/${application.id}/proxy-tickets`]);
  publish(instance);
  expect(whiteboard()).toBeUndefined();
});

test("a hidden or ambiguous room and a session on another device cannot fall through to a fresh launch", async () => {
  const writes = launchRequests();
  gating.contentFilter = true;
  publish(others);
  await expect(launchGuildWhiteboard("100")).rejects.toThrow(/not available/);
  gating.contentFilter = false;
  publish({ ...others, participants: [{ user_id: "10", session_id: "other-device" }] });
  await expect(launchGuildWhiteboard("100")).rejects.toThrow(/not available/);
  publish(others);
  publish({ ...others, location: { ...others.location, id: "another" } });
  await expect(launchGuildWhiteboard("100")).rejects.toThrow(/not available/);
  expect(writes).toEqual([]);
});

test("recovery checks the current Hub and app platform before restoring a joined instance without a ticket", async () => {
  publish(instance);
  const blocked = launchRequests({ metadata: { ...application, embedded_activity_config: { supported_platforms: ["ios"] } } });
  await expect(launchGuildWhiteboard("100", auto())).rejects.toThrow(/platform/);
  expect(blocked).toEqual([]);
  const writes = launchRequests({ grants: [] });
  await launchGuildWhiteboard("100", auto());
  const context = whiteboard();
  if (!context) throw new Error("Missing restored instance");
  expect(context.proxyTicket).toBeUndefined();
  expect(writes).toEqual([]);
  guildSpaceEntry("100").space = { guild_id: "100", channel_id: "102", header: { custom_banner_hash: null }, widgets: [] };
  expect(() => requireConnectedActivity(context)).toThrow(/unavailable/);
});

test("commands preserve undefined arguments and reject malformed correlation identifiers", () => {
  expect(parseActivityCommand({ cmd: "SUBSCRIBE", evt: "ORIENTATION_UPDATE", nonce: "unique" })).toEqual({ cmd: "SUBSCRIBE", evt: "ORIENTATION_UPDATE", nonce: "unique", args: undefined });
  for (const payload of [null, "{}", { cmd: "GET_CHANNEL", nonce: null }, { cmd: "GET_CHANNEL", nonce: "" }, { cmd: "GET_CHANNEL", nonce: "x", evt: 1 }]) expect(parseActivityCommand(payload)).toBeUndefined();
  expect(activityHandshake({ v: 1, client_id: "other-app", frame_id: "registered-frame" }, WHITEBOARD_APPLICATION_ID, "registered-frame")).toBe(false);
});

test("unregistered sources and origins cannot authenticate or receive READY", async () => {
  await host();
  receive([1, { cmd: "AUTHENTICATE", nonce: "outside", args: { access_token: "test-delegation" } }], {}, `https://${WHITEBOARD_APPLICATION_ID}.discordsays.com`);
  receive([1, { cmd: "AUTHENTICATE", nonce: "outside", args: { access_token: "test-delegation" } }], guest, "https://discord.com");
  await flush();
  expect(post.mock.calls).toEqual([]);
  expect(native.verify.mock.calls).toEqual([]);
});

test("the assigned shim uses its own port only after the native lease, and dies with membership", async () => {
  let open!: (value: unknown) => void;
  native.open.mockImplementationOnce(() => new Promise(resolve => { open = resolve; }));
  const audible = vi.fn();
  const frame = { isConnected: true, contentWindow: guest } as unknown as HTMLIFrameElement;
  const context = connected();
  expect(new URL(activityFrameURL(context, "registered-frame", "2")).searchParams.get("discord_shim")).toBe("2");
  rpc = new EmbeddedActivityRPC(context, "registered-frame", frame, vi.fn(), audible);
  rpc.setVisible(true);
  rpc.hello();
  expect(post.mock.calls[0][0]).toEqual([3, { frame_id: "registered-frame", platform: "desktop", discord_shim: "2" }]);
  post.mockClear();
  const hello = { discordEmbeddedAppShim: "hello", nonce: "board" };
  receive(hello, guest, "null");
  receive({ ...hello, nonce: "superseded" });
  receive(hello);
  expect(post).not.toHaveBeenCalled();
  open({ status: 200, body: { lease: "board" } });
  await flush();
  expect(post).toHaveBeenCalledExactlyOnceWith({ ...hello, discordEmbeddedAppShim: "connection_open" },
    `https://${WHITEBOARD_APPLICATION_ID}.discordsays.com`, [expect.any(MessagePort)]);
  const port = post.mock.calls[0][2][0] as MessagePort;
  const packets: unknown[] = [];
  port.onmessage = event => packets.push(event.data);
  const closed = new Promise<void>(resolve => port.addEventListener("close", () => resolve(), { once: true }));
  port.postMessage({ type: 2 });
  port.postMessage([1, { cmd: "AUTHENTICATE", nonce: "outside", args: { access_token: "unused" } }]);
  port.postMessage({ type: 0, state: { audible: true } });
  await vi.waitFor(() => expect(packets).toHaveLength(2));
  expect(packets[0]).toEqual({ type: 0, state: { muted: false } });
  expect(audible).toHaveBeenCalledWith(true);
  expect(native.verify).not.toHaveBeenCalled();
  rpc.setVisible(false);
  rpc.setVisible(true, true);
  rpc.setVisible(true, false);
  await vi.waitFor(() => expect(packets).toHaveLength(4));
  expect(packets.slice(2)).toEqual([{ type: 0, state: { muted: true } }, { type: 0, state: { muted: false } }]);
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...instance, participants: [] });
  await closed;
  expect(audible).toHaveBeenLastCalledWith(false);
  receive(hello);
  expect(post).toHaveBeenCalledOnce();
});

test("a late failed Whiteboard lease cannot steal the replacement's port or close its RPC channel", async () => {
  let reject!: (error: Error) => void;
  native.open.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
  const frame = { isConnected: true, contentWindow: guest } as unknown as HTMLIFrameElement;
  rpc = new EmbeddedActivityRPC(connected(), "registered-frame", frame, vi.fn(), vi.fn());
  const handshake = [0, { v: 1, client_id: WHITEBOARD_APPLICATION_ID, frame_id: "registered-frame" }];
  rpc.hello();
  receive(handshake);
  receive({ discordEmbeddedAppShim: "hello", nonce: "stale" });
  rpc.hello();
  post.mockClear();
  reject(new Error("retired"));
  await flush();
  expect(post).not.toHaveBeenCalled();
  receive(handshake);
  receive({ discordEmbeddedAppShim: "hello", nonce: "new" });
  await flush();
  expect(post.mock.calls.map(([packet]) => packet.nonce ?? packet[1]?.evt)).toEqual(["new", "READY"]);
  const port = post.mock.calls[0][2][0] as MessagePort;
  const closed = new Promise<void>(resolve => port.addEventListener("close", () => resolve(), { once: true }));
  rpc.hello();
  await closed;
});

function pendingLeaseEnd() {
  let resolve!: () => void;
  const promise = new Promise<void>((end) => { resolve = end; });
  native.wait.mockReturnValueOnce(promise);
  return resolve;
}

test("withdrawal of the native lease ends an authenticated guest and cancels pending channel answers", async () => {
  const end = pendingLeaseEnd();
  await host();
  receive([1, { cmd: "AUTHENTICATE", nonce: "auth", args: { access_token: "test-delegation" } }]);
  await flush();
  expect(post.mock.calls.at(-1)?.[0][1].data.user.id).toBe("10");
  post.mockClear();
  end();
  receive([1, { cmd: "GET_CHANNEL_PERMISSIONS", nonce: "pending" }]);
  await flush();
  receive([1, { cmd: "GET_CHANNEL_PERMISSIONS", nonce: "revoked" }]);
  await flush();
  expect(post.mock.calls.map(([packet]) => packet)).toEqual([[2, { code: 4003, message: "Activity authorization ended" }]]);
  expect(native.close).toHaveBeenCalledWith("10", "native-frame-lease");
});

test("an old document's lease ending after reload cannot close the replacement guest", async () => {
  const end = pendingLeaseEnd();
  const frame = await host();
  frame.hello();
  native.open.mockResolvedValueOnce({ status: 200, body: { lease: "next" } });
  frame.hello();
  end();
  receive([0, { v: 1, client_id: WHITEBOARD_APPLICATION_ID, frame_id: "registered-frame" }]);
  await flush();
  expect(post.mock.calls.at(-1)?.[0][1].evt).toBe("READY");
  expect(native.close).not.toHaveBeenCalledWith("10", "next");
});

test("authentication and channel permissions answer only their matching nonces", async () => {
  await host();
  receive([1, { cmd: "AUTHENTICATE", nonce: "auth-1", args: { access_token: "test-delegation" } }]);
  await flush();
  expect(post.mock.calls[0]?.[0]).toEqual([1, { cmd: "AUTHENTICATE", evt: null, nonce: "auth-1", data: { ...authorization, access_token: "test-delegation" } }]);
  post.mockClear();
  receive([1, { cmd: "GET_CHANNEL_PERMISSIONS", nonce: "permissions-2", args: undefined }]);
  await flush();
  expect(post.mock.calls[0]?.[0]).toEqual([1, { cmd: "GET_CHANNEL_PERMISSIONS", evt: null, nonce: "permissions-2", data: { permissions: "549755814912" } }]);
});

const participantEvent = "ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE";
const currentUserEvent = "CURRENT_USER_UPDATE";
const currentMemberEvent = "CURRENT_GUILD_MEMBER_UPDATE";
const guestParticipant = { user_id: "12", session_id: "private-session", member: {
  joined_at: "2026-03-19T13:00:00Z", nick: "Sketch", roles: [], bio: "private-bio",
  user: { id: "12", username: "guest", discriminator: "0", public_flags: 64, flags: 999, premium_type: 2,
    avatar_decoration_data: { sku_id: "87", asset: "frame", internal: "private-decoration" } },
} };
const withGuest = { ...instance, participants: [...instance.participants, guestParticipant, { user_id: "12", session_id: "duplicate" }] };

async function command(cmd: string, args?: unknown, evt?: string) {
  post.mockClear();
  receive([1, { cmd, nonce: "read", args, evt }]);
  await flush();
  const reply = post.mock.calls[0]?.[0]?.[1];
  expect(reply).toMatchObject({ cmd, nonce: "read" });
  return reply;
}

async function authenticatedBoard() {
  const frame = await host();
  expect((await command("AUTHENTICATE", { access_token: "test-delegation" })).evt).toBeNull();
  return frame;
}

test("only the authorized Whiteboard frame can refresh its own proxy ticket", async () => {
  const cmd = "REQUEST_PROXY_TICKET_REFRESH";
  await host();
  expect(await command(cmd)).toMatchObject({ evt: "ERROR", data: { code: 4009 } });
  await command("AUTHENTICATE", { access_token: "test-delegation" });
  for (const args of [{ channel_id: "202" }, { application_id: "1" }, { surface: 0 }, [], "ticket"]) {
    expect(await command(cmd, args)).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
  }
  expect(await command(cmd, {}, "OTHER")).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
  expect(native.ticket).not.toHaveBeenCalled();
  native.ticket.mockResolvedValueOnce({ status: 200, body: { ticket: "renewed", extra: "private" } });
  expect((await command(cmd, {})).data).toEqual({ ticket: "renewed" });
  expect(native.ticket).toHaveBeenCalledWith("10", "native-frame-lease", expect.any(AbortSignal));
  expect(post.mock.calls[0][1]).toBe(`https://${WHITEBOARD_APPLICATION_ID}.discordsays.com`);
  expect(native.request).not.toHaveBeenCalled();
  for (const [status, code, expected] of [[429, 4002, 4002], [403, 5012, 5012], [500, 3002, 1000]]) {
    native.ticket.mockResolvedValueOnce({ status, body: { code, message: "private" } });
    const reply = await command(cmd);
    expect(reply).toMatchObject({ evt: "ERROR", data: { code: expected } });
    expect(JSON.stringify(reply)).not.toContain("private");
  }
});

test("replacing the Whiteboard document discards its pending ticket", async () => {
  const frame = await authenticatedBoard();
  frame.hello();
  let finish!: (value: unknown) => void;
  native.ticket.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  post.mockClear();
  receive([1, { cmd: "REQUEST_PROXY_TICKET_REFRESH", nonce: "old" }]);
  await flush();
  const signal = native.ticket.mock.calls[0][2] as AbortSignal;
  frame.hello();
  expect(signal.aborted).toBe(true);
  finish({ status: 200, body: { ticket: "late-private" } });
  await flush();
  expect(JSON.stringify(post.mock.calls)).not.toMatch(/late-private|"old"/);
});

test("Whiteboard exposes the current launch surface, not URL parameters or private identifiers, before OAuth", async () => {
  const context = connected();
  context.proxyTicket = "private-ticket";
  expect(new URL(activityFrameURL(context, "registered-frame")).searchParams.get("surface")).toBe("5");
  await host(context);
  expect((await command("GET_CONTEXT", { channel_id: "999", custom_id: "override" })).data).toEqual({
    surface: { type: 0, channel_id: "101", guild_id: "100" }, launch: {}, platform: "desktop",
  });
  expect((await command("GET_PLATFORM_BEHAVIORS")).data).toEqual({ iosKeyboardResizesView: true });
  for (const cmd of ["GET_CURRENT_USER", "GET_CHANNEL", "USER_SETTINGS_GET_LOCALE"]) {
    expect(await command(cmd)).toMatchObject({ evt: "ERROR", data: { code: 4009 } });
  }
  expect(native.verify).not.toHaveBeenCalled();
});

test("layout follows the handshaken activity, not another frame or its OAuth identity", async () => {
  const frame = await host();
  frame.setVisible(false);
  for (const [event, data] of [["ACTIVITY_PIP_MODE_UPDATE", { is_pip_mode: false }], ["ACTIVITY_LAYOUT_MODE_UPDATE", { layout_mode: 0 }],
    ["FRAME_LAYOUT_MODE_UPDATE", null]] as const) {
    expect(await command("SUBSCRIBE", { frame_id: "other" }, event)).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
    expect(post).toHaveBeenCalledOnce();
    await command("SUBSCRIBE", {}, event);
    const ack = { cmd: "SUBSCRIBE", evt: null, nonce: "read", data: { evt: event } };
    expect(post.mock.calls.map(([packet]) => packet[1])).toEqual(data ? [ack, { cmd: "DISPATCH", evt: event, nonce: null, data }] : [ack]);
    expect(await command("UNSUBSCRIBE", undefined, event)).toMatchObject({ evt: null, data: { evt: event } });
    expect(post).toHaveBeenCalledOnce();
  }
  expect(await command("SUBSCRIBE", undefined, participantEvent)).toMatchObject({ evt: "ERROR", data: { code: 4009 } });
});

test("an unsubscribe, document reload or revoked membership cancels pending layout and context replies", async () => {
  const frame = await host();
  const evt = "ACTIVITY_LAYOUT_MODE_UPDATE";
  const subscribe = [1, { cmd: "SUBSCRIBE", nonce: "sub", evt }];
  receive(subscribe);
  receive([1, { cmd: "UNSUBSCRIBE", nonce: "stop", evt }]);
  await flush();
  expect(post.mock.calls.map(([packet]) => packet[1].nonce)).toEqual(["sub", "stop"]);
  frame.hello();
  post.mockClear();
  receive(subscribe);
  receive([1, { cmd: "GET_CONTEXT", nonce: "stale" }]);
  frame.hello();
  receive(subscribe);
  await flush();
  expect(post.mock.calls.every(([packet]) => packet[0] === 3)).toBe(true);
  receive([0, { v: 1, client_id: WHITEBOARD_APPLICATION_ID, frame_id: "registered-frame" }]);
  await flush();
  expect(post.mock.calls.at(-1)?.[0][1].evt).toBe("READY");
  post.mockClear();
  receive([1, { cmd: "GET_CONTEXT", nonce: "lost" }]);
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...instance, participants: [] });
  await flush();
  expect(post).not.toHaveBeenCalled();
});

test("Whiteboard identity reads require the verified guest and return only public fields for current participants", async () => {
  await host();
  for (const name of ["GET_CURRENT_USER", "GET_USER", "USER_SETTINGS_GET_LOCALE", "GET_CURRENT_USER_GUILD_MEMBER", "GET_ACTIVITY_INSTANCE_CONNECTED_PARTICIPANTS"]) {
    expect(await command(name)).toMatchObject({ evt: "ERROR", data: { code: 4009 } });
  }
  await command("AUTHENTICATE", { access_token: "test-delegation" });
  expect((await command("USER_SETTINGS_GET_LOCALE")).data).toEqual({ locale: "en-US" });
  expect((await command("GET_PLATFORM_BEHAVIORS")).data).toEqual({ iosKeyboardResizesView: true });
  expect((await command("GET_CURRENT_USER")).data).toEqual({ id: "10", username: "artist", discriminator: "0", global_name: null,
    avatar: null, bot: false, public_flags: 0, flags: 0, premium_type: 0, avatar_decoration_data: null });
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", withGuest);
  expect((await command("GET_USER", { id: "12" })).data).toEqual({ id: "12", username: "guest", discriminator: "0", global_name: null,
    avatar: null, bot: false, public_flags: 64, flags: 64, premium_type: 0, avatar_decoration_data: { sku_id: "87", asset: "frame", expires_at: null } });
  const people = (await command("GET_ACTIVITY_INSTANCE_CONNECTED_PARTICIPANTS")).data;
  expect(people.participants).toMatchObject([{ id: "10" }, { id: "12", nickname: "Sketch" }]);
  expect(JSON.stringify(people)).not.toMatch(/private|duplicate|gateway-session|session_id|nonce|999/);
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", instance);
  expect(getUser("12")?.username).toBe("guest");
  expect((await command("GET_USER", { id: "12" })).data).toBeNull();
  expect((await command("GET_USER", { id: "48" })).data).toBeNull();
});

test("Whiteboard Quest reads require a grant and never forward an application, account or timer command", async () => {
  await host();
  const status = "GET_QUEST_ENROLLMENT_STATUS";
  for (const cmd of [status, "GET_QUEST"]) expect(await command(cmd)).toMatchObject({ evt: "ERROR", data: { code: 4009 } });
  await command("AUTHENTICATE", { access_token: "test-delegation" });
  expect(await command("GET_QUEST", { application_id: "99" })).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
  for (const args of [{ quest_id: "30", user_id: "99" }, { quest_id: "0" }, { quest_id: "030" }, { quest_id: 30 }, {}]) {
    expect(await command(status, args)).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
  }
  expect(await command("QUEST_START_TIMER", { quest_id: "30" })).toMatchObject({ evt: "ERROR", data: { code: 4002 } });
  expect(native.quest).not.toHaveBeenCalled();
  const current = { quest_id: "30", external_cta_url: "https://example.org/play", completed_at: null, enrolled_at: null };
  const enrollment = { quest_id: "30", enrolled_at: null, is_enrolled: false };
  native.quest.mockResolvedValueOnce({ status: 200, body: current }).mockResolvedValueOnce({ status: 200, body: enrollment })
    .mockResolvedValueOnce({ status: 200, body: null });
  expect((await command("GET_QUEST")).data).toEqual(current);
  expect((await command(status, { quest_id: "30" })).data).toEqual(enrollment);
  expect(await command(status, { quest_id: "31" })).toMatchObject({ evt: "ERROR", data: { code: 4002, message: "Quest not found: 31" } });
  expect(native.quest.mock.calls.map(([account, lease, id]) => [account, lease, id])).toEqual(
    [undefined, "30", "31"].map(id => ["10", "native-frame-lease", id]));
  expect(native.request).not.toHaveBeenCalled();
});

const questEvent = "QUEST_ENROLLMENT_STATUS_UPDATE";
const questTarget = { quest_id: "30" };
const waitingStatus = { ...questTarget, enrolled_at: null, is_enrolled: false };
const acceptedStatus = { ...questTarget, enrolled_at: "2026-03-19T13:00:00Z", is_enrolled: true };

async function loadBoardQuests() {
  const quests = ["30", "31"].map(id => ({ id, config: { id, config_version: 2, starts_at: "2020-01-01T00:00:00Z",
    expires_at: "2999-01-01T00:00:00Z", rewards_config: { platforms: [0] } } }));
  native.request.mockImplementation(async (method: string, path: string) => {
    if (method === "GET" && path === "/quests/@me") return { status: 200, body: { quests } };
    if (method === "GET" && path === "/quests/@me/claimed") return { status: 200, body: { quests: [] } };
    const id = /^\/quests\/(30|31)\/enroll$/.exec(path)?.[1];
    if (method === "POST" && id) return { status: 200, body: { user_id: "10", quest_id: id, enrolled_at: acceptedStatus.enrolled_at, code: "private" } };
    throw new Error("Unexpected Quest request");
  });
  await fetchQuests();
}

test("Whiteboard authorizes the exact Quest before sending enrollment, never progress or reward data", async () => {
  await host();
  expect(await command("SUBSCRIBE", questTarget, questEvent)).toMatchObject({ evt: "ERROR", data: { code: 4009 } });
  await command("AUTHENTICATE", { access_token: "test-delegation" });
  for (const cmd of ["SUBSCRIBE", "UNSUBSCRIBE"]) {
    for (const args of [undefined, {}, { quest_id: "030" }, { quest_id: 30 }, { ...questTarget, application_id: "42" }]) {
      expect(await command(cmd, args, questEvent)).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
    }
  }
  expect(native.quest).not.toHaveBeenCalled();
  native.quest.mockResolvedValueOnce({ status: 200, body: null }).mockResolvedValueOnce({ status: 200, body: { ...waitingStatus, quest_id: "31" } });
  for (let i = 0; i < 2; i++) expect(await command("SUBSCRIBE", questTarget, questEvent)).toMatchObject({ evt: "ERROR", data: { code: 4002 } });
  native.quest.mockResolvedValueOnce({ status: 200, body: { ...waitingStatus, code: "private" } });
  await command("SUBSCRIBE", questTarget, questEvent);
  expect(post.mock.calls.map(([packet]) => packet)).toEqual([
    [1, { cmd: "SUBSCRIBE", evt: null, nonce: "read", data: { evt: questEvent } }],
    [1, { cmd: "DISPATCH", evt: questEvent, nonce: null, data: waitingStatus }],
  ]);
  expect(native.request).not.toHaveBeenCalled();
  await loadBoardQuests();
  native.quest.mockClear();
  post.mockClear();
  emit("QUESTS_USER_STATUS_UPDATE", { user_status: { ...questTarget, user_id: "10", progress: { private: true } } });
  await enrollQuest("31");
  await flush();
  expect(native.quest).not.toHaveBeenCalled();
  expect(post.mock.calls).toEqual([]);
  native.quest.mockResolvedValueOnce({ status: 200, body: { ...acceptedStatus, code: "private", completed_at: "private" } });
  await enrollQuest("30");
  await flush();
  expect(native.quest.mock.calls.map(([id, lease, quest]) => [id, lease, quest])).toEqual([["10", "native-frame-lease", "30"]]);
  expect(post.mock.calls.map(([packet]) => packet)).toEqual([[1, { cmd: "DISPATCH", evt: questEvent, nonce: null, data: acceptedStatus }]]);
});

test("unsubscribe during authorization cancels the pending Quest snapshot, even after resubscribe", async () => {
  await authenticatedBoard();
  let resolve!: (value: unknown) => void;
  native.quest.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  receive([1, { cmd: "SUBSCRIBE", evt: questEvent, args: questTarget, nonce: "first" }]);
  await flush();
  expect(native.quest).toHaveBeenCalledOnce();
  expect(await command("UNSUBSCRIBE", questTarget, questEvent)).toMatchObject({ evt: null });
  native.quest.mockResolvedValueOnce({ status: 200, body: acceptedStatus });
  await command("SUBSCRIBE", questTarget, questEvent);
  resolve({ status: 200, body: waitingStatus });
  await flush();
  expect(post.mock.calls.filter(([[, value]]) => value.cmd === "DISPATCH").map(([[, value]]) => value.data)).toEqual([acceptedStatus]);
});

test.each(["reload", "expires", "leave", "unsubscribed", "removed"])("a late Quest enrollment event stops on %s", async reason => {
  native.verify.mockResolvedValueOnce({ status: 200, body: { ...authorization, expires: new Date(Date.now() + 60_000).toISOString() } });
  const frame = await authenticatedBoard();
  frame.hello();
  await loadBoardQuests();
  let resolve!: (value: unknown) => void;
  native.quest.mockResolvedValueOnce({ status: 200, body: waitingStatus }).mockReturnValueOnce(new Promise(done => { resolve = done; }));
  await command("SUBSCRIBE", questTarget, questEvent);
  await enrollQuest("30");
  await flush();
  expect(native.quest).toHaveBeenCalledTimes(2);
  const clock = vi.spyOn(Date, "now");
  try {
    if (reason === "expires") clock.mockReturnValue(Date.now() + 120_000);
    if (reason === "reload") frame.hello();
    if (reason === "leave") emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...instance, participants: [] });
    if (reason === "unsubscribed") await command("UNSUBSCRIBE", questTarget, questEvent);
    post.mockClear();
    resolve({ status: 200, body: reason === "removed" ? null : acceptedStatus });
    await flush();
    expect(post.mock.calls).toEqual([]);
  } finally { clock.mockRestore(); }
});

test.each(["reload", "expires", "leave"])("pending Whiteboard enrollment cannot outlive %s", async reason => {
  native.verify.mockResolvedValueOnce({ status: 200, body: { ...authorization, expires: new Date(Date.now() + 60_000).toISOString() } });
  const frame = await authenticatedBoard();
  frame.hello();
  let resolve!: (value: unknown) => void;
  native.quest.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  post.mockClear();
  receive([1, { cmd: "GET_QUEST_ENROLLMENT_STATUS", nonce: "pending", args: { quest_id: "30" } }]);
  await flush();
  expect(native.quest).toHaveBeenCalledOnce();
  const clock = vi.spyOn(Date, "now");
  try {
    if (reason === "reload") frame.hello();
    else if (reason === "expires") clock.mockReturnValue(Date.now() + 120_000);
    else emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...instance, participants: [] });
    resolve({ status: 200, body: { quest_id: "30", enrolled_at: "2026-03-15T00:00:00Z", is_enrolled: true } });
    await flush();
    const replies = post.mock.calls.filter(([[op]]) => op === 1);
    if (reason === "expires") expect(replies[0]?.[0]?.[1]).toMatchObject({ evt: "ERROR", data: { code: 4009 } });
    else expect(replies).toEqual([]);
  } finally { clock.mockRestore(); }
});

test("Whiteboard self-member data never crosses guilds or follows a guest-supplied user", async () => {
  await authenticatedBoard();
  emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user: { id: "10" }, nick: "Host", roles: ["32"], flags: 2,
    bio: "private", joined_at: "2026-03-19T13:00:00Z", avatar_decoration_data: { sku_id: "45", asset: "arc", internal: "private" } });
  const cmd = "GET_CURRENT_USER_GUILD_MEMBER";
  expect((await command(cmd, { guild_id: "100" })).data).toEqual({ guild_id: "100", user_id: "10", nick: "Host", roles: ["32"],
    joined_at: "2026-03-19T13:00:00Z", flags: 2, avatar: null, banner: null, color_string: null, premium_since: null,
    communication_disabled_until: null, pending: false, avatar_decoration_data: { sku_id: "45", asset: "arc", expires_at: null } });
  expect(await command(cmd, { guild_id: "104" })).toMatchObject({ evt: "ERROR", data: { code: 4006 } });
  expect(await command(cmd, { guild_id: "100", user_id: "12" })).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
  expect(await command("GET_USER", { id: 12 })).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
  expect(await command("GET_USER", { id: "012" })).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
  expect(await command("GET_CURRENT_USER", {}, "OTHER")).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
  expect(await command("USER_SETTINGS_GET_LOCALE", { user_id: "12" })).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
});

test("identity subscriptions require a signed-in frame and the exact Whiteboard guild", async () => {
  await host();
  expect(await command("SUBSCRIBE", undefined, currentUserEvent)).toMatchObject({ evt: "ERROR", data: { code: 4009 } });
  expect(await command("SUBSCRIBE", { guild_id: "100" }, currentMemberEvent)).toMatchObject({ evt: "ERROR", data: { code: 4009 } });
  await command("AUTHENTICATE", { access_token: "test-delegation" });
  for (const cmd of ["SUBSCRIBE", "UNSUBSCRIBE"]) {
    for (const args of [undefined, {}, { guild_id: 100 }, { guild_id: "0100" }, { guild_id: "100", user_id: "12" }]) {
      expect(await command(cmd, args, currentMemberEvent)).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
    }
    expect(await command(cmd, { guild_id: "104" }, currentMemberEvent)).toMatchObject({ evt: "ERROR", data: { code: 4006 } });
    expect(await command(cmd, { user_id: "12" }, currentUserEvent)).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
  }
  post.mockClear();
  emit("USER_UPDATE", { id: "10", username: "new" });
  emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user: { id: "10" }, nick: "New" });
  await flush();
  expect(post.mock.calls).toEqual([]);
});

test("a Whiteboard sees only changed public identity fields, after the subscription reply", async () => {
  await authenticatedBoard();
  const guild = { guild_id: "100" };
  const frames = () => post.mock.calls.map(([[, value]]) => value);
  for (const [event, read, args] of [[currentUserEvent, "GET_CURRENT_USER", undefined], [currentMemberEvent, "GET_CURRENT_USER_GUILD_MEMBER", guild]] as const) {
    const { data } = await command(read, args);
    await command("SUBSCRIBE", args, event);
    expect(frames()).toEqual([{ cmd: "SUBSCRIBE", evt: null, nonce: "read", data: { evt: event } }, { cmd: "DISPATCH", evt: event, nonce: null, data }]);
    await command("SUBSCRIBE", args, event);
    expect(frames()).toEqual([{ cmd: "SUBSCRIBE", evt: null, nonce: "read", data: { evt: event } }]);
  }
  post.mockClear();
  emit("USER_UPDATE", { id: "10", email: "private", flags: 999, premium_type: 2 });
  emit("GUILD_MEMBER_UPDATE", { ...guild, user: { id: "10" }, bio: "private" });
  emit("GUILD_MEMBER_UPDATE", { ...guild, user: { id: "12" }, nick: "Other" });
  await flush();
  expect(frames()).toEqual([]);
  emit("USER_UPDATE", { id: "10", username: "draft" });
  emit("USER_UPDATE", { id: "10", username: "renamed", public_flags: 64 });
  emit("GUILD_MEMBER_UPDATE", { ...guild, user: { id: "10" }, nick: "Host", roles: ["32"] });
  await flush();
  expect(frames()).toMatchObject([
    { evt: currentUserEvent, data: { id: "10", username: "renamed", flags: 64, premium_type: 0 } },
    { evt: currentMemberEvent, data: { user_id: "10", nick: "Host", roles: ["32"] } },
  ]);
  expect(JSON.stringify(frames())).not.toMatch(/private|999|draft|Other/);
  expect(await command("UNSUBSCRIBE", { guild_id: "104" }, currentMemberEvent)).toMatchObject({ evt: "ERROR" });
  post.mockClear();
  emit("GUILD_ROLE_UPDATE", { ...guild, role: { id: "32", color: 43981, position: 2, permissions: "0" } });
  await flush();
  expect(frames()).toMatchObject([{ evt: currentMemberEvent, data: { nick: "Host", color_string: "#00abcd" } }]);
  await command("UNSUBSCRIBE", guild, currentMemberEvent);
  post.mockClear();
  emit("GUILD_MEMBER_UPDATE", { ...guild, user: { id: "10" }, nick: "New host" });
  emit("USER_UPDATE", { id: "10", username: "again" });
  await flush();
  expect(frames()).toMatchObject([{ evt: currentUserEvent, data: { username: "again" } }]);
  await command("SUBSCRIBE", guild, currentMemberEvent);
  expect(frames()[1]).toMatchObject({ evt: currentMemberEvent, data: { nick: "New host" } });
});

test("a reauthorized Whiteboard document must resubscribe to its own identity snapshots", async () => {
  const frame = await authenticatedBoard();
  frame.hello();
  await command("SUBSCRIBE", undefined, currentUserEvent);
  frame.hello();
  receive([0, { v: 1, encoding: "json", client_id: WHITEBOARD_APPLICATION_ID, frame_id: "registered-frame" }]);
  await flush();
  expect((await command("AUTHENTICATE", { access_token: "new-document" })).evt).toBeNull();
  post.mockClear();
  emit("USER_UPDATE", { id: "10", username: "new" });
  await flush();
  expect(post.mock.calls).toEqual([]);
  await command("SUBSCRIBE", undefined, currentUserEvent);
  expect(post.mock.calls[1][0][1]).toMatchObject({ evt: currentUserEvent, data: { username: "new" } });
});

test("participant subscription publishes after acceptance, coalesces hydration and stops after removal or unsubscribe", async () => {
  await authenticatedBoard();
  const snapshot = () => post.mock.calls.map(([[, value]]) => [value.evt, value.data.participants?.map((row: { id: string }) => row.id)]);
  await command("SUBSCRIBE", undefined, participantEvent);
  expect(snapshot()).toEqual([[null, undefined], [participantEvent, ["10"]]]);
  post.mockClear();
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", withGuest);
  await flush();
  expect(snapshot()).toEqual([[participantEvent, ["10", "12"]]]);
  expect(post.mock.calls[0][0][1].data.participants[1].nickname).toBe("Sketch");
  post.mockClear();
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", withGuest);
  await flush();
  expect(post.mock.calls).toEqual([]);
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", instance);
  await flush();
  expect(snapshot()).toEqual([[participantEvent, ["10"]]]);
  await command("UNSUBSCRIBE", undefined, participantEvent);
  post.mockClear();
  emit("EMBEDDED_ACTIVITY_UPDATE_V2", withGuest);
  await flush();
  expect(post.mock.calls).toEqual([]);
  await command("SUBSCRIBE", undefined, participantEvent);
  expect(snapshot()).toEqual([[null, undefined], [participantEvent, ["10", "12"]]]);
});

test.each(["reload", "expires", "account", "leave", "permission loss"])("queued profile, member and participant updates cannot outlive %s", async (reason) => {
  native.verify.mockResolvedValueOnce({ status: 200, body: { ...authorization, expires: new Date(Date.now() + 60_000).toISOString() } });
  const frame = await authenticatedBoard();
  frame.hello();
  await command("SUBSCRIBE", undefined, participantEvent);
  await command("SUBSCRIBE", undefined, currentUserEvent);
  await command("SUBSCRIBE", { guild_id: "100" }, currentMemberEvent);
  post.mockClear();
  const clock = vi.spyOn(Date, "now");
  try {
    emit("EMBEDDED_ACTIVITY_UPDATE_V2", withGuest);
    emit("USER_UPDATE", { id: "10", username: "new" });
    emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user: { id: "10" }, nick: "New host" });
    if (reason === "expires") clock.mockReturnValue(Date.now() + 120_000);
    else if (reason === "permission loss") emit("GUILD_MEMBER_UPDATE", { guild_id: "100", user: { id: "10" }, pending: true });
    else if (reason === "reload") frame.hello();
    else if (reason === "account") signIn("99", "other-session");
    else emit("EMBEDDED_ACTIVITY_UPDATE_V2", { ...instance, participants: [guestParticipant] });
    await flush();
    expect(post.mock.calls.filter(([[op]]) => op === 1)).toEqual([]);
    if (reason === "expires") expect(await command("GET_CURRENT_USER")).toMatchObject({ evt: "ERROR", data: { code: 4009 } });
  } finally { clock.mockRestore(); }
});

test.each(["application", "account", "scopes", "expired"])("authentication rejects %s mismatch without echoing credentials", async (kind) => {
  const body = { ...authorization, application: { ...application }, user: { ...authorization.user }, scopes: [...authorization.scopes] };
  if (kind === "application") body.application.id = "another-app";
  if (kind === "account") body.user.id = "another-user";
  if (kind === "scopes") body.scopes = ["identify"];
  if (kind === "expired") body.expires = "2000-01-01T00:00:00Z";
  native.verify.mockResolvedValue({ status: 200, body });
  await host(); receive([1, { cmd: "AUTHENTICATE", nonce: "bad-auth", args: { access_token: "private-test-value" } }]);
  await flush();
  const response = post.mock.calls[0]?.[0];
  expect(response).toEqual([1, { cmd: "AUTHENTICATE", evt: "ERROR", nonce: "bad-auth", data: kind === "application"
    ? { code: 4007, message: "Activity application does not match." } : { code: 4009, message: "Activity authorization could not be verified." } }]);
  expect(JSON.stringify(response)).not.toContain("private-test-value");
});

test("pending command nonces cannot authorize twice and reload discards prior document requests", async () => {
  let complete: ((value: { status: number; body: EmbeddedActivityAuthorization }) => void) | undefined;
  native.verify.mockImplementation(() => new Promise((resolve) => { complete = resolve; }));
  const runtime = await host();
  runtime.hello();
  const command = [1, { cmd: "AUTHENTICATE", nonce: "once", args: { access_token: "test-delegation" } }];
  receive(command); receive(command);
  await flush();
  complete?.({ status: 200, body: authorization });
  await flush();
  expect(post.mock.calls.filter(([frame]) => frame[1]?.nonce === "once")).toEqual([
    [[1, { cmd: "AUTHENTICATE", evt: null, nonce: "once", data: { ...authorization, access_token: "test-delegation" } }], `https://${WHITEBOARD_APPLICATION_ID}.discordsays.com`],
  ]);
  runtime.hello();
  post.mockClear();
  receive([0, { v: 1, encoding: "json", client_id: WHITEBOARD_APPLICATION_ID, frame_id: "registered-frame" }]);
  await flush(); post.mockClear();
  receive([1, { cmd: "AUTHENTICATE", nonce: "old-document", args: { access_token: "test-delegation" } }]);
  await flush();
  runtime.hello();
  post.mockClear();
  complete?.({ status: 200, body: authorization });
  await flush();
  expect(post.mock.calls).toEqual([]);
});

test("subscriptions preserve event correlation, emit genuine orientation changes and stop on unsubscribe", async () => {
  const orientation = Object.assign(new EventTarget(), { type: "landscape-primary" });
  vi.stubGlobal("screen", { orientation });
  await host();
  receive([1, { cmd: "AUTHENTICATE", nonce: "authenticate", args: { access_token: "test-delegation" } }]);
  await flush(); post.mockClear();
  receive([1, { cmd: "SUBSCRIBE", evt: "ORIENTATION_UPDATE", nonce: "subscribe", args: undefined }]);
  await flush();
  expect(post.mock.calls[0]?.[0]).toEqual([1, { cmd: "SUBSCRIBE", evt: null, nonce: "subscribe", data: { evt: "ORIENTATION_UPDATE" } }]);
  post.mockClear();
  orientation.dispatchEvent(new Event("change"));
  expect(post.mock.calls[0]?.[0]).toEqual([1, { cmd: "DISPATCH", evt: "ORIENTATION_UPDATE", nonce: null, data: { screen_orientation: 1, orientation: "landscape" } }]);
  receive([1, { cmd: "UNSUBSCRIBE", evt: "ORIENTATION_UPDATE", nonce: "unsubscribe", args: undefined }]);
  await flush(); post.mockClear();
  orientation.dispatchEvent(new Event("change"));
  expect(post.mock.calls).toEqual([]);
});

const webLink = "https://example.org/guide?chapter=2";
const requestLink = (nonce: string, url = webLink) => receive([1, { cmd: "OPEN_EXTERNAL_LINK", args: { url }, nonce }]);

function pendingDecision() {
  let answer!: (result: string | null) => void;
  vi.mocked(confirmActivityLink).mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
  return answer;
}

test("an embedded guest can ask before OAuth but cannot open two links or skip the cooldown", async () => {
  const frame = await host();
  vi.stubGlobal("performance", { now: () => 2000 });
  frame.setVisible(false);
  requestLink("hidden");
  await flush();
  expect(confirmActivityLink).not.toHaveBeenCalled();
  frame.setVisible(true);
  const answer = pendingDecision();
  requestLink("first");
  requestLink("busy");
  await flush();
  expect(Browser.OpenURL).not.toHaveBeenCalled();
  answer(webLink);
  await flush();
  requestLink("cooldown");
  await flush();
  expect(confirmActivityLink).toHaveBeenCalledExactlyOnceWith(webLink, "10", expect.any(AbortSignal));
  expect(Browser.OpenURL).toHaveBeenCalledExactlyOnceWith(webLink);
  expect(post.mock.calls.map(([[, result]]) => [result.nonce, result.data.opened])).toEqual([
    ["hidden", false], ["busy", false], ["first", true], ["cooldown", false],
  ]);
});

test.each(["hide", "close", "reload", "logout", "decline"])("%s while reviewing a guest link cannot launch a browser", async (reason) => {
  const frame = await host();
  frame.hello();
  const answer = pendingDecision();
  requestLink("reviewing");
  await flush();
  expect(confirmActivityLink).toHaveBeenCalledOnce();
  if (reason === "hide") { frame.setVisible(false); frame.setVisible(true); }
  if (reason === "close") frame.dispose();
  if (reason === "reload") frame.hello();
  if (reason === "logout") emit("LOGOUT", null);
  answer(reason === "decline" ? null : webLink);
  await flush();
  expect(Browser.OpenURL).not.toHaveBeenCalled();
  if (reason === "hide" || reason === "decline") expect(post.mock.lastCall?.[0][1].data).toEqual({ opened: false });
  else expect(post.mock.calls.some(([[, result]]) => result.nonce === "reviewing")).toBe(false);
});

test.each(["hide", "close", "reload", "logout", "expire"])("Whiteboard image review closes on %s and cannot share a late URL", async (reason) => {
  vi.useFakeTimers();
  try {
    native.verify.mockResolvedValueOnce({ status: 200, body: { ...authorization, expires: new Date(Date.now() + 60_000).toISOString() } });
    const frame = await host();
    frame.hello();
    receive([1, { cmd: "AUTHENTICATE", nonce: "authenticate", args: { access_token: "test-delegation" } }]);
    await flush();
    post.mockClear();
    let finish!: (value: { image_url: string }) => void;
    vi.mocked(chooseActivityImage).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const start = (nonce: string, args?: object) => receive([1, { cmd: "INITIATE_IMAGE_UPLOAD", nonce, args }]);
    start("unexpected", { path: "ignored" });
    start("chosen");
    start("duplicate");
    await flush();
    expect(chooseActivityImage).toHaveBeenCalledOnce();
    expect(post.mock.calls.map(([[, result]]) => [result.nonce, result.data.code])).toEqual([["unexpected", 4000], ["duplicate", 4002]]);
    const signal = vi.mocked(chooseActivityImage).mock.calls[0][2];
    expect(signal.aborted).toBe(false);
    if (reason === "hide") { frame.setVisible(false); frame.setVisible(true); }
    if (reason === "close") frame.dispose();
    if (reason === "reload") frame.hello();
    if (reason === "logout") emit("LOGOUT", null);
    if (reason === "expire") vi.advanceTimersByTime(60_000);
    expect(signal.aborted).toBe(true);
    finish({ image_url: "https://cdn.discordapp.com/attachments/11/late.png" });
    await flush();
    expect(post.mock.calls.some(([[, result]]) => result.data?.image_url)).toBe(false);
  } finally { vi.useRealTimers(); }
});

test.each(["GET_SKUS", "GET_ENTITLEMENTS"])("Whiteboard %s is bound to the delegated app with plain and embedded reply shapes", async (cmd) => {
  await host();
  expect(await command(cmd)).toMatchObject({ evt: "ERROR", data: { code: 4009 } });
  await command("AUTHENTICATE", { access_token: "test-delegation" });
  expect(await command(cmd, { application_id: "77" })).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
  expect(native.store).not.toHaveBeenCalled();
  const rows = [{ id: "44", application_id: WHITEBOARD_APPLICATION_ID }];
  native.store.mockResolvedValue({ status: 200, body: rows });
  expect((await command(cmd)).data).toEqual(rows);
  expect((await command(cmd + "_EMBEDDED", {})).data).toEqual({ [cmd === "GET_SKUS" ? "skus" : "entitlements"]: rows });
  expect(native.store).toHaveBeenLastCalledWith("10", "native-frame-lease", cmd === "GET_SKUS", expect.any(AbortSignal));
});

const grantAdded = "ENTITLEMENT_CREATE", grantRemoved = "ENTITLEMENT_DELETE";
function boardGrantQueue() {
  let deliver!: (event: unknown) => void;
  let revision = 0;
  native.subscribeGrants.mockImplementation(async (_account, _lease, _name, enable) => enable ? String(++revision) : "");
  native.nextGrant.mockImplementation(() => new Promise((resolve) => { deliver = resolve; }));
  return async (name: string, subscription: string) => {
    deliver({ name, subscription, entitlement: { id: "77", deleted: name === grantRemoved } });
    await flush();
  };
}

test("Whiteboard grant events require authorization and accept no account or app filter", async () => {
  await host();
  expect(await command("SUBSCRIBE", {}, grantAdded)).toMatchObject({ evt: "ERROR", data: { code: 4009 } });
  await command("AUTHENTICATE", { access_token: "test-delegation" });
  expect(await command("SUBSCRIBE", { application_id: "99" }, grantRemoved)).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
  expect(await command("SUBSCRIBE", {}, "ENTITLEMENT_UPDATE")).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
  expect(native.subscribeGrants).not.toHaveBeenCalled();
  expect(native.nextGrant).not.toHaveBeenCalled();
});

test("subscriptions deliver one grant envelope, ignore a retired token and keep removals independent", async () => {
  const send = boardGrantQueue();
  await authenticatedBoard();
  for (const name of [grantAdded, grantAdded, grantRemoved]) {
    expect(await command("SUBSCRIBE", {}, name)).toMatchObject({ evt: null, data: { evt: name } });
  }
  expect(native.nextGrant).toHaveBeenCalledOnce();
  post.mockClear();
  await send(grantAdded, "1");
  expect(post.mock.calls[0][0]).toEqual([1, { evt: grantAdded, cmd: "DISPATCH", nonce: null, data: { entitlement: { id: "77", deleted: false } } }]);
  await command("UNSUBSCRIBE", undefined, grantAdded);
  await command("SUBSCRIBE", undefined, grantAdded);
  post.mockClear();
  await send(grantAdded, "1");
  await send(grantRemoved, "2");
  await send(grantAdded, "3");
  expect(post.mock.calls.map(([[, msg]]) => msg.evt)).toEqual([grantRemoved, grantAdded]);
});

test.each(["reload", "logout", "expiry"])("Whiteboard drops an in-flight grant on %s", async (reason) => {
  const send = boardGrantQueue();
  vi.useFakeTimers();
  try {
    native.verify.mockResolvedValueOnce({ status: 200, body: { ...authorization, expires: new Date(Date.now() + 60_000).toISOString() } });
    const frame = await authenticatedBoard();
    frame.hello();
    await command("SUBSCRIBE", {}, grantAdded);
    post.mockClear();
    if (reason === "reload") frame.hello();
    if (reason === "logout") emit("LOGOUT", null);
    if (reason === "expiry") vi.advanceTimersByTime(60_000);
    await send(grantAdded, "1");
    expect(post.mock.calls.some(([[, msg]]) => msg.evt === grantAdded)).toBe(false);
    expect(native.nextGrant.mock.calls[0][2].aborted).toBe(true);
  } finally { vi.useRealTimers(); }
});

const buy = "START_PURCHASE", product = { sku_id: "33" };
test("only a visible authorized frame can select a SKU and it cannot supply payment or owner fields", async () => {
  const frame = await host();
  expect(await command(buy, product)).toMatchObject({ evt: "ERROR", data: { code: 4009 } });
  await command("AUTHENTICATE", { access_token: "test-delegation" });
  for (const extra of [{ pid: -1 }, { pid: "4" }, { sku_id: "0" }, { application_id: "12" }, { test_mode: true }, { payment_source_id: "44" }]) {
    expect(await command(buy, { ...product, ...extra })).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
  }
  frame.setVisible(false);
  expect(await command(buy, product)).toMatchObject({ evt: "ERROR", data: { code: 4002 } });
  expect(openActivityPurchase).not.toHaveBeenCalled();
});

test("a canceled or failed item review never returns a grant or leaks billing errors", async () => {
  await authenticatedBoard();
  vi.mocked(openActivityPurchase).mockResolvedValueOnce({ outcome: "canceled" }).mockRejectedValueOnce(new Error("private billing data"));
  expect(await command(buy, product)).toMatchObject({ evt: "ERROR", data: { code: 5008 } });
  expect(await command(buy, product)).toMatchObject({ evt: "ERROR", data: { code: 5009, message: "Purchase failed." } });
  expect(native.receipt).not.toHaveBeenCalled();
});

test("only the native receipt projection reaches the game after item checkout", async () => {
  await authenticatedBoard();
  vi.mocked(openActivityPurchase).mockResolvedValueOnce({ outcome: "purchased", ids: ["81"] });
  const rows = [{ id: "81", sku_id: "33", application_id: WHITEBOARD_APPLICATION_ID, user_id: "10" }];
  native.receipt.mockResolvedValueOnce({ status: 200, body: rows });
  expect(await command(buy, { ...product, pid: 0 })).toEqual({ cmd: buy, nonce: "read", evt: null, data: rows });
  expect(native.receipt).toHaveBeenCalledExactlyOnceWith("10", "native-frame-lease", "33", ["81"], expect.any(AbortSignal));
});

test("subscription opening answers once and keeps the Whiteboard from stacking another payment", async () => {
  await authenticatedBoard();
  let close!: () => void;
  vi.mocked(openActivityPurchase).mockImplementationOnce(async (_target, _review, opened) => {
    await opened();
    return new Promise((resolve) => { close = () => resolve({ outcome: "subscription" }); });
  });
  expect(await command(buy, product)).toMatchObject({ evt: null, data: null });
  post.mockClear();
  receive([1, { cmd: buy, nonce: "again", args: product }]);
  await flush();
  expect(post.mock.lastCall?.[0][1]).toMatchObject({ nonce: "again", evt: "ERROR", data: { code: 4002 } });
  close(); await flush();
  expect(post).toHaveBeenCalledOnce();
  expect(native.receipt).not.toHaveBeenCalled();
});

test.each(["hidden", "reload", "logout"])("a late item receipt is dropped for a %s board", async (action) => {
  const frame = await authenticatedBoard();
  frame.hello();
  let complete!: () => void;
  vi.mocked(openActivityPurchase).mockImplementationOnce(() => new Promise((resolve) => { complete = () => resolve({ outcome: "purchased", ids: ["81"] }); }));
  receive([1, { cmd: buy, nonce: "late", args: product }]);
  await flush();
  if (action === "hidden") frame.setVisible(false);
  if (action === "reload") frame.hello();
  if (action === "logout") emit("LOGOUT", null);
  expect(vi.mocked(openActivityPurchase).mock.calls[0][1].signal.aborted).toBe(true);
  complete(); await flush();
  expect(native.receipt).not.toHaveBeenCalled();
  expect(post.mock.calls.some(([[, result]]) => result.nonce === "late" && !result.evt)).toBe(false);
});

const momentCmd = "OPEN_SHARE_MOMENT_DIALOG";
const momentArgs = { mediaUrl: "https://cdn.discordapp.com/attachments/42/image.png?ex=3&is=9&hm=signed" };

test("Whiteboard only offers an exact image request from an authorized visible frame", async () => {
  const frame = await host();
  expect(await command(momentCmd, momentArgs)).toMatchObject({ evt: "ERROR", data: { code: 4009 } });
  await command("AUTHENTICATE", { access_token: "test-delegation" });
  for (const mediaUrl of ["http://cdn.discordapp.com/drawing", "https://cdn.discordapp.com:4444/test", "https://user@media.discordapp.net/image",
    "https://media.discordapp.net.evil.invalid/test", "https://cdn.discordapp.com/test?ACCESS_TOKEN=private", "https://cdn.discordapp.com/test#private",
    "https://cdn.discordapp.com/" + "a".repeat(1024)]) {
    expect(await command(momentCmd, { mediaUrl })).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
  }
  expect(await command(momentCmd, { ...momentArgs, channelId: "201" })).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
  expect(await command(momentCmd, momentArgs, "READY")).toMatchObject({ evt: "ERROR", data: { code: 4000 } });
  frame.setVisible(false);
  expect(await command(momentCmd, momentArgs)).toMatchObject({ evt: "ERROR", data: { code: 4002 } });
  expect(shareActivityMoment).not.toHaveBeenCalled();
});

test("moment cooldown starts on dismissal and the guest gets no recipients or delivery report", async () => {
  let now = 100;
  vi.stubGlobal("performance", { now: () => now });
  await authenticatedBoard();
  post.mockClear();
  let close!: (result: null) => void;
  vi.mocked(shareActivityMoment).mockReturnValueOnce(new Promise((resolve) => { close = resolve; }));
  receive([1, { cmd: momentCmd, args: momentArgs, nonce: "review" }]);
  await flush();
  expect(post).not.toHaveBeenCalled();
  expect(shareActivityMoment).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ accountId: "10" }), "native-frame-lease", momentArgs.mediaUrl, expect.any(AbortSignal));
  expect(await command(momentCmd, momentArgs)).toMatchObject({ evt: "ERROR", data: { code: 5011 } });
  expect(await command("INITIATE_IMAGE_UPLOAD")).toMatchObject({ evt: "ERROR", data: { code: 4002 } });
  now += 3000;
  close(null);
  await flush();
  expect(post.mock.lastCall?.[0]).toEqual([1, { cmd: momentCmd, nonce: "review", evt: null, data: null }]);
  now += 999;
  expect(await command(momentCmd, momentArgs)).toMatchObject({ evt: "ERROR", data: { code: 5011 } });
  now++;
  vi.mocked(shareActivityMoment).mockResolvedValueOnce(null);
  expect(await command(momentCmd, momentArgs)).toMatchObject({ evt: null, data: null });
});

test.each(["hide", "close", "reload", "logout", "expire"])("Whiteboard moment approval is withdrawn on %s", async (reason) => {
  vi.useFakeTimers();
  try {
    native.verify.mockResolvedValueOnce({ status: 200, body: { ...authorization, expires: new Date(Date.now() + 60_000).toISOString() } });
    const frame = await host();
    frame.hello();
    await command("AUTHENTICATE", { access_token: "test-delegation" });
    vi.mocked(shareActivityMoment).mockImplementationOnce((_context, _lease, _url, signal) =>
      new Promise((resolve) => signal.addEventListener("abort", () => resolve(null), { once: true })));
    post.mockClear();
    receive([1, { cmd: momentCmd, nonce: "moment", args: momentArgs }]);
    await flush();
    const signal = vi.mocked(shareActivityMoment).mock.calls[0][3];
    expect(signal.aborted).toBe(false);
    if (reason === "hide") frame.setVisible(false);
    if (reason === "close") frame.dispose();
    if (reason === "reload") frame.hello();
    if (reason === "logout") emit("LOGOUT", null);
    if (reason === "expire") vi.advanceTimersByTime(60_000);
    await flush();
    expect(signal.aborted).toBe(true);
    expect(post.mock.calls.some(([[, result]]) => result.nonce === "moment" && !result.evt)).toBe(false);
  } finally { vi.useRealTimers(); }
});

test("an image chooser cancellation rejects its command without inventing an uploaded URL", async () => {
  vi.mocked(chooseActivityImage).mockRejectedValue(new DOMException("Upload canceled", "AbortError"));
  await host();
  receive([1, { cmd: "AUTHENTICATE", nonce: "authenticate", args: { access_token: "test-delegation" } }]);
  await flush(); post.mockClear();
  receive([1, { cmd: "INITIATE_IMAGE_UPLOAD", nonce: "canceled-upload", args: undefined }]);
  await flush();
  expect(post.mock.calls[0]?.[0]).toEqual([1, { cmd: "INITIATE_IMAGE_UPLOAD", evt: "ERROR", nonce: "canceled-upload", data: { code: 5000, message: "The request was canceled." } }]);
});

test("cancellation, permission loss and account switches invalidate pending commands", async () => {
  let finish: ((value: { status: number; body: EmbeddedActivityAuthorization }) => void) | undefined;
  native.verify.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  const context = connected();
  await host(context);
  receive([1, { cmd: "AUTHENTICATE", nonce: "pending", args: { access_token: "test-delegation" } }]);
  await flush();
  rpc?.dispose();
  finish?.({ status: 200, body: authorization });
  await flush();
  expect(post.mock.calls).toEqual([]);
  signIn("11", "new-session");
  expect(() => requireActivitySession(context)).toThrow(/session changed/);
  expect(useEmbeddedActivitiesStore.getState().connected.size).toBe(0);
  signIn(); await host();
  emit("CHANNEL_UPDATE", { id: "101", permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: String(Permissions.USE_EMBEDDED_ACTIVITIES) }] });
  receive([1, { cmd: "AUTHENTICATE", nonce: "denied", args: { access_token: "test-delegation" } }]);
  await flush();
  expect(post.mock.calls).toEqual([]);
});

test("native context refusal cannot announce SDK readiness or authenticate a guest", async () => {
  native.open.mockResolvedValue({ status: 403, body: { code: 50013, message: "Missing Permissions" } });
  const failure = vi.fn();
  rpc = new EmbeddedActivityRPC(connected(), "registered-frame", { contentWindow: guest } as unknown as HTMLIFrameElement, failure);
  receive([0, { v: 1, encoding: "json", client_id: WHITEBOARD_APPLICATION_ID, frame_id: "registered-frame" }]);
  await flush();
  receive([1, { cmd: "AUTHENTICATE", nonce: "denied-context", args: { access_token: "test-delegation" } }]);
  await flush();
  expect(post.mock.calls).toEqual([]);
  expect(native.verify).not.toHaveBeenCalled();
  expect(failure).toHaveBeenCalledWith("The native activity context could not be opened.");
});

test("disposal aborts native work and closes only its own lease without the canceled signal", async () => {
  let pendingSignal: AbortSignal | undefined;
  native.verify.mockImplementation((_account: string, _lease: string, _credential: string, _testMode: boolean, signal: AbortSignal) => {
    pendingSignal = signal;
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(new DOMException("Canceled", "AbortError")), { once: true }));
  });
  const runtime = await host();
  receive([1, { cmd: "AUTHENTICATE", nonce: "pending-native", args: { access_token: "test-delegation" } }]);
  await flush();
  expect(pendingSignal?.aborted).toBe(false);
  runtime.dispose();
  await flush();
  expect(pendingSignal?.aborted).toBe(true);
  expect(native.close).toHaveBeenCalledWith("10", "native-frame-lease");
  expect(native.setActivity).not.toHaveBeenCalled();
  expect(post.mock.calls).toEqual([]);
});

test("a lease arriving after frame disposal is closed and never announces READY", async () => {
  let finish!: (value: { status: number; body: { lease: string } }) => void;
  native.open.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const runtime = await host();
  runtime.dispose();
  finish({ status: 200, body: { lease: "late-native-lease" } });
  await flush();
  expect(native.close).toHaveBeenCalledWith("10", "late-native-lease");
  expect(post.mock.calls).toEqual([]);
});
