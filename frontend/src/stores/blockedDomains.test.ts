import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, test, vi, type Mock } from "vitest";
import { decodeBlockedDomainCache, encodeBlockedDomainCache, parseBlockedDomains } from "./blockedDomainsProtocol";

const hash = (domain: string) => createHash("sha256").update(domain).digest("hex");
const cached = (revision: number, ...domains: string[]) => encodeBlockedDomainCache(parseBlockedDomains(domains.map(hash), revision));
const stops: (() => void)[] = [];
const oldURL = new URL("https://old.example/");
const newURL = new URL("https://new.example/");

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function setup(buffer?: ArrayBuffer) {
  const writes: ArrayBuffer[] = [];
  const cache = {
    match: vi.fn(async () => buffer === undefined ? undefined : new Response(buffer)),
    put: vi.fn(async (_key: string, response: Response) => { writes.push(await response.arrayBuffer()); }),
  };
  const storage = { open: vi.fn(async () => cache) };
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("caches", storage);
  vi.stubGlobal("fetch", fetch);
  const store = await import("./blockedDomains");
  const stop = store.startBlockedDomains();
  stops.push(stop);
  await vi.advanceTimersByTimeAsync(0);
  return { store, cache, storage, fetch, writes, stop };
}

function queueDelta(fetch: Mock<typeof globalThis.fetch>, revision = "2") {
  fetch.mockResolvedValueOnce(new Response(revision));
  fetch.mockResolvedValueOnce(new Response(JSON.stringify({ ADDED: [hash("new.example")], REMOVED: [hash("old.example")] })));
}

test("cold startup stays null until cached initialization and delays network sync ten seconds", async () => {
  let finish!: (cache: { match(): Promise<Response>; put(): Promise<void> }) => void;
  const opened = new Promise<{ match(): Promise<Response>; put(): Promise<void> }>((resolve) => { finish = resolve; });
  vi.stubGlobal("caches", { open: vi.fn(() => opened) });
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  const store = await import("./blockedDomains");
  stops.push(store.startBlockedDomains());
  expect(store.isBlockedDomain(oldURL)).toBeNull();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(fetch).not.toHaveBeenCalled();
  finish({ match: async () => new Response(cached(1, "old.example")), put: async () => {} });
  await vi.advanceTimersByTimeAsync(0);
  expect(store.isBlockedDomain(oldURL)).toBe("old.example");
  fetch.mockResolvedValueOnce(new Response("1"));
  await vi.advanceTimersByTimeAsync(9_999);
  expect(fetch).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(fetch).toHaveBeenCalledExactlyOnceWith("https://cdn.discordapp.com/bad-domains/current_revision.txt", expect.objectContaining({ credentials: "omit" }));
});

test("missing cache fetches revision before full sync and writes the native binary entry", async () => {
  const { store, fetch, cache, storage, writes } = await setup();
  expect(store.isBlockedDomain(newURL)).toBeNull();
  fetch.mockResolvedValueOnce(new Response("+0003367"));
  fetch.mockResolvedValueOnce(new Response(JSON.stringify([hash("new.example")])));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
    "https://cdn.discordapp.com/bad-domains/current_revision.txt",
    "https://cdn.discordapp.com/bad-domains/updated_hashes.json",
  ]);
  expect(store.isBlockedDomain(newURL)).toBe("new.example");
  expect(storage.open).toHaveBeenCalledWith("blocked_domains");
  expect(cache.match).toHaveBeenCalledWith("https://libdiscore.discordapp.com/blocked_domains_state");
  expect(cache.put).toHaveBeenCalledWith("https://libdiscore.discordapp.com/blocked_domains_state", expect.any(Response));
  expect(decodeBlockedDomainCache(writes[0])).toEqual(parseBlockedDomains([hash("new.example")], 3367));
  const response = cache.put.mock.calls[0][1];
  expect(response.headers.get("Content-Type")).toBe("application/octet-stream");
  expect(response.headers.get("Content-Length")).toBe("13");
});

test("unchanged revision skips delta and cache writes, then refreshes four hours after completion", async () => {
  const { store, fetch, writes } = await setup(cached(1, "old.example"));
  fetch.mockResolvedValueOnce(new Response("1"));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(writes).toEqual([]);
  queueDelta(fetch);
  await vi.advanceTimersByTimeAsync(14_399_999);
  expect(fetch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(String(fetch.mock.calls[2][0])).toBe("https://discord.com/bad-hash-delta?revision=1&targetRevision=2");
  expect(store.isBlockedDomain(oldURL)).toBeNull();
  expect(store.isBlockedDomain(newURL)).toBe("new.example");
  expect(decodeBlockedDomainCache(writes[0]).revision).toBe(2);
});

test.each([
  { ADDED: [hash("old.example")], REMOVED: [] },
  { ADDED: [], REMOVED: [hash("missing.example")] },
])("inconsistent delta falls back to full sync without publishing a partial set: %j", async (delta) => {
  const { store, fetch, writes } = await setup(cached(1, "old.example"));
  fetch.mockResolvedValueOnce(new Response("2"));
  fetch.mockResolvedValueOnce(new Response(JSON.stringify(delta)));
  fetch.mockResolvedValueOnce(new Response(JSON.stringify([hash("new.example")])));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch.mock.calls[2][0]).toBe("https://cdn.discordapp.com/bad-domains/updated_hashes.json");
  expect(store.isBlockedDomain(oldURL)).toBeNull();
  expect(store.isBlockedDomain(newURL)).toBe("new.example");
  expect(decodeBlockedDomainCache(writes[0]).revision).toBe(2);
});

