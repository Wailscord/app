import type { Activity, Message } from "./types";

export const SPOTIFY = "spotify";
export const SYNC = 16, PLAY = 32;

export function spotifyParty(activity: Activity) {
  const id = activity.party?.id;
  if (activity.type === 2 && activity.name === "Spotify" && typeof id === "string" && id.startsWith("spotify:") && id.length > 8) return id;
}

export function spotifySession(activity: Activity) {
  return !!spotifyParty(activity) && typeof activity.sync_id === "string" && /^[a-zA-Z0-9]{22}$/.test(activity.sync_id);
}

export function spotifyHost(activity: Activity, account: string): activity is Activity & { sync_id: string; session_id?: string | null } {
  const embedded = 256;
  return spotifyParty(activity) === `spotify:${account}` && spotifySession(activity) && activity.application_id == null &&
    ((activity.flags ?? 0) & (SYNC | embedded)) === SYNC &&
    (activity.session_id == null || typeof activity.session_id === "string" && activity.session_id.length > 0);
}

export function spotifyInvite(message: Message) {
  const party = message.activity?.party_id;
  return message.activity?.type === 3 && typeof party === "string" && party.startsWith("spotify:") && party.length > 8 &&
    message.application == null && message.application_id == null && message.activity_instance == null;
}

export function spotifyEpisode({ metadata }: Activity) {
  return metadata != null && typeof metadata === "object" && "type" in metadata && metadata.type === "episode";
}

export function spotifyArtwork(activity: Activity) {
  const image = activity.assets?.large_image;
  if (typeof image === "string" && /^spotify:[a-zA-Z0-9]{1,128}$/.test(image)) return `https://i.scdn.co/image/${image.slice(8)}`;
}

export interface SpotifyPlayer { linked: boolean; available: boolean; trackId: string; userId: string; partyId: string }

export function spotifyState(activity: Activity, userId: string, player: SpotifyPlayer, own: Activity | undefined, self: boolean) {
  const sameTrack = (player.trackId || own?.sync_id) === activity.sync_id;
  const sameParty = player.userId === userId || !!own && !!spotifyParty(own) && own.party?.id === activity.party?.id;
  const missing = player.linked && !player.available;
  return { sameTrack, sameParty, missing, playDisabled: self || missing || sameTrack, syncDisabled: self || sameParty };
}
