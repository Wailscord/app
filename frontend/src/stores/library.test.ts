import { scheduler } from "node:timers/promises";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { entitled, LibraryFlag, type LibraryEntry } from "@/discord/library";
import { ME } from "@/platform/mock/fixtures/users";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { emit } from "./dispatcher";
import { loadGameStatistics } from "./gameStatistics";
import { libraryLauncher, loadLibrary, playLibraryGame, toggleLibraryFlag, useLibraryStore } from "./library";
import { authorizeApplicationTestMode, resetApplicationTestMode, useApplicationTestMode } from "./testMode";

const service = vi.hoisted(() => ({ request: vi.fn(), launchGame: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, AppService: service, proxied: (url: string) => url }));
const entry: LibraryEntry = {
  application: { id: "10", name: "Pixel Foundry" }, branch_id: "11", created_at: "2026-01-01T00:00:00Z", flags: 0x80000008,
  entitlements: [{ application_id: "10", branches: ["11"], type: 1, sku_id: "20" }], sku: { id: "20" },
};
const state = useLibraryStore.getState;
const ready = () => emit("READY", { user: ME, guilds: [], session_id: "library", country_code: "NL" });
function delayRequest() {
  let resolve!: (value: unknown) => void;
  service.request.mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  return (body: unknown) => resolve({ status: 200, body });
}

beforeEach(() => {
  service.request.mockReset();
  service.launchGame.mockReset();
  ready();
});
afterEach(() => { emit("LOGOUT", {}); });

test("the initial list includes hidden and lapsed records without rolling back gateway changes", async () => {
  const finish = delayRequest();
  const first = loadLibrary(), second = loadLibrary();
  expect(service.request).toHaveBeenCalledWith("GET", "/users/@me/library", { country_code: ["NL"] }, undefined);
  const hidden = { ...entry, flags: 9 };
  emit("LIBRARY_APPLICATION_UPDATE", hidden);
  finish([entry, { ...entry, branch_id: "10", entitlements: [] }]);
  await Promise.all([first, second]);
  expect(service.request).toHaveBeenCalledTimes(1);
  expect([...state().entries.keys()]).toEqual(["10:11", "10:10"]);
  expect(state().entries.get("10:11")).toEqual(hidden);
  expect(state().loaded).toBe(true);
});

test("a failed or malformed list can be retried without showing a false empty state", async () => {
  service.request.mockResolvedValueOnce({ status: 503 }).mockResolvedValueOnce({ status: 200, body: [{ ...entry, branch_id: "0/flags" }] })
    .mockResolvedValueOnce({ status: 200, body: [] });
  await loadLibrary();
  expect(state()).toMatchObject({ failed: true, loaded: false });
  await loadLibrary();
  expect(state().failed).toBe(true);
  expect(state().entries.size).toBe(0);
  await loadLibrary();
  expect(state()).toMatchObject({ failed: false, loaded: true });
});

test("purchases during startup share one later regional refresh, preserving newer gateway and PATCH writes", async () => {
  const first = delayRequest(), second = delayRequest();
  const startup = loadLibrary(), purchase = loadLibrary(true);
  expect(loadLibrary(true)).toBe(purchase);
  expect(service.request).toHaveBeenCalledTimes(1);
  first([entry]);
  await startup;
  expect(service.request).toHaveBeenNthCalledWith(2, "GET", "/users/@me/library", { country_code: ["NL"] }, undefined);
  const privateEntry = { ...entry, flags: 0x8000000a };
  service.request.mockResolvedValueOnce({ status: 200, body: privateEntry });
  await toggleLibraryFlag(entry, LibraryFlag.Private);
  const newer = { ...master, flags: 9 };
  emit("LIBRARY_APPLICATION_UPDATE", newer);
  second([entry, master]);
  await purchase;
  expect(state().entries.get("10:11")).toEqual(privateEntry);
  expect(state().entries.get("10:10")).toEqual(newer);
});

test("a refresh overlapping an unfinished preference write keeps the pending row current", async () => {
  service.request.mockResolvedValueOnce({ status: 200, body: [entry] });
  await loadLibrary();
  const finish = delayRequest(), patch = toggleLibraryFlag(entry, LibraryFlag.Private);
  service.request.mockResolvedValueOnce({ status: 200, body: [{ ...entry }, master] });
  await loadLibrary(true);
  finish({ ...entry, flags: 0x8000000a });
  await patch;
  expect(state().entries.get("10:11")?.flags).toBe(0x8000000a);
  expect(state().entries.get("10:10")).toEqual(master);
});