test.each([
  '{"ADDED":[],"REMOVED":null}',
  JSON.stringify({ ADDED: [hash("new.example"), "not-a-hash"], REMOVED: [] }),
  JSON.stringify({ ADDED: [hash("old.example"), 7], REMOVED: [] }),
])("malformed delta retains cached data and revision without full-sync fallback: %s", async (text) => {
  const { store, fetch, writes } = await setup(cached(1, "old.example"));
  fetch.mockResolvedValueOnce(new Response("2"));
  fetch.mockResolvedValueOnce(new Response(text));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(writes).toEqual([]);
  expect(store.isBlockedDomain(oldURL)).toBe("old.example");
  expect(store.isBlockedDomain(newURL)).toBeNull();
  queueDelta(fetch);
  await vi.advanceTimersByTimeAsync(14_400_000);
  expect(String(fetch.mock.calls[3][0])).toBe("https://discord.com/bad-hash-delta?revision=1&targetRevision=2");
  expect(store.isBlockedDomain(newURL)).toBe("new.example");
});

test("corrupt cache is ignored and a failed initial full sync does not install an empty list", async () => {
  const { store, fetch, writes } = await setup(new Uint8Array([1, 0, 0, 0, 0, 7]).buffer);
  fetch.mockResolvedValueOnce(new Response("2"));
  fetch.mockResolvedValueOnce(new Response(JSON.stringify([hash("new.example"), "invalid"])));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(store.isBlockedDomain(newURL)).toBeNull();
  expect(writes).toEqual([]);
  fetch.mockResolvedValueOnce(new Response("3"));
  fetch.mockResolvedValueOnce(new Response(JSON.stringify([hash("new.example")])));
  await vi.advanceTimersByTimeAsync(14_400_000);
  expect(fetch.mock.calls[3][0]).toBe("https://cdn.discordapp.com/bad-domains/updated_hashes.json");
  expect(store.isBlockedDomain(newURL)).toBe("new.example");
  expect(decodeBlockedDomainCache(writes[0]).revision).toBe(3);
});

test("failed full-sync fallback preserves the previous cache and live revision", async () => {
  const { store, fetch, writes } = await setup(cached(1, "old.example"));
  fetch.mockResolvedValueOnce(new Response("2"));
  fetch.mockResolvedValueOnce(new Response(JSON.stringify({ ADDED: [hash("old.example")], REMOVED: [] })));
  fetch.mockResolvedValueOnce(new Response(JSON.stringify([hash("new.example"), "invalid"])));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(store.isBlockedDomain(oldURL)).toBe("old.example");
  expect(store.isBlockedDomain(newURL)).toBeNull();
  expect(writes).toEqual([]);
  queueDelta(fetch);
  await vi.advanceTimersByTimeAsync(14_400_000);
  expect(String(fetch.mock.calls[4][0])).toBe("https://discord.com/bad-hash-delta?revision=1&targetRevision=2");
  expect(store.isBlockedDomain(newURL)).toBe("new.example");
});

