import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import type { ConnectionData } from "@/discord/connections";
import { ME } from "@/platform/mock/fixtures/users";
import { on as onMockEvent } from "@/platform/mock/emitter";
import { connectionRoutes, mockConnections } from "@/platform/mock/rest/connections";
import { consoleConnectionRoutes, mockConsoleConnections, openMockConsoleAuthorization } from "@/platform/mock/rest/consoleConnections";
import { fail, type Req } from "@/platform/mock/rest/core";
import { questRoutes } from "@/platform/mock/rest/quests";
import * as mock from "@/platform/mock/state";
import type { APIResponse, GatewayDispatch } from "@/platform/types";
import { fetchConnections, openConnectionAuthorization } from "./actions/connections";
import { api } from "./actions/messages";
import { dispatch, emit } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { useUserStore } from "./user";
import {
  acknowledgeConsoleAuthorizationOpened, closeConsoleConnectionAuthorization, continueConsoleConnectionAuthorization,
  useConsoleConnectionAuthorization, type ConsoleProvider,
} from "./consoleConnectionAuthorization";

const native = vi.hoisted(() => ({ request: vi.fn(), requestWithOptions: vi.fn(), openURL: vi.fn(), offline: false }));
const challenge = vi.hoisted(() => vi.fn());
vi.mock("@/views/authentication/MFAPrompt", () => ({ promptForMFA: challenge }));
vi.mock("@/platform/native", () => ({ DiscordService: { request: native.request, requestWithOptions: native.requestWithOptions }, get isMock() { return native.offline; }, proxied: (url: string) => url }));
vi.mock("@wailsio/runtime", () => ({ Browser: { OpenURL: native.openURL } }));

function request(method: string, path: string, query: Record<string, string[]> | null, body: unknown): APIResponse {
  for (const route of [...consoleConnectionRoutes, ...connectionRoutes, ...questRoutes]) {
    const match = route.pattern.exec(path);
    if (method !== route.method || !match) continue;
    const req: Req = { method, path, query: query ?? {}, body: (body ?? {}) as Record<string, unknown>, params: match.slice(1) };
    if (route.matches && !route.matches(req, mock.mockState())) continue;
    return structuredClone(route.handler(req, mock.mockState()));
  }
  return fail(404, 0, "Unknown offline route.");
}

beforeEach(() => {
  emit("LOGOUT", null);
  vi.spyOn(mock, "mockState").mockReturnValue(mock.createState());
  useUserStore.setState({ currentUserId: ME.id, authSession: null });
  useLurkingStore.setState({ generation: useLurkingStore.getState().generation + 1, sessionId: "console-test-session", connected: true });
  native.offline = false;
  native.request.mockReset().mockImplementation(request);
  native.requestWithOptions.mockReset();
  challenge.mockReset();
  native.openURL.mockReset().mockImplementation((url: string) => {
    const provider = new URL(url).pathname.slice(1) as ConsoleProvider;
    return openMockConsoleAuthorization(provider, url);
  });
  mockConsoleConnections(mock.mockState()).outcome = "waiting";
});
afterEach(() => {
  const flow = useConsoleConnectionAuthorization.getState().flow;
  if (flow) closeConsoleConnectionAuthorization(flow.id);
  vi.restoreAllMocks();
});

function flow() {
  const value = useConsoleConnectionAuthorization.getState().flow;
  if (!value) throw new Error("The console wizard is closed.");
  return value;
}

async function open(provider: ConsoleProvider = "xbox") {
  const opened = openConnectionAuthorization(provider);
  const id = flow().id;
  acknowledgeConsoleAuthorizationOpened(id);
  await opened;
  return id;
}

async function start(provider: ConsoleProvider = "xbox") {
  const id = await open(provider);
  await continueConsoleConnectionAuthorization(id);
  await continueConsoleConnectionAuthorization(id);
  return id;
}

function callback(provider: ConsoleProvider, state?: string) {
  const attempt = mockConsoleConnections(mock.mockState()).attempts.get(provider);
  if (!attempt) throw new Error("No console authorization is pending.");
  dispatch({ t: "USER_CONNECTIONS_LINK_CALLBACK", s: 1, d: { provider, callback_code: attempt.callbackCode, callback_state: state ?? attempt.state } });
}

async function consent(provider: ConsoleProvider) {
  callback(provider);
  await vi.waitFor(() => expect(flow()).toMatchObject({ step: "discord-consent", busy: false }));
}

