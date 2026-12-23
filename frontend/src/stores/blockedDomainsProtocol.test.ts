import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import {
  applyBlockedDomainDelta, decodeBlockedDomainCache, encodeBlockedDomainCache,
  InconsistentBlockedDomainDelta, matchBlockedDomain, parseBlockedDomainRevision, parseBlockedDomains,
} from "./blockedDomainsProtocol";

const hash = (domain: string) => createHash("sha256").update(domain).digest("hex");
const domains = (...names: string[]) => parseBlockedDomains(names.map(hash), 1);
const delta = (added: string[], removed: string[]) => JSON.stringify({ ADDED: added.map(hash), REMOVED: removed.map(hash) });

test("lookup uses URL host normalization and the first eight SHA-256 bytes", () => {
  const state = parseBlockedDomains(["a379a6f6eeafb9a55e378c118034e2751e682fab9f2d30ab13d2125586ce1947"], 1);
  expect(matchBlockedDomain(state, new URL("https://user:password@EXAMPLE.com:8443/path?other.test#fragment"))).toBe("example.com");
  expect(matchBlockedDomain(state, new URL("http://sub.example.com/"))).toBe("example.com");
  expect(matchBlockedDomain(state, new URL("https://notexample.com/"))).toBeNull();
  expect(matchBlockedDomain(domains("xn--bcher-kva.example"), new URL("https://BÜCHER.example/"))).toBe("xn--bcher-kva.example");
  expect(matchBlockedDomain(domains("127.0.0.1"), new URL("http://127.1/"))).toBe("127.0.0.1");
  expect(matchBlockedDomain(domains("[::1]"), new URL("http://[0:0:0:0:0:0:0:1]/"))).toBe("[::1]");
});

test("suffix matching is longest-first, includes TLDs, and preserves trailing dots", () => {
  expect(matchBlockedDomain(domains("example.com", "sub.example.com", "com"), new URL("https://sub.example.com/"))).toBe("sub.example.com");
  expect(matchBlockedDomain(domains("com"), new URL("https://other.example.com/"))).toBe("com");
  expect(matchBlockedDomain(domains("example.com"), new URL("https://example.com./"))).toBeNull();
  expect(matchBlockedDomain(domains("example.com."), new URL("https://sub.example.com./"))).toBe("example.com.");
  expect(matchBlockedDomain(domains(""), new URL("https://example.com./"))).toBe("");
  expect(matchBlockedDomain(domains(".example"), new URL("https://a..example/"))).toBe(".example");
});

test("non-http schemes follow the native https-prefix branch rather than their own host", () => {
  const url = new URL("ftp://blocked.example/file");
  expect(matchBlockedDomain(domains("blocked.example"), url)).toBeNull();
  expect(matchBlockedDomain(domains("ftp"), url)).toBe("ftp");
  expect(matchBlockedDomain(domains("example.com"), new URL("mailto:example.com"))).toBeNull();
  expect(matchBlockedDomain(null, new URL("https://example.com/"))).toBeNull();
});

test("full sync validates complete hashes and deduplicates truncated prefixes", () => {
  const prefix = "0123456789abcdef";
  const state = parseBlockedDomains([`${prefix}${"0".repeat(48)}`, `${prefix.toUpperCase()}${"F".repeat(48)}`], 3);
  expect([...state.hashes]).toEqual([0x0123456789abcdefn]);
  for (const invalid of [hash("a").slice(1), `${hash("a")}\n`, `${hash("a").slice(0, -1)}z`, 0, null]) {
    expect(() => parseBlockedDomains([invalid], 3)).toThrow();
  }
  expect(() => parseBlockedDomains({ hashes: [] }, 3)).toThrow();
});

test("revision parsing follows Rust u32 without trimming or signed-number coercion", () => {
  expect(parseBlockedDomainRevision("+0003367")).toBe(3367);
  expect(parseBlockedDomainRevision("0")).toBe(0);
  expect(parseBlockedDomainRevision("4294967295")).toBe(0xffffffff);
  for (const invalid of ["", "+", "-0", "-1", "1\n", " 1", "1 ", "1.0", "1e2", "0x10", "４", "4294967296", "9999999999999999999999999"]) {
    expect(() => parseBlockedDomainRevision(invalid)).toThrow();
  }
});