test("refresh cadence starts after the request finishes rather than when it starts", async () => {
  const { fetch } = await setup(cached(1, "old.example"));
  let finish!: (response: Response) => void;
  fetch.mockReturnValueOnce(new Promise<Response>((resolve) => { finish = resolve; }));
  await vi.advanceTimersByTimeAsync(12_000);
  finish(new Response("1"));
  await vi.advanceTimersByTimeAsync(0);
  fetch.mockResolvedValueOnce(new Response("1"));
  await vi.advanceTimersByTimeAsync(14_399_999);
  expect(fetch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("network and revision errors retain the old set and use the normal refresh interval", async () => {
  const { store, fetch, writes } = await setup(cached(1, "old.example"));
  fetch.mockRejectedValueOnce(new TypeError("Network unavailable"));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(store.isBlockedDomain(oldURL)).toBe("old.example");
  fetch.mockResolvedValueOnce(new Response("2\n"));
  await vi.advanceTimersByTimeAsync(14_400_000);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(writes).toEqual([]);
  expect(store.isBlockedDomain(oldURL)).toBe("old.example");
  queueDelta(fetch);
  await vi.advanceTimersByTimeAsync(14_400_000);
  expect(store.isBlockedDomain(newURL)).toBe("new.example");
});

test("a cache write error does not prevent publishing an otherwise valid sync", async () => {
  const { store, fetch, cache } = await setup(cached(1, "old.example"));
  cache.put.mockRejectedValueOnce(new Error("Disk unavailable"));
  queueDelta(fetch);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(store.isBlockedDomain(oldURL)).toBeNull();
  expect(store.isBlockedDomain(newURL)).toBe("new.example");
  fetch.mockResolvedValueOnce(new Response("2"));
  await vi.advanceTimersByTimeAsync(14_400_000);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(cache.put).toHaveBeenCalledTimes(1);
});

test("a cache open failure leaves state unavailable until a full sync succeeds", async () => {
  const cache = { put: vi.fn(async () => {}) };
  const open = vi.fn().mockRejectedValueOnce(new Error("Cache unavailable")).mockResolvedValue(cache);
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("caches", { open });
  vi.stubGlobal("fetch", fetch);
  const store = await import("./blockedDomains");
  stops.push(store.startBlockedDomains());
  await vi.advanceTimersByTimeAsync(0);
  expect(store.isBlockedDomain(newURL)).toBeNull();
  fetch.mockResolvedValueOnce(new Response("2"));
  fetch.mockResolvedValueOnce(new Response(JSON.stringify([hash("new.example")])));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(fetch.mock.calls[1][0]).toBe("https://cdn.discordapp.com/bad-domains/updated_hashes.json");
  expect(store.isBlockedDomain(newURL)).toBe("new.example");
  expect(cache.put).toHaveBeenCalledTimes(1);
});

test("last consumer cancels a late delta response before it can persist or publish", async () => {
  const { store, fetch, writes, stop } = await setup(cached(1, "old.example"));
  const secondStop = store.startBlockedDomains();
  stops.push(secondStop);
  let finish!: (response: Response) => void;
  fetch.mockResolvedValueOnce(new Response("2"));
  fetch.mockReturnValueOnce(new Promise<Response>((resolve) => { finish = resolve; }));
  await vi.advanceTimersByTimeAsync(10_000);
  const signal = fetch.mock.calls[1][1]?.signal;
  stop();
  expect(signal?.aborted).toBe(false);
  secondStop();
  expect(signal?.aborted).toBe(true);
  finish(new Response(JSON.stringify({ ADDED: [hash("new.example")], REMOVED: [hash("old.example")] })));
  await vi.advanceTimersByTimeAsync(0);
  expect(writes).toEqual([]);
  expect(store.isBlockedDomain(oldURL)).toBe("old.example");
  expect(store.isBlockedDomain(newURL)).toBeNull();
  stops.push(store.startBlockedDomains());
  queueDelta(fetch);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(String(fetch.mock.calls[3][0])).toBe("https://discord.com/bad-hash-delta?revision=1&targetRevision=2");
  expect(store.isBlockedDomain(newURL)).toBe("new.example");
});

test("unavailable CacheStorage does not fabricate initialized state or start fetching", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("caches", undefined);
  vi.stubGlobal("fetch", fetch);
  const store = await import("./blockedDomains");
  stops.push(store.startBlockedDomains());
  await vi.advanceTimersByTimeAsync(14_400_000);
  expect(store.isBlockedDomain(oldURL)).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

test("cancellation while loading cache cannot publish that late cache snapshot", async () => {
  let finish!: (response: Response) => void;
  const response = new Promise<Response>((resolve) => { finish = resolve; });
  vi.stubGlobal("caches", { open: async () => ({ match: () => response }) });
  vi.stubGlobal("fetch", vi.fn());
  const store = await import("./blockedDomains");
  const stop = store.startBlockedDomains();
  stops.push(stop);
  await vi.advanceTimersByTimeAsync(0);
  stop();
  finish(new Response(cached(1, "old.example")));
  await vi.advanceTimersByTimeAsync(0);
  expect(store.isBlockedDomain(oldURL)).toBeNull();
});

test("restart waits for an unabortable cache write and does not publish the canceled update", async () => {
  const { store, fetch, cache, stop } = await setup(cached(1, "old.example"));
  let finish!: () => void;
  cache.put.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  queueDelta(fetch);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(store.isBlockedDomain(oldURL)).toBe("old.example");
  stop();
  stops.push(store.startBlockedDomains());
  await vi.advanceTimersByTimeAsync(20_000);
  expect(fetch).toHaveBeenCalledTimes(2);
  finish();
  await vi.advanceTimersByTimeAsync(0);
  expect(store.isBlockedDomain(newURL)).toBeNull();
  queueDelta(fetch);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(store.isBlockedDomain(newURL)).toBe("new.example");
  expect(cache.put).toHaveBeenCalledTimes(2);
});
