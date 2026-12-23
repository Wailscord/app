import { sha256 } from "@noble/hashes/sha2.js";

export interface BlockedDomainState {
  revision: number;
  hashes: ReadonlySet<bigint>;
}

export class InconsistentBlockedDomainDelta extends Error {
  constructor() { super("Inconsistent state"); }
}

const encoder = new TextEncoder();
const fullHash = /^[\da-fA-F]{64}$/;

function parseHash(value: unknown): bigint {
  if (typeof value !== "string" || value.length !== 64 || !fullHash.test(value)) throw new Error("Invalid blocked-domain hash");
  return BigInt(`0x${value.slice(0, 16)}`);
}

export function parseBlockedDomainRevision(text: string): number {
  let index = text.charCodeAt(0) === 43 ? 1 : 0;
  if (index === text.length) throw new Error("Failed to parse blocked-domain revision");
  let revision = 0;
  for (; index < text.length; index++) {
    const digit = text.charCodeAt(index) - 48;
    if (digit < 0 || digit > 9) throw new Error("Failed to parse blocked-domain revision");
    revision = revision * 10 + digit;
    if (revision > 0xffffffff) throw new Error("Blocked-domain revision overflow");
  }
  return revision;
}

export function parseBlockedDomains(hashes: unknown, revision: number): BlockedDomainState {
  if (!Array.isArray(hashes)) throw new Error("Invalid blocked-domain full sync");
  const result = new Set<bigint>();
  for (const hash of hashes) result.add(parseHash(hash));
  return { revision, hashes: result };
}

function rejectDuplicateDeltaFields(text: string): void {
  let depth = 0;
  let expectingKey = false;
  let added = false;
  let removed = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '"') {
      const start = index++;
      for (; index < text.length; index++) {
        if (text[index] === "\\") index++;
        else if (text[index] === '"') break;
      }
      if (depth !== 1 || !expectingKey) continue;
      const key: unknown = JSON.parse(text.slice(start, index + 1));
      if (key === "ADDED") {
        if (added) throw new Error("Duplicate ADDED field");
        added = true;
      } else if (key === "REMOVED") {
        if (removed) throw new Error("Duplicate REMOVED field");
        removed = true;
      }
      expectingKey = false;
    } else if (char === "{" || char === "[") {
      depth++;
      if (depth === 1 && char === "{") expectingKey = true;
    } else if (char === "}" || char === "]") depth--;
    else if (char === "," && depth === 1) expectingKey = true;
  }
}

export function applyBlockedDomainDelta(state: BlockedDomainState, text: string, revision: number): BlockedDomainState {
  const delta: unknown = JSON.parse(text);
  let added: unknown;
  let removed: unknown;
  if (Array.isArray(delta)) {
    if (delta.length !== 2) throw new Error("Invalid blocked-domain delta sequence");
    [added, removed] = delta;
  } else if (delta !== null && typeof delta === "object") {
    rejectDuplicateDeltaFields(text);
    added = Object.hasOwn(delta, "ADDED") ? (delta as Record<string, unknown>).ADDED : undefined;
    removed = Object.hasOwn(delta, "REMOVED") ? (delta as Record<string, unknown>).REMOVED : undefined;
  }
  if (!Array.isArray(added) || !Array.isArray(removed)) throw new Error("Invalid blocked-domain delta");
  for (const value of added) if (typeof value !== "string") throw new Error("Invalid ADDED hash type");
  for (const value of removed) if (typeof value !== "string") throw new Error("Invalid REMOVED hash type");
  const hashes = new Set(state.hashes);
  for (const value of added) {
    const hash = parseHash(value);
    if (hashes.has(hash)) throw new InconsistentBlockedDomainDelta();
    hashes.add(hash);
  }
  for (const value of removed) {
    if (!hashes.delete(parseHash(value))) throw new InconsistentBlockedDomainDelta();
  }
  return { revision, hashes };
}

export function decodeBlockedDomainCache(buffer: ArrayBuffer): BlockedDomainState {
  if (buffer.byteLength < 5 || (buffer.byteLength - 5) % 8 !== 0) throw new Error("Invalid blocked-domain cache length");
  const view = new DataView(buffer);
  if (view.getUint8(0) !== 1) throw new Error("Unsupported blocked-domain cache version");
  const hashes = new Set<bigint>();
  for (let offset = 5; offset < buffer.byteLength; offset += 8) hashes.add(view.getBigUint64(offset));
  return { revision: view.getUint32(1, true), hashes };
}

export function encodeBlockedDomainCache(state: BlockedDomainState): ArrayBuffer {
  const buffer = new ArrayBuffer(5 + state.hashes.size * 8);
  const view = new DataView(buffer);
  view.setUint8(0, 1);
  view.setUint32(1, state.revision, true);
  let offset = 5;
  for (const hash of state.hashes) {
    view.setBigUint64(offset, hash);
    offset += 8;
  }
  return buffer;
}

export function matchBlockedDomain(state: BlockedDomainState | null, url: URL): string | null {
  if (state === null || state.hashes.size === 0) return null;
  let domain: string;
  try {
    domain = url.protocol === "http:" || url.protocol === "https:"
      ? url.hostname : new URL(`https://${url.href}`).hostname;
  } catch { return null; }
  const bytes = encoder.encode(domain);
  let offset = 0;
  for (;;) {
    const digest = sha256(offset === 0 ? bytes : bytes.subarray(offset));
    if (state.hashes.has(new DataView(digest.buffer, digest.byteOffset, 8).getBigUint64(0))) return domain.slice(offset);
    const dot = domain.indexOf(".", offset);
    if (dot === -1) return null;
    offset = dot + 1;
  }
}
