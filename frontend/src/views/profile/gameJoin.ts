import { gameIsRestricted, type ApplicationRecord } from "@/discord/games";
import type { Activity, CurrentUser, User } from "@/discord/types";
import { snowflake } from "@/utils/snowflake";
import { partySize } from "@/views/chat/accessories/gameInvite";
import { ActivityType } from "@/views/members/activity";

const JOIN = 1 << 1, FRIENDS = 1 << 6, VOICE = 1 << 7, CONTEXTLESS = 1 << 9;
export const EMBEDDED = 1 << 8;
export const SUPPORTS_JOIN_URL = 1 << 11;
export const SUPPORTS_REMOTE_JOIN = 1 << 10;

export function desktopJoinable(activity: Activity) {
  const { flags = 0, platform, supported_platforms: supported } = activity;
  return activity.type === ActivityType.PLAYING && (flags & (JOIN | EMBEDDED)) === JOIN &&
    (platform == null || platform === "desktop" || Array.isArray(supported) && supported.includes("desktop"));
}

export function desktopParty(activity: Activity): activity is Activity & { application_id: string; session_id: string } {
  const id = activity.party?.id;
  return desktopJoinable(activity) && snowflake(activity.application_id) && typeof activity.name === "string" && !!activity.name &&
    typeof activity.session_id === "string" && !!activity.session_id && (id == null || typeof id === "string");
}

export function framePartyOpen(activity: Activity, access: Pick<PartyAccess, "friend" | "sharedVoice">) {
  const flags = activity.flags ?? 0, size = partySize(activity);
  return (flags & (EMBEDDED | CONTEXTLESS)) === (EMBEDDED | CONTEXTLESS) && hasRoom(size) &&
    !!(flags & FRIENDS && access.friend || flags & VOICE && access.sharedVoice);
}

export function hasRoom(size: ReturnType<typeof partySize>) {
  return !!size && (size[1] === 0 || size[0] < size[1]);
}

type PartyAccess = { friend: boolean; sharedVoice: boolean; own: readonly Activity[] };

export function profileGameAction(activity: Activity, app: ApplicationRecord, me: CurrentUser, host: User, access: PartyAccess) {
  const flags = activity.flags ?? 0;
  const id = activity.party?.id;
  if (!desktopParty(activity) || !snowflake(host.id) || me.id === host.id || host.bot || host.system ||
    app.id !== activity.application_id || app.embedded_surfaces?.length || gameIsRestricted(app, me.nsfw_allowed === true)) return;
  if (id && access.own.some((a) => a.application_id === app.id && a.party?.id === id)) return "joined";
  const size = partySize(activity);
  if (hasRoom(size) && (flags & FRIENDS && access.friend || flags & VOICE && access.sharedVoice)) return "join";
  return "ask";
}
