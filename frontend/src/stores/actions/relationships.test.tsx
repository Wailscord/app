import type { ReactElement } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import "@/views/friends/confirmStranger";
import { emit } from "../dispatcher";
import { getPendingIncomingCount, getRelationship, isIgnored, useRelationshipStore } from "../relationship";
import { acceptFriendRequest, addFriend, blockUser, clearOtherRequests, removeRelationship, respondToGameRequest, sendFriendRequest } from "./relationships";

const service = vi.hoisted(() => {
  const requestWithOptions = vi.fn();
  return { requestWithOptions, request: (...request: unknown[]) => requestWithOptions(...request, {}) };
});
const popup = vi.hoisted(() => ({ current: null as null | { accept(): void; cancel(): void }, close: vi.fn() }));
vi.mock("@/platform/native", () => ({ DiscordService: service, proxied: (s: string) => s }));
vi.mock("@/views/menus/shared", () => ({
  openModal(render: () => ReactElement<{ onClosing(): void; footer: ReactElement<{ children: ReactElement<{ onClick(): void }>[] }> }>) {
    const { onClosing, footer } = render().props;
    popup.current = { accept: footer.props.children[1].props.onClick, cancel: onClosing };
    return () => { popup.current = null; popup.close(); };
  },
}));
const serviceCall = service.requestWithOptions;
const incoming = { type: 3, id: "11" };
const spam = { ...incoming, id: "12", is_spam_request: true };
const ignored = { ...incoming, id: "13", user_ignored: true };
const start = () => emit("READY", { user: { id: "10" }, guilds: [], session_id: "session", relationships: [incoming, spam, ignored, { type: 4, id: "14" }] });
const stranger = { status: 400, body: { code: 80013 } };
const ok = { status: 204 };
function request(id: string) {
  const target = getRelationship(id);
  if (!target) throw new Error("Missing pending request");
  return target;
}
const accept = () => acceptFriendRequest(request("11"), "Friends");
const targets = () => [request("12"), request("13")];
const clear = () => clearOtherRequests(targets(), new AbortController().signal);
async function prompt() {
  await vi.waitFor(() => expect(popup.current).not.toBeNull());
  if (!popup.current) throw new Error("Missing stranger warning");
  return popup.current;
}

beforeEach(() => {
  start();
  serviceCall.mockResolvedValue(ok);
});
afterEach(() => {
  popup.current?.cancel();
  emit("LOGOUT", null);
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

test("separate game requests do not accept a Discord request from the same user", async () => {
  const requests = useRelationshipStore.getState().gameRequests;
  emit("GAME_RELATIONSHIP_ADD", { ...incoming, application_id: "39" });
  emit("GAME_RELATIONSHIP_ADD", { ...incoming, application_id: "40", type: 4 });
  const [game, outgoing] = requests.values();
  await expect(respondToGameRequest(outgoing, true)).rejects.toMatchObject({ name: "AbortError" });
  await respondToGameRequest(game, true);
  emit("GAME_RELATIONSHIP_ADD", { ...incoming, application_id: "39", type: 1 });
  await respondToGameRequest(outgoing, false);
  emit("GAME_RELATIONSHIP_REMOVE", { ...incoming, application_id: "40" });
  expect(serviceCall.mock.calls.map((call) => call.slice(0, 4))).toEqual([
    ["PUT", "/users/@me/game-relationships/11/39", null, { type: 1 }],
    ["DELETE", "/users/@me/game-relationships/11/40", null, undefined],
  ]);
  expect(requests.size).toBe(0);
  expect(useRelationshipStore.getState().gameFriends.get("11")).toEqual(new Set(["39"]));
  expect(getPendingIncomingCount()).toBe(1);
});

test.each(["replacement", "withdrawal", "ignore", "reconnect"])("game acceptance rejects %s before the write", async (change) => {
  const entry = { ...incoming, application_id: "58" };
  emit("GAME_RELATIONSHIP_ADD", entry);
  const [pending] = useRelationshipStore.getState().gameRequests.values();
  if (change === "ignore") emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "11" });
  else if (change === "reconnect") start();
  else emit(change === "replacement" ? "GAME_RELATIONSHIP_ADD" : "GAME_RELATIONSHIP_REMOVE", entry);
  await expect(respondToGameRequest(pending, true)).rejects.toMatchObject({ name: "AbortError" });
  expect(serviceCall).not.toHaveBeenCalled();
});

test("cancelled stranger warnings never announce approval", async () => {
  const approved = vi.fn();
  serviceCall.mockResolvedValueOnce(stranger);
  const first = acceptFriendRequest(request("11"), "Friends", approved);
  (await prompt()).cancel();
  await first;
  expect(approved).not.toHaveBeenCalled();
  const second = acceptFriendRequest(request("11"), "Friends", approved);
  (await prompt()).accept();
  await second;
  expect(approved).toHaveBeenCalledOnce();
});

