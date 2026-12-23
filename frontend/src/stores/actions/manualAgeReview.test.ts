import { afterEach, assert, beforeEach, expect, test, vi } from "vitest";
import { murmurhash3 } from "@/utils/murmurhash";
import { dispatch, emit } from "../dispatcher";
import { resetFamilyCenter } from "../familyCenter";
import { getCurrentUser } from "../user";
import { isManualAgeReviewCurrent, requestManualAgeReview } from "./manualAgeReview";

const native = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: native, proxied: (url: string) => url }));

const id = "100000000000000001";
const discord = { id: "643945264868098049", username: "Discord", system: true, bot: true };
const experiment = murmurhash3("2026-07-manual-age-assurance-fallback");
const url = "https://review.example.invalid/start?flow=1";
const webview = { status: 200, body: { verification_webview_url: url } };
const submitted = { status: 200, body: { status: "submitted" } };
const notice = { type: "age_verification_system_notification", fields: [{ name: "content_type", value: "manual_review_submitted" }] };

function ready(bucket = 1, account = id, owner = account) {
  emit("READY", {
    user: { id: account, username: "current", age_verification_status: 1 }, guilds: [],
    auth_session_id_hash: "hash", session_id: "age",
    users: [discord], private_channels: [{ id: "3", type: 1, recipient_ids: [discord.id] }],
    apex_experiments: { assignments: { 1: { [owner]: { assignments: [[experiment, bucket]] } } } },
  });
}
function message(embeds: unknown[] = [notice], t = "MESSAGE_CREATE", extra: Record<string, unknown> = {}) {
  dispatch({ t, s: 1, d: { id: "2", type: 0, channel_id: "3", author: discord, embeds, content: "",
    timestamp: "2026-09-24T10:00:00Z", mentions: [], mention_roles: [], attachments: [], ...extra } });
}
function deferResponse() {
  let finish!: (response: { status: number; body?: unknown }) => void;
  native.request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  return finish;
}

beforeEach(() => { ready(); });
afterEach(() => { emit("LOGOUT", null); vi.resetAllMocks(); vi.useRealTimers(); });

test("only the signed-in owner's active manual review assignment can start a request", async () => {
  ready(0);
  expect(await requestManualAgeReview()).toBeNull();
  ready(1, id, "another");
  expect(await requestManualAgeReview()).toBeNull();
  ready();
  emit("AUTH_SESSION_CHANGE", {});
  expect(await requestManualAgeReview()).toBeNull();
  ready();
  emit("CONNECTION_CLOSED", null);
  expect(await requestManualAgeReview()).toBeNull();
  emit("LOGOUT", null);
  expect(await requestManualAgeReview()).toBeNull();
  expect(native.request).not.toHaveBeenCalled();
});

test("one bodyless POST caches a successful review for one minute from receipt, not from click", async () => {
  vi.useFakeTimers();
  const finish = deferResponse();
  const first = requestManualAgeReview();
  vi.advanceTimersByTime(65_000);
  expect(await requestManualAgeReview()).toBeNull();
  finish(webview);
  const review = await first;
  assert(review);
  expect(review).toEqual({ kind: "webview", url });
  expect(isManualAgeReviewCurrent({ ...review })).toBe(false);
  vi.advanceTimersByTime(59_999);
  expect(await requestManualAgeReview()).toBe(review);
  expect(native.request.mock.calls).toEqual([["POST", "/age-verification/manual-review", null, undefined]]);
  vi.advanceTimersByTime(1);
  expect(isManualAgeReviewCurrent(review)).toBe(true);
  native.request.mockResolvedValueOnce(submitted);
  expect(await requestManualAgeReview()).toEqual({ kind: "submitted" });
  expect(isManualAgeReviewCurrent(review)).toBe(false);
});

test.each([
  [{ status: "decided_teen", decided_passed: true, teen_age_range: "14-16" }, { kind: "teen", passed: true, ageRange: "14-16" }],
  [{ status: "decided_teen", decided_passed: "true", teen_age_range: null }, { kind: "teen", passed: false, ageRange: "13-17" }],
  [{ status: "submitted" }, { kind: "submitted" }],
])("a %o decision takes precedence over a webview without setting account status", async (body, expected) => {
  native.request.mockResolvedValueOnce({ status: 200, body: { ...body, verification_webview_url: url } });
  const review = await requestManualAgeReview();
  expect(review).toEqual(expected);
  expect(await requestManualAgeReview()).toBe(review);
  expect(getCurrentUser()?.age_verification_status).toBe(1);
});

