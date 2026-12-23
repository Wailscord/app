import type { SpotifyPlayerState } from "../native";
import { emit } from "./emitter";

const mode = new URLSearchParams(globalThis.location?.search).get("spotify");
let player: SpotifyPlayerState = { linked: true, available: true, trackId: "", userId: "", partyId: "", autoPaused: mode === "paused" ? 1 : 0 };

function update(change: Partial<SpotifyPlayerState>) {
  player = { ...player, ...change };
  emit("app:spotify", null);
}
export const spotifyPlayer = () => player;
export function commandSpotifyPlayer(user: string, trackId: string, listen: boolean) {
  if (listen && mode === "premium") return "premium";
  update(listen ? { trackId, userId: user, partyId: `spotify:${user}` } : { trackId, userId: "", partyId: "" });
  return "";
}
export const stopSpotifyPlayer = (automatic: boolean) => update(automatic ? { trackId: "", autoPaused: Date.now() } : { trackId: "", userId: "", partyId: "" });
