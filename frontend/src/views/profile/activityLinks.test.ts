import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Activity } from "@/discord/types";
import { emit } from "@/stores/dispatcher";
import { openActivityButton } from "./activityLinks";

const io = vi.hoisted(() => ({ request: vi.fn(), review: vi.fn(), open: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: { request: io.request }, isMock: false, proxied: (s: string) => s }));
vi.mock("@/views/links/ConfirmExternalLink", () => ({ confirmActivityLink: io.review }));
vi.mock("@wailsio/runtime", () => ({ Browser: { OpenURL: io.open } }));

const game: Activity = { type: 0, name: "Moonvale", application_id: "42", session_id: "session-11", buttons: ["Status", "Guide"] };
const links = ["https://example.invalid/status", "https://example.invalid/guide"];
function playing(activity: Activity) {
  emit("PRESENCE_UPDATE", { user: { id: "11" }, status: "online", activities: [activity], client_status: {} });
  return activity;
}

beforeEach(() => {
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  io.request.mockReset().mockResolvedValue({ status: 200, body: { button_urls: links } });
  io.review.mockReset().mockResolvedValue(null);
  io.open.mockReset();
  emit("READY", { user: { id: "10" }, auth_session_id_hash: "login", session_id: "here", guilds: [], private_channels: [] });
});
afterEach(() => { emit("LOGOUT", null); vi.unstubAllGlobals(); });

test("review uses the clicked label's index; only the approved URL is opened, and only for that activity", async () => {
  const first = playing({ ...game });
  await openActivityButton(first, "11", 1);
  expect(io.request.mock.calls[0].slice(0, 2)).toEqual(["GET", "/users/11/sessions/session-11/activities/42/metadata"]);
  expect(io.review.mock.calls[0][0]).toBe(links[1]);
  expect(io.open).not.toHaveBeenCalled();
  io.review.mockResolvedValueOnce(links[0]);
  await openActivityButton(first, "11", 0);
  expect(io.request).toHaveBeenCalledTimes(1);
  expect(io.open).toHaveBeenCalledExactlyOnceWith(links[0]);
  const next = playing({ ...game, session_id: "next" });
  io.request.mockResolvedValueOnce({ status: 204, body: null });
  await openActivityButton(next, "11", 0);
  expect(io.request.mock.calls[1][1]).toBe("/users/11/sessions/next/activities/42/metadata");
  expect(io.review).toHaveBeenCalledTimes(2);
});

test("inline buttons don't fetch metadata or reinterpret another index", async () => {
  const current = playing({ ...game, metadata: { button_urls: [null, links[1]] }, session_id: undefined });
  await openActivityButton(current, "11", 0);
  await openActivityButton(current, "11", 1);
  expect(io.request).not.toHaveBeenCalled();
  expect(io.review).toHaveBeenCalledExactlyOnceWith(links[1], "10", expect.any(AbortSignal));
});

test("only listening metadata can use the zero application ID; no other actor or malformed session can select a route", async () => {
  for (const patch of [{ application_id: undefined }, { session_id: "../other" }, { session_id: null }]) {
    await openActivityButton(playing({ ...game, ...patch }), "11", 0);
  }
  const music = playing({ ...game, type: 2, application_id: undefined });
  await openActivityButton(music, "10", 0);
  await openActivityButton(music, "12", 0);
  await openActivityButton(music, "11", 1);
  expect(io.request).toHaveBeenCalledTimes(1);
  expect(io.request.mock.calls[0][1]).toBe("/users/11/sessions/session-11/activities/0/metadata");
});

test.each(["lookup", "approval"])("revoking a voice source during %s cancels the link", async phase => {
  const activity = playing({ ...game });
  let visible = true;
  io.request.mockImplementationOnce(async () => {
    if (phase === "lookup") visible = false;
    return { status: 200, body: { button_urls: links } };
  });
  io.review.mockImplementationOnce((url: string) => {
    visible = false;
    return url;
  });
  await openActivityButton(activity, "11", 0, () => visible);
  expect(io.review).toHaveBeenCalledTimes(phase === "lookup" ? 0 : 1);
  expect(io.open).not.toHaveBeenCalled();
});

test.each(["replaced", "ignored", "login", "hidden"])("a %s activity invalidates open consent", async (reason) => {
  const current = playing({ ...game });
  io.review.mockImplementationOnce((url: string, _account: string, signal: AbortSignal) => {
    if (reason === "replaced") playing({ ...game });
    if (reason === "ignored") emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "11" });
    if (reason === "login") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "new" });
    if (reason === "hidden") {
      Object.assign(document, { hidden: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }
    expect(signal.aborted).toBe(true);
    return url;
  });
  await openActivityButton(current, "11", 0);
  expect(io.review).toHaveBeenCalledTimes(1);
  expect(io.open).not.toHaveBeenCalled();
});