test("the public command resolves only after its wizard mounts, without claiming a connection", async () => {
  let resolved = false;
  const opened = openConnectionAuthorization("xbox").then(() => { resolved = true; });
  await Promise.resolve();
  expect(resolved).toBe(false);
  expect(flow().step).toBe("landing");
  acknowledgeConsoleAuthorizationOpened(flow().id);
  await opened;
  expect(resolved).toBe(true);
  expect((await fetchConnections()).some((account) => account.type === "xbox")).toBe(false);
  expect(native.openURL).not.toHaveBeenCalled();
});

test("closing before mount rejects the opener and cannot close a newer provider wizard", async () => {
  const pending = openConnectionAuthorization("xbox");
  const first = flow().id;
  const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  closeConsoleConnectionAuthorization(first);
  await rejected;
  const second = await open("playstation");
  closeConsoleConnectionAuthorization(first);
  expect(flow()).toMatchObject({ id: second, provider: "playstation", step: "landing" });
});

test.each(["xbox", "playstation"] as const)("%s opens the native desktop flow and needs both consents plus a canonical connection", async (provider) => {
  const id = await start(provider);
  expect(flow().step).toBe("waiting");
  expect((await fetchConnections()).some((account) => account.type === provider)).toBe(false);
  dispatch({ t: "USER_CONNECTIONS_UPDATE", s: 2, d: {} });
  expect(flow().step).toBe("waiting");
  await consent(provider);
  expect(JSON.stringify(flow())).not.toContain("offline-provider-code");
  expect(JSON.stringify(flow())).not.toContain("offline-xbox-1");
  expect((await fetchConnections()).some((account) => account.type === provider)).toBe(false);
  await continueConsoleConnectionAuthorization(id);
  expect(flow().step).toBe("success");
  expect((await fetchConnections()).find((account) => account.type === provider)).toMatchObject({ revoked: false, verified: true });
  const completion = native.request.mock.calls.find(([method, path]) => method === "POST" && path === `/connections/${provider}/callback`);
  expect(completion?.[3]).toMatchObject({ insecure: false, friend_sync: false, two_way_link_code: "offline-discord-code-1" });
});

test("callbacks from another provider, a reopened browser or a consumed attempt cannot authorize the active wizard", async () => {
  const id = await start();
  const old = mockConsoleConnections(mock.mockState()).attempts.get("xbox")?.state;
  await continueConsoleConnectionAuthorization(id);
  callback("xbox", old);
  const current = mockConsoleConnections(mock.mockState()).attempts.get("xbox");
  dispatch({ t: "USER_CONNECTIONS_LINK_CALLBACK", s: 3, d: { provider: "playstation", callback_code: current?.callbackCode, callback_state: current?.state } });
  expect(flow().step).toBe("waiting");
  await consent("xbox");
  const reads = native.request.mock.calls.filter(([method, path]) => method === "GET" && path === "/oauth2/authorize").length;
  callback("xbox");
  expect(native.request.mock.calls.filter(([method, path]) => method === "GET" && path === "/oauth2/authorize")).toHaveLength(reads);
});

test("browser failure remains retryable and does not add a connection", async () => {
  native.openURL.mockRejectedValueOnce(new Error("Browser refused"));
  const id = await start();
  expect(flow().step).toBe("error");
  expect((await fetchConnections()).some((account) => account.type === "xbox")).toBe(false);
  await continueConsoleConnectionAuthorization(id);
  expect(flow().step).toBe("pre-connect");
  await continueConsoleConnectionAuthorization(id);
  expect(flow().step).toBe("waiting");
  await consent("xbox");
  await continueConsoleConnectionAuthorization(id);
  expect(flow().step).toBe("success");
});

test("an authorization for another Discord account is not presented or submitted", async () => {
  const id = await start();
  native.request.mockImplementation((method, path, query, body) => method === "GET" && path === "/oauth2/authorize"
    ? { status: 200, body: { application: { id: "622174530214821906", name: "Xbox" }, user: { id: "someone-else" } } }
    : request(method, path, query, body));
  callback("xbox");
  await vi.waitFor(() => expect(flow().step).toBe("error"));
  await continueConsoleConnectionAuthorization(id);
  expect(native.request.mock.calls.some(([method, path]) => method === "POST" && path === "/oauth2/authorize")).toBe(false);
});

