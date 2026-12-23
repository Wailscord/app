import { create } from "zustand";
import { AppService, NativeEvents, type SpotifyPlayerState } from "@/platform/native";
import { on } from "./dispatcher";
import { useLurkingStore } from "./lurking";
import { getCurrentUserId } from "./user";

const idle: SpotifyPlayerState = { linked: false, available: false, trackId: "", userId: "", partyId: "", autoPaused: 0 };
export const useSpotifyPlayer = create<SpotifyPlayerState & { dismissedPause: number }>(() => ({ ...idle, dismissedPause: 0 }));

let reads = 0;
async function read() {
  const account = getCurrentUserId(), current = ++reads;
  if (!account) return;
  const state = await AppService.spotifyState(account).catch(() => idle);
  if (current === reads && account === getCurrentUserId()) useSpotifyPlayer.setState(state);
}

export function watchSpotifyPlayer() {
  void read();
  const focus = () => void read();
  window.addEventListener("focus", focus);
  const stop = NativeEvents.onSpotify(focus);
  return () => { window.removeEventListener("focus", focus); stop(); };
}
on("LOGOUT", () => { reads++; useSpotifyPlayer.setState({ ...idle, dismissedPause: 0 }); });

export async function commandSpotify(user: string, track: string, listen: boolean) {
  const account = getCurrentUserId(), { connected, sessionId } = useLurkingStore.getState();
  if (!account || !connected || !sessionId) throw new DOMException("Not signed in", "AbortError");
  return AppService.spotifyCommand(account, sessionId, user, track, listen);
}

export function stopSpotify(automatic = false) {
  const account = getCurrentUserId();
  return account ? AppService.stopSpotify(account, automatic) : Promise.resolve();
}