test("failures and malformed decisions remain retryable without exposing a review", async () => {
  native.request.mockResolvedValueOnce({ status: 403, body: { code: 50603 } })
    .mockResolvedValueOnce({ status: 200, body: { status: "decided_teen", teen_age_range: 13 } })
    .mockResolvedValueOnce(webview);
  await expect(requestManualAgeReview()).rejects.toMatchObject({ status: 403, code: 50603 });
  await expect(requestManualAgeReview()).rejects.toThrow(/age range/);
  expect(await requestManualAgeReview()).toEqual({ kind: "webview", url });
});

test.each([undefined, [url], "", "/relative", "https:example.invalid", "https://", "http://review.example.invalid/",
  "javascript:alert(1)", "https://user@example.invalid", "https://:password@example.invalid", "https://example.invalid\\@other.invalid",
  "https://review.example.invalid/\nstart"])("rejects an unsafe or missing webview %o without caching it", async (raw) => {
  native.request.mockResolvedValueOnce({ status: 200, body: { verification_webview_url: raw } }).mockResolvedValueOnce(submitted);
  await expect(requestManualAgeReview()).rejects.toThrow(/webview URL/);
  expect(await requestManualAgeReview()).toEqual({ kind: "submitted" });
});

test("only a new submission in the first embed and its first content_type retires a cached review", async () => {
  native.request.mockResolvedValueOnce(webview).mockResolvedValueOnce(submitted);
  const review = await requestManualAgeReview();
  assert(review);
  message([notice], "MESSAGE_UPDATE");
  message([notice], "MESSAGE_CREATE", { author: { id: "4", username: "sender", bot: true } });
  message([notice], "MESSAGE_CREATE", { channel_id: "9" });
  message([notice], "MESSAGE_CREATE", { webhook_id: "1" });
  message([{ type: "rich" }, notice]);
  message([{ ...notice, type: "rich" }]);
  message([{ ...notice, fields: [{ name: "content_type", value: "error" }, ...notice.fields] }]);
  emit("USER_UPDATE", { id: "another", age_verification_status: 3 });
  emit("USER_UPDATE", { id, username: "changed" });
  emit("USER_UPDATE", { id, age_verification_status: 1 });
  expect(await requestManualAgeReview()).toBe(review);
  message();
  expect(isManualAgeReviewCurrent(review)).toBe(false);
  expect(await requestManualAgeReview()).toEqual({ kind: "submitted" });
});

const invalidate = {
  "same-hash reauthentication": () => emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "hash" }),
  "another account": () => ready(1, "another"),
  "same-account READY": () => ready(),
  "logout and sign-in": () => { emit("LOGOUT", null); ready(); },
  "verification epoch change": resetFamilyCenter,
  "gateway replacement": () => { emit("CONNECTION_CLOSED", null); emit("CONNECTION_OPEN", null); },
  "age change and reversal": () => {
    emit("USER_UPDATE", { id, age_verification_status: 3 });
    emit("USER_UPDATE", { id, age_verification_status: 1 });
  },
  "submission notification": () => message(),
};

test.each(Object.entries(invalidate))("%s retires a pending result without unlocking its replacement", async (_, change) => {
  const old = deferResponse(), next = deferResponse();
  const first = requestManualAgeReview();
  change();
  const second = requestManualAgeReview();
  old(webview);
  expect(await first).toBeNull();
  expect(await requestManualAgeReview()).toBeNull();
  next(submitted);
  expect(await second).toEqual({ kind: "submitted" });
  expect(native.request).toHaveBeenCalledTimes(2);
});

test("a late failure cannot evict a newer result; a later age change revokes its render authority", async () => {
  const fail = deferResponse();
  const first = requestManualAgeReview();
  message();
  native.request.mockResolvedValueOnce(submitted);
  const review = await requestManualAgeReview();
  assert(review);
  fail({ status: 503 });
  expect(await first).toBeNull();
  expect(await requestManualAgeReview()).toBe(review);
  expect(isManualAgeReviewCurrent(review)).toBe(true);
  emit("USER_UPDATE", { id, age_verification_status: 2 });
  expect(isManualAgeReviewCurrent(review)).toBe(false);
});
