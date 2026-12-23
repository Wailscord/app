import { afterEach, expect, test, vi } from "vitest";
import { murmurhash3 } from "@/utils/murmurhash";

const connections = "/users/@me/connections";
const assigned = (bucket: number) => [murmurhash3("2026-12-steam-friend-matching-desktop"), bucket, 0];
const steam = expect.objectContaining({ type: "steam", revoked: false });

afterEach(() => { vi.unstubAllGlobals(); });

async function open(query: string) {
  vi.resetModules();
  vi.stubGlobal("location", new URL(`http://localhost/?mock&${query}`));
  const { request } = await import("../index");
  const { mockState } = await import("../state");
  const { buildSnapshot } = await import("../snapshot");
  const { ME } = await import("../fixtures/users");
  const { on } = await import("../emitter");
  const state = mockState();
  const apex = buildSnapshot(state).apex_experiments as { assignments: { 1: Record<string, { assignments: number[][] }> } };
  const experiments = apex.assignments[1][ME.id].assignments;
  const list = () => request("GET", connections, null, null).body;
  const matches = () => request("POST", `${connections}/steam/friend-matches`, null, null);
  const saved = () => request("GET", "/friend-suggestions", null, null).body as { suggested_user: { id: string } }[];
  return { request, buildSnapshot, experiments, list, matches, saved, on, state };
}

test.each(["", "steamFriends=invalid"])("no implicit Steam assignment or private data: %s", async (query) => {
  const { experiments, list, matches, saved } = await open(query);
  expect(experiments).not.toContainEqual(assigned(1));
  expect(list()).not.toContainEqual(steam);
  expect(saved()).toEqual([]);
  expect(matches().status).toBe(404);
});

test("match details stay off profiles, READY, relationship events and users", async () => {
  const { request, buildSnapshot, experiments, list, matches, saved, on, state } = await open("steamFriends=matches");
  vi.stubGlobal("location", new URL("http://localhost/?mock&steamFriends=unlinked"));
  expect(experiments).toContainEqual(assigned(1));
  expect(list()).toContainEqual(steam);
  const result = matches();
  const [first, second] = saved().map(({ suggested_user }) => suggested_user.id);
  expect(first).not.toBe(second);
  expect(state.relationships.some(({ id }) => id === first || id === second)).toBe(false);
  expect(result.body).toMatchObject({ status: "ok", truncated: false, steam_matches: [
    { suggested_user_id: first, steam_name: "LanternPilot", steam_display_name: "Orbit Walker" },
    { suggested_user_id: second, friend_since: "2021-08-14T12:00:00.000Z" },
  ] });
  const events: unknown[] = [];
  const off = on("discord:dispatch", (event) => events.push(event));
  const sent = request("PUT", `/users/@me/relationships/${first}`, null, { from_friend_suggestion: true }, { context: { location: "add_friend_steam_modal" } });
  off();
  expect(sent.status).toBe(204);
  expect(saved().map(({ suggested_user }) => suggested_user.id)).toEqual([second]);
  expect(events).toMatchObject([{ t: "RELATIONSHIP_ADD", d: { id: first, type: 4, user: { id: first } } }]);
  const ready = buildSnapshot(state);
  expect(ready.relationships).toContainEqual(expect.objectContaining({ id: first, type: 4 }));
  const profiles = ["@me", first, second].map((id) => request("GET", `/users/${id}/profile`, null, null).body);
  expect(JSON.stringify([ready, profiles, events])).not.toMatch(/offline-steam|steam_name|friend_since|LanternPilot|Orbit Walker/);
});

test.each([["unlinked", 1], ["reconnect", 1], ["inline", 3]] as const)("%s refuses authorization without changing the connection", async (mode, bucket) => {
  const { request, experiments, list, matches } = await open(`steamFriends=${mode}`);
  expect(experiments).toContainEqual(assigned(bucket));
  const before = list();
  if (mode === "reconnect") expect(before).toContainEqual(steam);
  else expect(before).not.toContainEqual(steam);
  expect(matches().body).toEqual({ status: "not_connected" });
  expect(request("GET", "/connections/steam/authorize", null, null).status).toBe(403);
  expect(list()).toEqual(before);
});

test("the offline connection only accepts sync and visibility changes", async () => {
  const { request, list, saved } = await open("steamFriends=truncated");
  const path = `${connections}/steam/offline-steam`;
  expect(request("PATCH", path, null, { friend_sync: true }).status).toBe(200);
  expect(list()).toContainEqual(expect.objectContaining({ type: "steam", friend_sync: true, visibility: 0 }));
  expect(request("PATCH", path, null, { name: "Other" }).status).toBe(400);
  expect(saved()).toEqual([]);
  expect(request("DELETE", path, null, null).status).toBe(204);
  expect(list()).not.toContainEqual(steam);
});