test("a second click cannot authorize, duplicate or extend a stranger confirmation", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
  serviceCall.mockResolvedValueOnce(stranger);
  const first = accept();
  const dialog = await prompt();
  await accept();
  dialog.cancel();
  dialog.accept();
  await first;
  expect(serviceCall).toHaveBeenCalledExactlyOnceWith("PUT", "/users/@me/relationships/11", null,
    { confirm_stranger_request: false }, { context: { location: "Friends" } });
  clock.mockReturnValue(300_999);
  const retry = accept();
  (await prompt()).accept();
  await retry;
  expect(serviceCall).toHaveBeenCalledTimes(2);
  expect(serviceCall).toHaveBeenLastCalledWith("PUT", "/users/@me/relationships/11", null,
    { confirm_stranger_request: true }, { context: { location: "Friends" } });
  clock.mockReturnValue(301_001);
  await accept();
  expect(serviceCall.mock.calls[2][3]).toEqual({ confirm_stranger_request: false });
});

test.each(["session", "reconnect", "replacement", "block", "withdrawal"])("%s dismisses pending acceptance and rejects a late click", async (reason) => {
  serviceCall.mockResolvedValueOnce(stranger);
  const action = accept();
  const dialog = await prompt();
  if (reason === "session") emit("AUTH_SESSION_CHANGE", { auth_session_id_hash: "replacement" });
  if (reason === "reconnect") start();
  if (reason === "replacement") emit("RELATIONSHIP_ADD", incoming);
  if (reason === "block") emit("RELATIONSHIP_ADD", { id: "11", type: 2 });
  if (reason === "withdrawal") emit("RELATIONSHIP_REMOVE", incoming);
  expect(popup.current).toBeNull();
  dialog.accept();
  await action;
  expect(serviceCall).toHaveBeenCalledOnce();
});

test("approval is explicit, never loops on rejection and is unavailable for outgoing requests", async () => {
  serviceCall.mockResolvedValue(stranger);
  const first = accept();
  (await prompt()).accept();
  await expect(first).rejects.toMatchObject({ code: 80013 });
  expect(popup.current).toBeNull();
  await expect(addFriend("15", "User Profile")).rejects.toMatchObject({ code: 80013 });
  await expect(addFriend("11", "User Profile")).rejects.toMatchObject({ name: "AbortError" });
  expect(serviceCall.mock.calls.map((call) => call[3])).toEqual([{ confirm_stranger_request: false }, { confirm_stranger_request: true }, {}]);
});

test("plain tags, profile actions, blocking and cancellation keep their distinct payload and context", async () => {
  await sendFriendRequest("alice", "Add Friend");
  await addFriend("15", "DM Channel");
  await blockUser("15", "User Context Menu");
  await removeRelationship("14", "Friends");
  expect(serviceCall.mock.calls).toEqual([
    ["POST", "/users/@me/relationships", null, { username: "alice", discriminator: null }, { context: { location: "Add Friend" } }],
    ["PUT", "/users/@me/relationships/15", null, {}, { context: { location: "DM Channel" } }],
    ["PUT", "/users/@me/relationships/15", null, { type: 2 }, { context: { location: "User Context Menu" } }],
    ["DELETE", "/users/@me/relationships/14", null, undefined, { context: { location: "Friends" } }],
  ]);
});

test("filtered clear preserves the normal count, ignored users, outgoing requests and newer relationships", async () => {
  const pending = clear();
  emit("RELATIONSHIP_ADD", { id: "12", type: 1 });
  emit("RELATIONSHIP_ADD", { id: "16", type: 3, is_spam_request: true });
  await pending;
  expect(serviceCall).toHaveBeenCalledExactlyOnceWith("DELETE", "/users/@me/relationships", { relationship_type: ["3"] }, { filters: [1, 2] }, {});
  expect(getRelationship("13")).toBeUndefined();
  expect(isIgnored("13")).toBe(true);
  expect(getPendingIncomingCount()).toBe(1);
  expect(getRelationship("14")?.type).toBe(4);
  expect(getRelationship("12")?.type).toBe(1);
  expect(getRelationship("16")?.type).toBe(3);
});

test("a stale, partial or failed bulk dismissal leaves all requests intact", async () => {
  const [a, b] = targets();
  for (const subset of [[], [a], [b, b], [a, request("11")]]) {
    await expect(clearOtherRequests(subset, new AbortController().signal)).rejects.toMatchObject({ name: "AbortError" });
  }
  expect(serviceCall).not.toHaveBeenCalled();
  serviceCall.mockResolvedValueOnce({ status: 403, body: { code: 50001 } });
  await expect(clear()).rejects.toMatchObject({ code: 50001 });
  expect(targets()).toEqual([a, b]);
});
