import {
  applyBlockedDomainDelta, decodeBlockedDomainCache, encodeBlockedDomainCache,
  InconsistentBlockedDomainDelta, matchBlockedDomain, parseBlockedDomainRevision, parseBlockedDomains,
  type BlockedDomainState,
} from "./blockedDomainsProtocol";

const revisionURL = "https://cdn.discordapp.com/bad-domains/current_revision.txt";
const fullSyncURL = "https://cdn.discordapp.com/bad-domains/updated_hashes.json";
const deltaURL = "https://discord.com/bad-hash-delta";
const cacheName = "blocked_domains";
const cacheKey = "https://libdiscore.discordapp.com/blocked_domains_state";
const refreshDelay = 14_400_000;

interface Lifecycle {
  controller: AbortController;
  timer: ReturnType<typeof setTimeout> | undefined;
  users: number;
}

let state: BlockedDomainState | null = null;
let initialized = false;
let lifecycle: Lifecycle | null = null;
let pending: Promise<void> = Promise.resolve();

export function isBlockedDomain(url: URL): string | null {
  return matchBlockedDomain(state, url);
}

async function initialize(signal: AbortSignal): Promise<void> {
  if (initialized) return;
  if (!globalThis.caches) throw new Error("Caches not available in this browser");
  try {
    const cache = await caches.open(cacheName);
    signal.throwIfAborted();
    const response = await cache.match(cacheKey);
    signal.throwIfAborted();
    if (response) {
      const buffer = await response.arrayBuffer();
      signal.throwIfAborted();
      state = decodeBlockedDomainCache(buffer);
    }
  } catch (error) {
    signal.throwIfAborted();
    console.warn("Failed to load blocked domains from cache", error);
  }
  initialized = true;
}

async function fullSync(revision: number, signal: AbortSignal): Promise<BlockedDomainState> {
  const response = await fetch(fullSyncURL, { signal, credentials: "omit" });
  const hashes: unknown = await response.json();
  signal.throwIfAborted();
  return parseBlockedDomains(hashes, revision);
}

async function refresh(signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  const response = await fetch(revisionURL, { signal, credentials: "omit" });
  const text = await response.text();
  signal.throwIfAborted();
  const revision = parseBlockedDomainRevision(text);
  if (state?.revision === revision) return;
  let next: BlockedDomainState;
  if (state === null) next = await fullSync(revision, signal);
  else {
    const url = new URL(deltaURL);
    url.searchParams.set("revision", String(state.revision));
    url.searchParams.set("targetRevision", String(revision));
    const response = await fetch(url, { signal, credentials: "omit" });
    const text = await response.text();
    signal.throwIfAborted();
    try { next = applyBlockedDomainDelta(state, text, revision); }
    catch (error) {
      if (!(error instanceof InconsistentBlockedDomainDelta)) throw error;
      next = await fullSync(revision, signal);
    }
  }
  signal.throwIfAborted();
  try {
    const buffer = encodeBlockedDomainCache(next);
    const cache = await caches.open(cacheName);
    signal.throwIfAborted();
    await cache.put(cacheKey, new Response(buffer, {
      headers: { "Content-Length": String(buffer.byteLength), "Content-Type": "application/octet-stream" },
    }));
  } catch (error) {
    signal.throwIfAborted();
    console.warn("Failed to save blocked domains to cache", error);
  }
  signal.throwIfAborted();
  state = next;
}

export function startBlockedDomains(): () => void {
  if (lifecycle === null) {
    const current: Lifecycle = { controller: new AbortController(), timer: undefined, users: 0 };
    lifecycle = current;
    const signal = current.controller.signal;
    const schedule = (delay: number) => {
      if (signal.aborted) return;
      current.timer = setTimeout(() => {
        current.timer = undefined;
        pending = pending.then(() => refresh(signal)).catch((error: unknown) => {
          if (!signal.aborted) console.warn("Failed to fetch blocked domains", error);
        }).then(() => schedule(refreshDelay));
      }, delay);
    };
    pending = pending.then(async () => {
      signal.throwIfAborted();
      await initialize(signal);
      schedule(10_000);
    }).catch((error: unknown) => {
      if (!signal.aborted) console.warn("Failed to initialize blocked domains", error);
    });
  }
  const current = lifecycle;
  current.users++;
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    if (--current.users !== 0) return;
    current.controller.abort();
    clearTimeout(current.timer);
    lifecycle = null;
  };
}