test("changing the gateway or authenticated account invalidates pending callbacks", async () => {
  await start();
  const attempt = mockConsoleConnections(mock.mockState()).attempts.get("xbox");
  useLurkingStore.setState({ generation: useLurkingStore.getState().generation + 1 });
  expect(useConsoleConnectionAuthorization.getState().flow).toBeNull();
  dispatch({ t: "USER_CONNECTIONS_LINK_CALLBACK", s: 4, d: { provider: "xbox", callback_code: attempt?.callbackCode, callback_state: attempt?.state } });
  expect(native.request.mock.calls.some(([method, path]) => method === "GET" && path === "/oauth2/authorize")).toBe(false);
  await open();
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "different-authentication" });
  expect(useConsoleConnectionAuthorization.getState().flow).toBeNull();
});

test("renewing the same login while reading a console approval retires its callback", async () => {
  useUserStore.setState({ authSession: { hash: "same" } });
  const id = await start();
  await consent("xbox");
  emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "same" });
  await continueConsoleConnectionAuthorization(id);
  expect(useConsoleConnectionAuthorization.getState().flow).toBeNull();
  expect(native.request.mock.calls.some(([method]) => method === "POST")).toBe(false);
});

test("closing a console review cancels a pending verification before any retry", async () => {
  const id = await start();
  await consent("xbox");
  native.request.mockResolvedValueOnce({ status: 401, body: { code: 60003, mfa: { ticket: "review", methods: [{ type: "totp" }] } } });
  let canceled = false;
  challenge.mockImplementationOnce(async (_: unknown, finish: (proof: unknown) => Promise<unknown>, signal: AbortSignal) => {
    closeConsoleConnectionAuthorization(id);
    canceled = signal.aborted;
    return finish({ ticket: "review", mfa_type: "totp", data: "123456" });
  });
  await continueConsoleConnectionAuthorization(id);
  expect(canceled).toBe(true);
  expect(native.requestWithOptions).not.toHaveBeenCalled();
  expect(native.request.mock.calls.filter(([method]) => method === "POST").map(([, path]) => path)).toEqual(["/oauth2/authorize"]);
});

test("a restricted console consent cannot be shown to an ineligible account", async () => {
  const id = await start();
  native.request.mockImplementation((method, path, query, body) => method === "GET" && path === "/oauth2/authorize"
    ? { status: 200, body: { application: { id: "622174530214821906", name: "Xbox", content_classification: { developer_age_restricted: true } }, user: ME } }
    : request(method, path, query, body));
  callback("xbox");
  await vi.waitFor(() => expect(flow().step).toBe("error"));
  await continueConsoleConnectionAuthorization(id);
  expect(native.request.mock.calls.some(([method]) => method === "POST")).toBe(false);
});

test("closing while Discord consent is submitting prevents disclosure and connection mutations", async () => {
  const id = await start();
  await consent("xbox");
  let answer!: (value: APIResponse) => void;
  const pending = new Promise<APIResponse>((resolve) => { answer = resolve; });
  native.request.mockImplementation((method, path, query, body) => method === "POST" && path === "/oauth2/authorize" ? pending : request(method, path, query, body));
  const submit = continueConsoleConnectionAuthorization(id);
  closeConsoleConnectionAuthorization(id);
  answer({ status: 200, body: { location: "https://discord.com/oauth2/authorized?code=private-code" } });
  await submit;
  expect(useConsoleConnectionAuthorization.getState().flow).toBeNull();
  expect(native.request.mock.calls.some(([method, path]) => method === "POST" && (path.endsWith("/disclosures") || path.endsWith("/callback")))).toBe(false);
});

test.each([true, undefined])("a completion response cannot turn revoked=%s into a linked console", async (revoked) => {
  const id = await start();
  await consent("xbox");
  const account: ConnectionData = { type: "xbox", id: "external-account", name: "Wren", revoked: true, verified: true, visibility: 1, metadata_visibility: 0, show_activity: false, friend_sync: false };
  Object.assign(account, { revoked });
  mockConnections(mock.mockState()).accounts.push(account);
  native.request.mockImplementation((method, path, query, body) => method === "POST" && path === "/connections/xbox/callback" ? { status: 204, body: null } : request(method, path, query, body));
  await continueConsoleConnectionAuthorization(id);
  expect(flow().step).toBe("error");
});

