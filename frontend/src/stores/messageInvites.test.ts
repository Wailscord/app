import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { emit as dispatch } from "./dispatcher";

const service = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (url: string) => url }));

const hour = 3_600_000;
const now = Date.parse("2026-10-25T12:00:00Z");
function invite(code: string) {
  return { code, guild: { id: "10", name: "Community" }, channel: { id: "11", type: 2 },
    type: 0, target_type: 2, target_application: { id: "12", name: "Game" } };
}
function success(_: string, path: string) {
  return { status: 200, body: invite(path.slice("/invites/".length)) };
}

let emit: typeof dispatch;
function ready(account = "1") {
  emit("READY", { user: { id: account }, guilds: [], session_id: "live", auth_session_id_hash: "account" });
}
async function open(previousFailures: number[] = []) {
  const storage = new Map([["MessageInviteFailedLookups", JSON.stringify(previousFailures)]]);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  const { getMessageInvite: get, watchMessageInvite: watch, messageInviteResult: result, isCurrentMessageInvite: current } = await import("./messageInvites");
  ({ emit } = await import("./dispatcher"));
  ready();
  return { get, watch, storage, result, current };
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  service.request.mockReset().mockImplementation(success);
});
afterEach(() => {
  emit("LOGOUT", null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("only canonical codes on a live account resolve, without seeding profile joins", async () => {
  const { get, watch } = await open();
  const { getResolvedInvite } = await import("./resolvedInvites");
  for (const code of ["", "../admin", "valid?event=2", "bad%2Fcode", "a b", "línk", "a\n", "a".repeat(129)]) watch(code);
  emit("AUTH_SESSION_CHANGE", {});
  watch("revoked");
  emit("CONNECTION_CLOSED", null);
  watch("disconnected");
  emit("LOGOUT", null);
  emit("CONNECTION_OPEN", null);
  watch("anonymous");
  ready();
  const code = "Game-B_2";
  const body = { ...invite(code), expires_at: new Date(now + 100).toISOString() };
  service.request.mockResolvedValueOnce({ status: 200, body });
  const leave = watch(code);
  watch(code);
  leave?.();
  await vi.advanceTimersByTimeAsync(0);
  expect(get(code)).toBe(body);
  watch(code);
  expect(get(code)).toBe(body);
  expect(getResolvedInvite("10")).toBeUndefined();
  expect(service.request).toHaveBeenCalledExactlyOnceWith("GET", `/invites/${code}`, {
    with_counts: ["true"], with_expiration: ["true"], with_permissions: ["true"],
  }, undefined);
  vi.setSystemTime(now + 100);
  expect(get(code)).toBeUndefined();
});

test("friend cards resolve without a guild or channel but not with ambiguous targets or malformed identities", async () => {
  const { get, watch } = await open();
  const inviter = { id: "77", username: "sage", discriminator: "0", avatar: null };
  const links = [
    { code: "friend", type: 2, inviter, channel: null },
    { code: "legacy", inviter },
    { code: "mixed", type: 2, guild: { id: "4" }, inviter },
    { code: "malformed", type: 2, inviter: { ...inviter, id: "not-an-id" } },
    { code: "blank", type: 2, inviter: { ...inviter, username: " " } },
  ];
  for (const body of links) {
    service.request.mockResolvedValueOnce({ status: 200, body });
    watch(body.code);
  }
  await vi.advanceTimersByTimeAsync(0);
  expect(get("friend")).toBe(links[0]);
  expect(get("legacy")).toBe(links[1]);
  for (const { code } of links.slice(2)) expect(get(code)).toBeUndefined();
});

test("stream lookups require a source user and cannot mix application, role or DM targets", async () => {
  const { get, watch } = await open();
  const base = { code: "stream", type: 0, target_type: 1, target_user: { id: "77" }, guild: { id: "10" }, channel: { id: "11", type: 2 } };
  for (const [i, patch] of [{}, { target_user: undefined }, { target_application: { id: "12" } }, { roles: [{ id: "12" }] }, { channel: { id: "11", type: 1 } }].entries()) {
    const body = { ...base, ...patch, code: `stream${i}` };
    service.request.mockResolvedValueOnce({ status: 200, body });
    watch(body.code);
  }
  await vi.advanceTimersByTimeAsync(0);
  expect(get("stream0")).toMatchObject({ target_user: { id: "77" } });
  for (const code of ["stream1", "stream2", "stream3", "stream4"]) expect(get(code)).toBeUndefined();
});

test("event-scoped lookups stay separate from the same server code and revoke together", async () => {
  const { get, watch, current } = await open();
  const event = (id: string) => ({
    id, guild_id: "10", channel_id: "15", name: `Event ${id}`, status: 1, entity_type: 2,
    scheduled_start_time: "2027-01-01T10:00:00Z", scheduled_end_time: null,
  });
  const a = { code: "series", type: 0, guild: { id: "10", name: "Community", icon: null }, channel: { id: "11", type: 0 as const }, guild_scheduled_event: event("20") };
  const b = { ...a, guild_scheduled_event: event("21") };
  const plain = { code: "series", guild: { id: "10" } };
  service.request.mockImplementation((_method: string, _path: string, query: Record<string, string[]>) =>
    Promise.resolve({ status: 200, body: query.guild_scheduled_event_id?.[0] === "20" ? a : query.guild_scheduled_event_id?.[0] === "21" ? b : plain }));
  watch("series");
  watch("series", "20");
  watch("series", "21");
  await vi.advanceTimersByTimeAsync(0);
  expect(get("series")).toBe(plain);
  expect(get("series", "20")).toBe(a);
  expect(get("series", "21")).toBe(b);
  expect(current(a)).toBe(true);
  expect(current({ ...a })).toBe(false);
  expect(service.request).toHaveBeenCalledWith("GET", "/invites/series", expect.objectContaining({ guild_scheduled_event_id: ["20"] }), undefined);
  emit("INVITE_DELETE", { code: "series" });
  expect(current(a)).toBe(false);
  expect(current(b)).toBe(false);
  expect(get("series")).toBeUndefined();
  expect(get("series", "20")).toBeUndefined();
  expect(get("series", "21")).toBeUndefined();
});

test("wrong event metadata and invalid hints cannot become a generic server join", async () => {
  const { get, watch, current } = await open();
  const body = { code: "event", guild: { id: "10", name: "Community", icon: null } };
  service.request.mockResolvedValue({ status: 200, body });
  for (const id of ["", "0", "03", "../users", "1&event=2"]) watch("event", id);
  expect(service.request).not.toHaveBeenCalled();
  watch("event", "20");
  await vi.advanceTimersByTimeAsync(0);
  expect(get("event", "20")).toBeUndefined();
  expect(get("event")).toBeUndefined();
  expect(current(body)).toBe(false);
  expect(service.request).toHaveBeenCalledTimes(1);
});

test("cards distinguish loading, banned, missing, expired and revoked codes from network failures", async () => {
  const { watch, result, get } = await open();
  const short = { ...invite("short"), expires_at: new Date(now + 40).toISOString() };
  service.request.mockResolvedValueOnce({ status: 404 }).mockResolvedValueOnce({ status: 403, body: { code: 40007 } })
    .mockResolvedValueOnce({ status: 503 }).mockResolvedValueOnce({ status: 200, body: short });
  for (const code of ["missing", "blocked", "offline", "short", "removed"]) watch(code);
  expect(result("short")).toBe("pending");
  await vi.advanceTimersByTimeAsync(0);
  expect(result("short")).toBe(short);
  expect(result("missing")).toBe("expired");
  expect(result("blocked")).toBe("banned");
  expect(result("offline")).toBeUndefined();
  emit("INVITE_DELETE", { code: "removed" });
  expect(result("removed")).toBe("expired");
  expect(get("removed")).toBeUndefined();
  await vi.advanceTimersByTimeAsync(40);
  expect(result("short")).toBe("expired");
  expect(get("short")).toBeUndefined();
});

test("five concurrent and ten starts per rolling window, preserving only still-visible queued codes", async () => {
  const { watch, get } = await open();
  const pending: (() => void)[] = [];
  service.request.mockImplementation((method: string, path: string) => new Promise((resolve) => {
    pending.push(() => resolve(success(method, path)));
  }));
  for (let i = 0; i < 5; i++) watch(`first${i}`);
  const leave = watch("removed");
  const one = watch("shared");
  watch("shared");
  leave?.();
  one?.();
  for (let i = 0; i < 5; i++) watch(`last${i}`);
  expect(pending).toHaveLength(5);
  for (const release of pending.splice(0)) release();
  await vi.advanceTimersByTimeAsync(0);
  expect(pending).toHaveLength(5);
  for (const release of pending.splice(0)) release();
  await vi.advanceTimersByTimeAsync(1999);
  expect(get("shared")).toEqual(invite("shared"));
  expect(get("removed")).toBeUndefined();
  expect(service.request).toHaveBeenCalledTimes(10);
  await vi.advanceTimersByTimeAsync(1);
  expect(pending).toHaveLength(1);
  pending[0]();
  await vi.advanceTimersByTimeAsync(0);
  expect(get("last4")).toEqual(invite("last4"));
});

test("in-flight reads reserve the remaining hourly failure budget until success or a timestamp rolls off", async () => {
  const recent = Array(98).fill(now - 200);
  const { watch, storage, get } = await open([now - hour, ...recent, now - hour + 500]);
  service.request.mockImplementationOnce(success).mockResolvedValueOnce({ status: 404 });
  watch("success");
  watch("not-found");
  watch("waiting");
  expect(service.request).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(499);
  expect(get("success")).toEqual(invite("success"));
  expect(service.request).toHaveBeenCalledTimes(2);
  expect(storage.get("MessageInviteFailedLookups")).toBe(JSON.stringify([now - hour + 500, ...recent, now]));
  await vi.advanceTimersByTimeAsync(1);
  expect(get("waiting")).toEqual(invite("waiting"));
});

test("a 429 pauses other codes and the failed lookup for the full retry_after, without reviving unmounted work", async () => {
  const { watch, get } = await open();
  service.request.mockResolvedValueOnce({ status: 429, body: { retry_after: 2.75 } });
  watch("retry");
  await vi.advanceTimersByTimeAsync(0);
  watch("queued");
  watch("gone")?.();
  await vi.advanceTimersByTimeAsync(2749);
  expect(service.request).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(service.request).toHaveBeenCalledTimes(3);
  expect(get("retry")).toEqual(invite("retry"));
  expect(get("queued")).toEqual(invite("queued"));
});

test("a transport outage does not spend the account's failure allowance", async () => {
  const previous = Array(99).fill(now - 200);
  const { watch, storage, get } = await open(previous);
  service.request.mockResolvedValueOnce({ status: 0 });
  watch("offline");
  watch("next");
  await vi.advanceTimersByTimeAsync(0);
  expect(get("next")).toEqual(invite("next"));
  expect(storage.get("MessageInviteFailedLookups")).toBe(JSON.stringify(previous));
});

test("missing and banned invites cool down for an hour; transient failures cannot spin on remount", async () => {
  const { watch, get } = await open();
  service.request.mockResolvedValueOnce({ status: 404 }).mockResolvedValueOnce({ status: 403, body: { code: 40007 } })
    .mockResolvedValueOnce({ status: 200, body: { ...invite("blocked"), state: "BANNED" } }).mockResolvedValueOnce({ status: 503 });
  const codes = ["missing", "banned", "blocked", "offline"];
  for (const code of codes) watch(code)?.();
  await vi.advanceTimersByTimeAsync(100);
  for (const code of codes) { watch(code)?.(); expect(get(code)).toBeUndefined(); }
  expect(service.request).toHaveBeenCalledTimes(4);
  await vi.advanceTimersByTimeAsync(hour - 101);
  for (const code of codes) watch(code)?.();
  await vi.advanceTimersByTimeAsync(0);
  expect(service.request).toHaveBeenCalledTimes(5);
  expect(get("offline")).toEqual(invite("offline"));
  await vi.advanceTimersByTimeAsync(1);
  for (const code of codes) watch(code);
  await vi.advanceTimersByTimeAsync(0);
  for (const code of codes) expect(get(code)).toEqual(invite(code));
});

test("wrong code, unresolved, expired or malformed targets never become clickable", async () => {
  const { get, watch } = await open();
  const invalid = [{ code: "other" }, { state: "RESOLVING" }, { expires_at: new Date(now).toISOString() },
    { expires_at: "invalid" }, { channel: { id: "0", type: 2 } }, { target_application: { id: "12x" } }];
  for (const [i, fields] of invalid.entries()) {
    service.request.mockResolvedValueOnce({ status: 200, body: { ...invite(String(i)), ...fields } });
    watch(String(i));
  }
  await vi.advanceTimersByTimeAsync(0);
  expect(service.request).toHaveBeenCalledTimes(invalid.length);
  for (const i of invalid.keys()) expect(get(String(i))).toBeUndefined();
  expect(get("other")).toBeUndefined();
});

test.each(["READY", "switch", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED", "LOGOUT", "INVITE_DELETE"])(
  "%s clears a cached card and prevents late replies overwriting a fresh lookup", async (event) => {
    const { get, watch } = await open();
    watch("cached");
    await vi.advanceTimersByTimeAsync(0);
    expect(get("cached")).toEqual(invite("cached"));
    let release!: () => void;
    service.request.mockImplementationOnce(() => new Promise((resolve) => {
      release = () => resolve({ status: 200, body: invite("pending") });
    }));
    watch("pending");
    if (event === "READY" || event === "switch") ready(event === "switch" ? "2" : "1");
    else if (event === "INVITE_DELETE") {
      emit(event, { code: "cached" });
      emit(event, { code: "pending" });
    } else emit(event, { auth_session_id_hash: "replacement" });
    expect(get("cached")).toBeUndefined();
    if (event === "CONNECTION_CLOSED" || event === "LOGOUT") ready();
    const fresh = { ...invite("pending"), target_application: { id: "99" } };
    service.request.mockResolvedValueOnce({ status: 200, body: fresh });
    watch("pending");
    await vi.advanceTimersByTimeAsync(0);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(get("pending")).toBe(fresh);
  },
);