test("cache v1 stores little-endian revision and raw SHA prefixes without a count", () => {
  const bytes = new Uint8Array([1, 0x78, 0x56, 0x34, 0x12, 0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef]);
  const state = decodeBlockedDomainCache(bytes.buffer);
  expect(state.revision).toBe(0x12345678);
  expect([...state.hashes]).toEqual([0x0123456789abcdefn]);
  expect(new Uint8Array(encodeBlockedDomainCache(state))).toEqual(bytes);
  expect(decodeBlockedDomainCache(new Uint8Array([1, 0, 0, 0, 0]).buffer).hashes.size).toBe(0);
  const duplicate = new Uint8Array(21);
  duplicate.set(bytes);
  duplicate.set(bytes.subarray(5), 13);
  expect(decodeBlockedDomainCache(duplicate.buffer).hashes.size).toBe(1);
});

test("cache decoding rejects corrupt headers and partial records", () => {
  for (const bytes of [[], [1, 0, 0, 0], [2, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0], new Array(14).fill(1)]) {
    expect(() => decodeBlockedDomainCache(new Uint8Array(bytes).buffer)).toThrow();
  }
});

test("delta applies additions before removals and never mutates its prior snapshot", () => {
  const old = domains("old.example");
  const next = applyBlockedDomainDelta(old, delta(["new.example", "temporary.example"], ["old.example", "temporary.example"]), 2);
  expect(next.revision).toBe(2);
  expect(matchBlockedDomain(next, new URL("https://new.example/"))).toBe("new.example");
  expect(matchBlockedDomain(next, new URL("https://old.example/"))).toBeNull();
  expect(matchBlockedDomain(next, new URL("https://temporary.example/"))).toBeNull();
  expect(matchBlockedDomain(old, new URL("https://old.example/"))).toBe("old.example");
  expect(old.revision).toBe(1);
  expect(applyBlockedDomainDelta(old, JSON.stringify([[hash("new.example")], [hash("old.example")]]), 2).hashes).toEqual(next.hashes);
});

test("only duplicate additions and absent removals signal inconsistent state", () => {
  const old = domains("old.example");
  for (const text of [delta(["old.example"], []), delta(["new.example", "new.example"], []), delta([], ["missing.example"]), delta([], ["old.example", "old.example"])]) {
    expect(() => applyBlockedDomainDelta(old, text, 2)).toThrow(InconsistentBlockedDomainDelta);
  }
  const collision = `${hash("old.example").slice(0, 16)}${"0".repeat(48)}`;
  expect(() => applyBlockedDomainDelta(old, JSON.stringify({ ADDED: [collision], REMOVED: [] }), 2)).toThrow(InconsistentBlockedDomainDelta);
  expect(matchBlockedDomain(old, new URL("https://old.example/"))).toBe("old.example");
});

test("malformed delta schema and hash data are not inconsistency fallbacks", () => {
  const old = domains("old.example");
  for (const text of [
    "{}", "null", "[]", "[[],[],[]]", '{"ADDED":[],"REMOVED":null}',
    '{"ADDED":[],"ADDED":[],"REMOVED":[]}', '{"ADDED":[],"REMOVED":[],"REMO\\u0056ED":[]}',
    JSON.stringify({ ADDED: [hash("old.example"), 7], REMOVED: [] }),
    JSON.stringify({ ADDED: [hash("new.example"), "not-a-hash"], REMOVED: [] }),
  ]) {
    let error: unknown;
    try { applyBlockedDomainDelta(old, text, 2); } catch (caught) { error = caught; }
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(InconsistentBlockedDomainDelta);
  }
  expect(applyBlockedDomainDelta(old, '{"ADDED":[],"REMOVED":[],"unknown":{"ADDED":[]}}', 2).hashes).toEqual(old.hashes);
  expect(old.revision).toBe(1);
});