test("the PlayStation minimum-age error preserves its native reason and can restart from preconnect", async () => {
  const id = await start("playstation");
  await consent("playstation");
  mockConsoleConnections(mock.mockState()).outcome = "underage";
  await continueConsoleConnectionAuthorization(id);
  expect(flow()).toMatchObject({ step: "error", errorCode: 20024 });
  expect((await fetchConnections()).some((account) => account.type === "playstation")).toBe(false);
  await continueConsoleConnectionAuthorization(id);
  expect(flow()).toMatchObject({ step: "pre-connect", errorCode: undefined });
});

test("the offline consent callback links its console without fabricating a game launch", async () => {
  native.offline = true;
  const state = mock.mockState();
  const quest = [...state.quests.quests.values()].find((entry) => entry.config.task_config_v2?.tasks.PLAY_ON_XBOX);
  assert.isDefined(quest);
  await api("POST", `/quests/${quest.id}/enroll`);
  const status = structuredClone(quest.user_status);
  mockConsoleConnections(state).outcome = "success";
  const unsubscribe = onMockEvent("discord:dispatch", (event) => dispatch(event as GatewayDispatch));
  try {
    const id = await start();
    expect(native.openURL).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(flow()).toMatchObject({ step: "discord-consent", busy: false }));
    await continueConsoleConnectionAuthorization(id);
    expect(flow().step).toBe("success");
    const launch = await api<{ error_hints_v2: { message: string }[] }>("POST", `/quests/${quest.id}/console/start`);
    expect(launch.error_hints_v2[0]?.message).toContain("No console launch");
    expect(quest.user_status).toEqual(status);
  } finally { unsubscribe(); }
});

test("declined Discord consent does not complete the provider callback", async () => {
  const id = await start();
  await consent("xbox");
  mockConsoleConnections(mock.mockState()).outcome = "denied";
  await continueConsoleConnectionAuthorization(id);
  expect(flow().step).toBe("error");
  expect(native.request.mock.calls.some(([method, path]) => method === "POST" && path === "/connections/xbox/callback")).toBe(false);
  expect((await fetchConnections()).some((account) => account.type === "xbox")).toBe(false);
});

test.each([
  "https://another-site.invalid/connections/playstation/link?code=private-code",
  "https://discord.com/connections/playstation/link?code=one&code=two",
  "https://discord.com/connections/playstation/link?error=access_denied",
])("PlayStation rejects a mismatched or incomplete consent redirect: %s", async (location) => {
  const id = await start("playstation");
  await consent("playstation");
  native.request.mockImplementation((method, path, query, body) => method === "POST" && path === "/oauth2/authorize"
    ? { status: 200, body: { location } }
    : request(method, path, query, body));
  await continueConsoleConnectionAuthorization(id);
  expect(flow().step).toBe("error");
  expect(native.request.mock.calls.some(([method, path]) => method === "POST" && path.endsWith("/callback"))).toBe(false);
});

test("a failed disclosure acknowledgment does not consume the provider callback", async () => {
  const id = await start();
  await consent("xbox");
  native.request.mockImplementation((method, path, query, body) => method === "POST" && path.endsWith("/disclosures")
    ? { status: 503, body: { message: "Offline disclosure service unavailable" } }
    : request(method, path, query, body));
  await continueConsoleConnectionAuthorization(id);
  expect(flow().step).toBe("error");
  expect(native.request.mock.calls.some(([method, path]) => method === "POST" && path === "/connections/xbox/callback")).toBe(false);
  expect((await fetchConnections()).some((account) => account.type === "xbox")).toBe(false);
});

test("a provider launch canceled in flight cannot overwrite the next wizard", async () => {
  const id = await open();
  await continueConsoleConnectionAuthorization(id);
  let answer!: (value: APIResponse) => void;
  const pending = new Promise<APIResponse>((resolve) => { answer = resolve; });
  native.request.mockImplementation((method, path, query, body) => method === "GET" && path === "/connections/xbox/authorize" ? pending : request(method, path, query, body));
  const launching = continueConsoleConnectionAuthorization(id);
  closeConsoleConnectionAuthorization(id);
  const next = await open("playstation");
  answer({ status: 200, body: { url: "https://console-authorization.invalid/xbox?state=old-secret-state" } });
  await launching;
  expect(flow()).toMatchObject({ id: next, provider: "playstation", step: "landing" });
  expect(native.openURL).not.toHaveBeenCalled();
});
