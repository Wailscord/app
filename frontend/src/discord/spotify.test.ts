import { expect, test } from "vitest";
import { spotifyArtwork, spotifySession, spotifyState } from "./spotify";

const player = { linked: true, available: true, trackId: "", userId: "", partyId: "" };
const track = { type: 2, name: "Spotify", sync_id: "6kkwzB6hXLIONkEk9JciA6", party: { id: "spotify:31" } };

test("same song blocks play, not a join, and sharing a party blocks a second join across tracks", () => {
  expect(spotifyState(track, "31", player, { ...track, party: { id: "spotify:32" } }, false)).toMatchObject({ playDisabled: true, syncDisabled: false });
  expect(spotifyState(track, "31", player, { ...track, sync_id: "abcdefghijklmnopqrstuv" }, false)).toMatchObject({ playDisabled: false, syncDisabled: true });
  expect(spotifyState(track, "31", player, undefined, true)).toMatchObject({ playDisabled: true, syncDisabled: true });
  expect(spotifyState(track, "31", player, undefined, false)).toMatchObject({ playDisabled: false, syncDisabled: false });
  expect(spotifyState(track, "31", { ...player, userId: "31" }, undefined, false).syncDisabled).toBe(true);
  expect(spotifyState(track, "31", { ...player, available: false }, undefined, false)).toMatchObject({ missing: true, playDisabled: true });
});

test("a player requires a matching service, activity type, party and track ID", () => {
  expect(spotifySession(track)).toBe(true);
  for (const change of [{ type: 0 }, { name: "Game" }, { party: { id: "spotify:" } }, { party: { id: "other:31" } },
    { sync_id: "" }, { sync_id: "abcdef/../../track" }, { sync_id: "https://example.test/1" }]) {
    expect(spotifySession({ ...track, ...change })).toBe(false);
  }
  expect(spotifyArtwork({ ...track, assets: { large_image: "spotify:../../test" } })).toBeUndefined();
  expect(spotifyArtwork({ ...track, assets: { large_image: "spotify:abcdef" } })).toBe("https://i.scdn.co/image/abcdef");
});