test.each(["save", "catalog"])("a concurrent catalog owns grants and unrelated flags when %s finishes first", async first => {
  emit("LIBRARY_APPLICATION_UPDATE", master);
  const finishSave = delayRequest(), finishList = delayRequest();
  const save = toggleLibraryFlag(master, LibraryFlag.Private);
  const list = loadLibrary(true);
  const saved = { ...master, flags: 0x8000000a };
  const revoked = { ...master, flags: 0x80000014, entitlements: [] };
  if (first === "save") { finishSave(saved); await save; }
  finishList([revoked]);
  await list;
  if (first === "catalog") {
    expect(state().entries.get("10:10")).toBe(revoked);
    finishSave(saved);
    await save;
  }
  const current = state().entries.get("10:10");
  if (!current) throw new Error("Missing refreshed product");
  expect(current).toEqual({ ...revoked, flags: 0x80000016 });
  expect(libraryLauncher(current, { "10": "registered" })).toBeUndefined();
});

test.each(["removed", "replaced", "failed"])("a %s branch edit cannot override a newer catalog", async outcome => {
  emit("LIBRARY_APPLICATION_UPDATE", master);
  const finish = delayRequest();
  const save = toggleLibraryFlag(master, LibraryFlag.Hidden);
  const replacement = { ...master, flags: 18, sku: { id: outcome === "replaced" ? "21" : "20" } };
  service.request.mockResolvedValueOnce({ status: 200, body: outcome === "removed" ? [] : [replacement] });
  await loadLibrary(true);
  finish(outcome === "failed" ? null : { ...master, flags: 9 });
  if (outcome === "failed") await expect(save).rejects.toThrow();
  else await save;
  expect(state().confirmedHide).toBe(false);
  expect(state().entries.get("10:10")).toBe(outcome === "removed" ? undefined : replacement);
  expect(state().pending.size).toBe(0);
});

test("a launch in progress cannot keep a revoked game on the shelf", async () => {
  emit("LIBRARY_APPLICATION_UPDATE", master);
  useLibraryStore.setState({ launchers: { "10": "registered" } });
  let finish!: () => void;
  service.launchGame.mockReturnValueOnce(new Promise<void>(done => { finish = done; }));
  const launch = playLibraryGame(master);
  service.request.mockResolvedValueOnce({ status: 200, body: [] });
  await loadLibrary(true);
  expect(state().canonicalEntries.has("10:10")).toBe(false);
  expect(state().entries.has("10:10")).toBe(false);
  finish();
  await launch;
  expect(state().pending.size).toBe(0);
  await expect(playLibraryGame(master)).rejects.toThrow();
});

test("Streamer Mode retires the filter and prevents actions from a private game's open menu", async () => {
  const privateGame = { ...master, flags: LibraryFlag.Private };
  emit("LIBRARY_APPLICATION_UPDATE", privateGame);
  useLibraryStore.setState({ launchers: { "10": "registered" }, filter: "Pixel" });
  useStreamerMode.setState({ enabled: true });
  try {
    expect(state().filter).toBe("");
    await expect(playLibraryGame(privateGame)).rejects.toThrow();
    await expect(toggleLibraryFlag(privateGame, LibraryFlag.Hidden)).rejects.toThrow();
    expect(service.launchGame).not.toHaveBeenCalled();
    expect(service.request).not.toHaveBeenCalled();
  } finally { useStreamerMode.setState({ enabled: false }); }
});

test("a failed or duplicate refresh leaves ownership intact, then a revocation restores only the authorized sandbox branch", async () => {
  await enableTestLibrary();
  service.request.mockResolvedValueOnce({ status: 200, body: [master] })
    .mockResolvedValueOnce({ status: 503 }).mockResolvedValueOnce({ status: 200, body: [entry, entry] })
    .mockResolvedValueOnce({ status: 200, body: [] });
  await loadLibrary();
  useLibraryStore.setState({ launchers: { "10": "registered" } });
  for (let i = 0; i < 2; i++) {
    await loadLibrary(true);
    expect(state().entries.get("10:10")).toBe(master);
    expect(state().failed).toBe(false);
  }
  await loadLibrary(true);
  expect(state().canonicalEntries.size).toBe(0);
  expect(state().entries.get("10:10")?.isTestMode).toBe(true);
  expect(state().launchers).toEqual({});
  resetApplicationTestMode();
  expect(state().entries.size).toBe(0);
});

