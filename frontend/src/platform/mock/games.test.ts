import { expect, test } from "vitest";
import { appCall } from "./app";
import { ME } from "./fixtures/users";
import { editGames, gameCandidates, libraryLocations } from "./games";
import { desktopSession } from "./snapshot";
import { createState } from "./state";

test("a local registration can stay current without appearing in presence", () => {
  const state = createState();
  const app = gameCandidates(state.registered)[0];
  const games = () => desktopSession(state).activities.filter((a) => a.type === 0);
  state.settings.status = { status: "online" };
  editGames(state, { kind: "add", ...app });
  expect(state.registered.current).toBe(app.id);
  expect(gameCandidates(state.registered)).not.toContainEqual(app);
  expect(games()).toEqual([]);
  state.settings.status = { status: "invisible", showCurrentGame: true };
  expect(games()).toEqual([]);
  state.settings.status = { status: "online", showCurrentGame: true };
  editGames(state, { kind: "rename", id: app.id, name: "My Game" });
  expect(games()).toMatchObject([{ name: "My Game" }]);
  state.settings.status = { status: "online", showCurrentGame: false };
  expect(games()).toEqual([]);
  expect(state.registered.current).toBe(app.id);
  editGames(state, { kind: "detect", id: app.id, enabled: false });
  expect(state.registered.current).toBe("");
  editGames(state, { kind: "remove", id: app.id });
  expect(gameCandidates(state.registered)).toContainEqual(app);
});

test("location edits require the displayed revision and never change another account's defaults", () => {
  const state = createState();
  const initial = libraryLocations(state, null);
  const updated = libraryLocations(state, { kind: "add", revision: initial.revision });
  const duplicate = libraryLocations(state, { kind: "add", revision: updated.revision });
  expect(duplicate).toEqual(updated);
  const moved = libraryLocations(state, { kind: "update", index: 1, revision: updated.revision, label: "Archive", isDefault: true });
  expect(moved.folders.map(f => f.isDefault)).toEqual([false, true]);
  expect(() => libraryLocations(state, { kind: "remove", index: 1, revision: moved.revision })).toThrow(/default/);
  expect(() => libraryLocations(state, { kind: "remove", index: 0, revision: updated.revision })).toThrow(/changed/);
  const removed = libraryLocations(state, { kind: "remove", index: 0, revision: moved.revision });
  expect(removed.space).toEqual([moved.space[1]]);
  expect(libraryLocations(state, null).folders).toEqual([{ ...updated.folders[1], isDefault: true, label: "Archive" }]);
  expect(libraryLocations(createState(), null)).toEqual(initial);
  expect(() => appCall("LibraryLocations", [ME.id, "expired", "", null])).toThrow(/session/);
});

test("the picker and registered games reject another account's settings page", () => {
  for (const method of ["GameCandidates", "RegisteredGames"]) {
    expect(() => appCall(method, [`${ME.id}0`])).toThrow("Not logged in");
  }
});
