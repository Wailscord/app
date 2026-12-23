import type { GameCandidate, GameEdit, InstallLocations, LocationEdit, RecognizedGame, RegisteredGames } from "../types";
import { dispatch } from "./emitter";
import { desktopSession } from "./snapshot";
import type { MockState } from "./state";

const running: GameCandidate[] = [
  { id: "mock.celeste", name: "Celeste" },
  { id: "mock.moonvale", name: "Moonvale" },
  { id: "mock.stardew", name: "Stardew Valley" },
  { id: "mock.wildermyth", name: "Wildermyth" },
];

const locationsBySession = new WeakMap<MockState, InstallLocations>();

export function libraryLocations(state: MockState, edit: LocationEdit | null) {
  let locations = locationsBySession.get(state);
  if (!locations) {
    locations = { revision: 0, folders: [{ path: "/Applications/DiscordGames", isDefault: true }],
      space: [{ totalKB: 512 * 1024 ** 2, availableKB: 186 * 1024 ** 2 }] };
    locationsBySession.set(state, locations);
  }
  if (edit) {
    const { folders, space } = locations;
    if (edit.revision !== locations.revision) throw new Error("Installation locations changed");
    if (edit.kind === "add") {
      const path = "/Volumes/Arcade/Games";
      if (folders.some(f => f.path === path)) return structuredClone(locations);
      folders.push({ path, isDefault: false });
      space.push({ totalKB: 1024 ** 3, availableKB: 812 * 1024 ** 2 });
    } else {
      const row = folders[edit.index];
      if (!row) throw new Error("Unknown installation location");
      if (edit.kind === "remove") {
        if (row.isDefault) throw new Error("Cannot remove default");
        folders.splice(edit.index, 1);
        space.splice(edit.index, 1);
      } else {
        if (edit.label.trim()) row.label = edit.label.trim();
        if (edit.isDefault) for (const folder of folders) folder.isDefault = folder === row;
      }
    }
    locations.revision++;
  }
  return structuredClone(locations);
}

export function gameCandidates({ games }: RegisteredGames) {
  return running.filter((app) => !games.some((game) => game.id === app.id));
}

export const recognizedGames = ({ games }: RegisteredGames): RecognizedGame[] => games.some(({ id, enabled }) => enabled && id === "mock.moonvale")
  ? [{ id: "mock.moonvale", gameId: "1400000000000081000", path: "applications/moonvale.app" }] : [];

export function editGames(s: MockState, edit: GameEdit) {
  const { games } = s.registered;
  const index = games.findIndex((game) => game.id === edit.id);
  if (edit.kind === "add") {
    const app = running.find((candidate) => candidate.id === edit.id && candidate.name === edit.name);
    if (!app || index >= 0) throw new Error("select a running app from the list");
    games.unshift({ ...app, enabled: true, lastPlayed: Date.now() });
    s.registered.current = app.id;
  } else {
    if (index < 0) throw new Error("game is no longer registered");
    if (edit.kind === "remove") games.splice(index, 1);
    else if (edit.kind === "detect") games[index].enabled = edit.enabled;
    else {
      const name = edit.name.trim();
      if (!name || name.length > 128 || /\p{Cc}/u.test(name)) throw new Error("enter a game name of 1 to 128 characters");
      games[index].name = name;
    }
    if (!games.some((g) => g.enabled && g.id === s.registered.current)) {
      const next = games.find((game) => game.enabled);
      if (next) next.lastPlayed = Date.now();
      s.registered.current = next?.id ?? "";
    }
  }
  dispatch("SESSIONS_REPLACE", [desktopSession(s)]);
}