test("a queued purchase refresh cannot run under the next READY", async () => {
  const finish = delayRequest(), startup = loadLibrary(), queued = loadLibrary(true);
  ready();
  finish([master]);
  await Promise.all([startup, queued]);
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(state().entries.size).toBe(0);
});

test("a flag patch addresses one branch and preserves unrelated bits through hide and restore", async () => {
  emit("LIBRARY_APPLICATION_UPDATE", entry);
  const hidden = { ...entry, flags: 0x80000009 };
  service.request.mockResolvedValueOnce({ status: 200, body: hidden }).mockResolvedValueOnce({ status: 200, body: entry });
  await toggleLibraryFlag(entry, LibraryFlag.Hidden);
  expect(service.request).toHaveBeenCalledWith("PATCH", "/users/@me/library/10/11", null, { flags: 0x80000009 });
  expect(state().confirmedHide).toBe(true);
  await toggleLibraryFlag(hidden, LibraryFlag.Hidden);
  expect(service.request).toHaveBeenLastCalledWith("PATCH", "/users/@me/library/10/11", null, { flags: 0x80000008 });
  expect(state().entries.get("10:11")).toEqual(entry);
});

test("duplicate, stale and competing changes cannot overwrite the latest gateway flags", async () => {
  emit("LIBRARY_APPLICATION_UPDATE", entry);
  const finish = delayRequest();
  const first = toggleLibraryFlag(entry, LibraryFlag.Private);
  await expect(toggleLibraryFlag(entry, LibraryFlag.OverlayDisabled)).rejects.toThrow();
  const latest = { ...entry, flags: 14 };
  emit("LIBRARY_APPLICATION_UPDATE", latest);
  finish({ ...entry, flags: 10 });
  await first;
  expect(state().entries.get("10:11")).toEqual(latest);
  expect(state().pending.size).toBe(0);
  await expect(toggleLibraryFlag(entry, LibraryFlag.Private)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(1);
});

test.each([{ status: 403, body: { message: "Denied" } }, { status: 200, body: { ...entry, branch_id: "12" } }])(
  "a rejected or mismatched patch cannot hide a game or suppress the next confirmation ($status)", async (response) => {
    emit("LIBRARY_APPLICATION_UPDATE", entry);
    service.request.mockResolvedValueOnce(response);
    await expect(toggleLibraryFlag(entry, LibraryFlag.Hidden)).rejects.toThrow();
    expect(state().entries.get("10:11")).toEqual(entry);
    expect(state().confirmedHide).toBe(false);
    expect(state().pending.size).toBe(0);
  });

test.each(["READY", "AUTH_SESSION_CHANGE"])("%s discards pending loads, statistics, edits and prior dialogs even with the same account", async (event) => {
  const finishList = delayRequest(), finishStats = delayRequest(), finishEdit = delayRequest();
  const list = loadLibrary(), history = loadGameStatistics();
  emit("LIBRARY_APPLICATION_UPDATE", entry);
  const edit = toggleLibraryFlag(entry, LibraryFlag.Hidden);
  useLibraryStore.setState({ filter: "old account" });
  if (event === "READY") ready();
  else emit("AUTH_SESSION_CHANGE", {});
  finishEdit({ ...entry, flags: 9 });
  finishList([entry]);
  finishStats([{ application_id: "10", last_played_at: "2026-01-01" }]);
  await Promise.all([list, expect(history).resolves.toBeUndefined(), expect(edit).rejects.toMatchObject({ name: "AbortError" })]);
  expect(state().filter).toBe("");
  expect(state().entries.size).toBe(0);
  expect(state().confirmedHide).toBe(false);
  await expect(toggleLibraryFlag(entry, LibraryFlag.Private)).rejects.toThrow();
  expect(service.request).toHaveBeenCalledTimes(3);
});

const testApplication = { id: "10", name: "Pixel Foundry", primary_sku_id: "20", embedded_surfaces: [] };
const testBranches = [
  { id: "10", name: "master", created_at: "2026-01-01T00:00:00Z" },
  { id: "11", name: "Beta", created_at: "2026-02-01T00:00:00Z" },
];
async function enableTestLibrary(application = testApplication, branches = testBranches) {
  service.request.mockResolvedValueOnce({ status: 204 }).mockResolvedValueOnce({ status: 200, body: application })
    .mockResolvedValueOnce({ status: 200, body: branches });
  await authorizeApplicationTestMode(application.id);
  await vi.waitFor(() => { expect(useApplicationTestMode.getState().branchesLoading).toBe(false); });
}

test("authorized genuine test branches merge with a late paid catalog and reset preserves canonical data", async () => {
  const finish = delayRequest(), catalog = loadLibrary();
  await enableTestLibrary();
  expect([...state().entries.values()].map((row) => ({
    application: row.application, branch: row.branch, sku: row.sku.id, created_at: row.created_at, test: row.isTestMode, entitlements: row.entitlements,
  }))).toEqual(testBranches.map((branch) => ({
    application: testApplication, branch, sku: "20", created_at: branch.created_at, test: true, entitlements: [],
  })));
  const paid: LibraryEntry = { ...entry, branch_id: "10", flags: LibraryFlag.Private,
    entitlements: [{ type: 1, application_id: "10", sku_id: "20" }] };
  finish([paid]);
  await catalog;
  expect(state().entries.get("10:10")).toEqual(paid);
  expect(state().entries.get("10:11")?.isTestMode).toBe(true);
  service.request.mockResolvedValueOnce({ status: 200, body: [{ application_id: "10", last_played_at: "2026-02-01T00:00:00Z" }] });
  const history = await loadGameStatistics();
  resetApplicationTestMode();
  expect([...state().entries.values()]).toEqual([paid]);
  expect(state().entries.get("10:10")?.flags).toBe(LibraryFlag.Private);
  expect((await loadGameStatistics())?.get("10")?.playedAt).toBe(Date.parse("2026-02-01T00:00:00Z"));
  expect(history?.has("10")).toBe(true);
});

test("test preferences never patch paid ownership and stale test menus cannot update a retired branch", async () => {
  await enableTestLibrary();
  const first = state().entries.get("10:11");
  if (!first) throw new Error("Missing authorized test branch");
  const calls = service.request.mock.calls.length;
  await toggleLibraryFlag(first, LibraryFlag.Private);
  const privateRow = state().entries.get("10:11");
  if (!privateRow) throw new Error("Missing private test branch");
  expect(privateRow.flags).toBe(LibraryFlag.Private);
  expect(privateRow.isTestMode).toBe(true);
  expect(privateRow.entitlements).toEqual([]);
  await expect(toggleLibraryFlag(first, LibraryFlag.Hidden)).rejects.toThrow();
  await toggleLibraryFlag(privateRow, LibraryFlag.Hidden);
  const hiddenRow = state().entries.get("10:11");
  if (!hiddenRow) throw new Error("Missing hidden test branch");
  expect(hiddenRow.flags).toBe(LibraryFlag.Private | LibraryFlag.Hidden);
  expect(state().confirmedHide).toBe(true);
  await toggleLibraryFlag(hiddenRow, LibraryFlag.Hidden);
  expect(state().entries.get("10:11")?.flags).toBe(LibraryFlag.Private);
  resetApplicationTestMode();
  await expect(toggleLibraryFlag(hiddenRow, LibraryFlag.Private)).rejects.toThrow();
  expect(state().entries.size).toBe(0);
  expect(service.request).toHaveBeenCalledTimes(calls);
});

test("denied authorization and failed branch requests cannot add test entries", async () => {
  service.request.mockResolvedValueOnce({ status: 403, body: { message: "Denied" } });
  await authorizeApplicationTestMode("10");
  expect(state().entries.size).toBe(0);
  service.request.mockResolvedValueOnce({ status: 204 }).mockResolvedValueOnce({ status: 200, body: testApplication })
    .mockResolvedValueOnce({ status: 503 });
  await authorizeApplicationTestMode("10");
  await vi.waitFor(() => { expect(useApplicationTestMode.getState().branchesLoading).toBe(false); });
  expect(useApplicationTestMode.getState().branchesError).not.toBeNull();
  expect(state().entries.size).toBe(0);
});

test("a replacement app's branch list excludes late branches from the previous authorized app", async () => {
  service.request.mockResolvedValueOnce({ status: 204 }).mockResolvedValueOnce({ status: 200, body: testApplication });
  const finishOld = delayRequest();
  await authorizeApplicationTestMode("10");
  expect(state().entries.size).toBe(0);
  const application = { ...testApplication, id: "30", name: "Beacon", primary_sku_id: "40" };
  const branches = [{ id: "31", name: "Staging", created_at: "2026-03-01T00:00:00Z" }];
  await enableTestLibrary(application, branches);
  finishOld(testBranches);
  await scheduler.yield();
  expect([...state().entries.keys()]).toEqual(["30:31"]);
  expect(state().entries.get("30:31")).toMatchObject({ application, branch: branches[0], sku: { id: "40" }, isTestMode: true });
});

test.each(["reset", "READY", "AUTH_SESSION_CHANGE", "LOGOUT", "CONNECTION_CLOSED", "denied"] as const)(
  "%s retires pending test branches even when their server load completes later", async (event) => {
    service.request.mockResolvedValueOnce({ status: 204 }).mockResolvedValueOnce({ status: 200, body: testApplication });
    const finish = delayRequest();
    await authorizeApplicationTestMode("10");
    if (event === "denied") {
      service.request.mockResolvedValueOnce({ status: 403 });
      await authorizeApplicationTestMode("10");
    } else if (event === "reset") resetApplicationTestMode();
    else if (event === "READY") ready();
    else emit(event, {});
    finish(testBranches);
    await scheduler.yield();
    expect(state().entries.size).toBe(0);
    expect(state().testEntries.size).toBe(0);
  });

test("same-app reauthorization retires previous test preferences before publishing its new branch list", async () => {
  await enableTestLibrary();
  const old = state().entries.get("10:11");
  if (!old) throw new Error("Missing first authorization");
  await toggleLibraryFlag(old, LibraryFlag.Hidden);
  const hidden = state().entries.get("10:11");
  if (!hidden) throw new Error("Missing hidden branch");
  service.request.mockResolvedValueOnce({ status: 204 }).mockResolvedValueOnce({ status: 200, body: testApplication });
  const finish = delayRequest();
  await authorizeApplicationTestMode("10");
  expect(state().entries.size).toBe(0);
  await expect(toggleLibraryFlag(hidden, LibraryFlag.Private)).rejects.toThrow();
  finish(testBranches);
  await vi.waitFor(() => { expect(useApplicationTestMode.getState().branchesLoading).toBe(false); });
  expect([...state().entries.keys()]).toEqual(["10:10", "10:11"]);
  expect(state().entries.get("10:11")?.flags).toBe(0);
});

test.each([
  { application: { id: "10", name: "No primary SKU" }, origin: undefined },
  { application: { ...testApplication, embedded_surfaces: ["GUILD_CHANNEL"] }, origin: "https://localhost:3000" },
])("an authorized embedded application or application without a primary SKU never fabricates library rows", async ({ application, origin }) => {
  service.request.mockResolvedValueOnce({ status: 204 }).mockResolvedValueOnce({ status: 200, body: application });
  await authorizeApplicationTestMode("10", origin);
  expect(useApplicationTestMode.getState().applicationId).toBe("10");
  expect(state().entries.size).toBe(0);
  expect(service.request).toHaveBeenCalledTimes(2);
});

test("malformed server branches cannot become test entries", async () => {
  service.request.mockResolvedValueOnce({ status: 204 }).mockResolvedValueOnce({ status: 200, body: testApplication })
    .mockResolvedValueOnce({ status: 200, body: [{ id: "11", name: "Beta" }] });
  await authorizeApplicationTestMode("10");
  await vi.waitFor(() => { expect(useApplicationTestMode.getState().branchesLoading).toBe(false); });
  expect(useApplicationTestMode.getState().branchesError).not.toBeNull();
  expect(state().entries.size).toBe(0);
});

test("even a registered master executable cannot launch through a test-only grant", async () => {
  await enableTestLibrary();
  useLibraryStore.setState({ launchers: { "10": "registered" } });
  for (const row of state().entries.values()) {
    expect(entitled(row, ME, Date.now())).toBe(false);
    expect(libraryLauncher(row, state().launchers)).toBeUndefined();
    await expect(playLibraryGame(row)).rejects.toThrow();
  }
  expect(service.launchGame).not.toHaveBeenCalled();
});

const master = { ...entry, branch_id: "10", entitlements: [{ type: 1, application_id: "10", sku_id: "20" }] };
test.each([entry, { ...master, sku: { id: "20", preorder_release_at: "2030-01-01" } },
  { ...master, sku: { id: "20", preorder_approximate_release_date: "Spring" } }])(
  "a running game is visible on the owned branch without granting Play %#", async (row) => {
    emit("LIBRARY_APPLICATION_UPDATE", row);
    useLibraryStore.setState({ launchers: { "10": "running" } });
    expect(libraryLauncher(row, state().launchers)).toBe("running");
    await expect(playLibraryGame(row)).rejects.toThrow();
    emit("LIBRARY_APPLICATION_UPDATE", { ...row, flags: LibraryFlag.Hidden });
    expect(libraryLauncher(row, state().launchers)).toBeUndefined();
    expect(service.launchGame).not.toHaveBeenCalled();
  });

test("a running sibling cannot reveal hidden, sandbox, consumed, future or revoked game state", () => {
  const running = { "10": "running" } as const, grant = master.entitlements[0];
  for (const row of [{ ...master, flags: LibraryFlag.Hidden }, { ...master, entitlements: [] },
    ...[{ type: 4 }, { consumed: true }, { ends_at: new Date(0).toISOString() },
      { starts_at: new Date(Date.now() + 60_000).toISOString() }, { user_id: "2" }]
      .map((fields) => ({ ...master, entitlements: [{ ...grant, ...fields }] }))]) {
    emit("LIBRARY_APPLICATION_UPDATE", row);
    expect(libraryLauncher(row, running)).toBeUndefined();
  }
});

test("only a currently registered master game may dispatch, once per explicit launch", async () => {
  emit("LIBRARY_APPLICATION_UPDATE", master);
  await expect(playLibraryGame(master)).rejects.toThrow();
  useLibraryStore.setState({ launchers: { "10": "running" } });
  await expect(playLibraryGame(master)).rejects.toThrow();
  useLibraryStore.setState({ launchers: { "10": "registered" } });
  let finish!: () => void;
  service.launchGame.mockReturnValueOnce(new Promise<void>((done) => { finish = done; }));
  const first = playLibraryGame(master);
  await expect(playLibraryGame(master)).rejects.toThrow();
  expect(service.launchGame).toHaveBeenCalledTimes(1);
  expect(service.launchGame).toHaveBeenCalledWith(ME.id, "library", "10", "20");
  finish();
  await first;
  expect(state().pending.size).toBe(0);
  emit("LOGOUT", {});
  await expect(playLibraryGame(master)).rejects.toThrow();
  expect(service.launchGame).toHaveBeenCalledTimes(1);
});

test.each([entry, { ...master, flags: 1 }, { ...master, sku: { id: "20", preorder_release_at: "2030-01-01" } },
  { ...master, sku: { id: "20", preorder_approximate_release_date: "Spring" } },
  { ...master, entitlements: [{ type: 1, application_id: "12", sku_id: "20", branches: ["10"] }] },
  { ...master, entitlements: [{ ...master.entitlements[0], type: 4 }] },
  { ...master, entitlements: [{ ...master.entitlements[0], consumed: true }] },
  { ...master, entitlements: [] }])("an ineligible row cannot reuse a stale app registration %#", async (row) => {
  emit("LIBRARY_APPLICATION_UPDATE", row);
  useLibraryStore.setState({ launchers: { "10": "registered" } });
  expect(libraryLauncher(row, state().launchers)).toBeUndefined();
  await expect(playLibraryGame(row)).rejects.toThrow();
  expect(service.launchGame).not.toHaveBeenCalled();
});

test("rejection by the OS releases the pending game without reporting it as running", async () => {
  emit("LIBRARY_APPLICATION_UPDATE", master);
  useLibraryStore.setState({ launchers: { "10": "registered" } });
  service.launchGame.mockRejectedValueOnce(new Error("rejected"));
  await expect(playLibraryGame(master)).rejects.toThrow("rejected");
  expect(state().pending.size).toBe(0);
  expect(state().launchers["10"]).toBe("registered");
});

test("statistics are reused for six hours and cleared on disconnect", async () => {
  vi.useFakeTimers();
  try {
    const played = "2026-10-12T10:00:00Z";
    service.request.mockResolvedValue({ status: 200, body: [{ application_id: "10", last_played_at: played }] });
    expect((await loadGameStatistics())?.get("10")?.playedAt).toBe(Date.parse(played));
    vi.advanceTimersByTime(6 * 3600_000 - 1);
    await loadGameStatistics();
    expect(service.request).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    await loadGameStatistics();
    expect(service.request).toHaveBeenCalledTimes(2);
    emit("CONNECTION_CLOSED", {});
    expect(await loadGameStatistics()).toBeUndefined();
    expect(service.request).toHaveBeenCalledTimes(2);
  } finally { vi.useRealTimers(); }
});
