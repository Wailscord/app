import type { ComponentType } from "react";
import type { Activity } from "@/discord/types";
import { t } from "@/i18n";
import { AppsIcon, GameControllerIcon, MusicIcon, TvIcon, type IconProps } from "@/icons";

export const ActivityType = { PLAYING: 0, STREAMING: 1, LISTENING: 2, WATCHING: 3, CUSTOM_STATUS: 4, COMPETING: 5, HANG_STATUS: 6 } as const;

const SPOTIFY_APP = "spotify:1";
const EMBEDDED_FLAG = 1 << 8;

export const isSpotify = (a: Activity) => a.type === ActivityType.LISTENING && (a.id === SPOTIFY_APP || a.name === "Spotify") && a.party?.id?.startsWith("spotify:") !== false;

const blank = (v: string | null | undefined) => (v == null || v === "" ? null : v);

export function activityText(a: Activity): { text: string | null; tooltip: string | null } {
  const name = blank(a.name);
  const details = blank(a.details);
  const state = blank(a.state);
  const main = a.type === ActivityType.STREAMING ? (details ?? name) : name;
  if (a.type === ActivityType.PLAYING && main != null) return { text: main, tooltip: t("lFApmz", { game: main }) };
  if (isSpotify(a) && state != null) {
    const artists = state.split("; ").join(", ");
    return { text: artists, tooltip: t("Vnuxue", { name: artists }) };
  }
  if (a.type === ActivityType.LISTENING && main != null) return { text: main, tooltip: t("Vnuxue", { name: main }) };
  if (a.type === ActivityType.WATCHING && main != null) return { text: main, tooltip: t("pW3Ip3", { name: main }) };
  if (a.type === ActivityType.COMPETING && main != null) return { text: main, tooltip: t("QQ2wVE", { name: main }) };
  if (a.type === ActivityType.STREAMING && main != null) return { text: main, tooltip: t("0wJXSh", { name: main }) };
  return { text: null, tooltip: null };
}

export function activityIcon(a: Activity): ComponentType<IconProps> | null {
  switch (a.type) {
    case ActivityType.PLAYING:
      return (a.flags ?? 0) & EMBEDDED_FLAG ? AppsIcon : GameControllerIcon;
    case ActivityType.COMPETING:
      return GameControllerIcon;
    case ActivityType.LISTENING:
      return MusicIcon;
    case ActivityType.WATCHING:
    case ActivityType.STREAMING:
      return TvIcon;
    default:
      return null;
  }
}

export function customStatusOf(activities: readonly Activity[]): Activity | null {
  const a = activities.find((x) => x.type === ActivityType.CUSTOM_STATUS);
  if (a == null) return null;
  return blank(a.state?.trim()) == null && a.emoji == null ? null : a;
}

export function displayActivities(activities: readonly Activity[], streamedGame?: string): Activity[] {
  const out: Activity[] = [];
  for (const a of activities) {
    if (a.type === ActivityType.CUSTOM_STATUS || a.type === ActivityType.HANG_STATUS || a.name === streamedGame) continue;
    const dup = out.some(
      (b) => (a.application_id != null && a.application_id === b.application_id) || (a.name != null && a.name === b.name),
    );
    if (!dup) out.push(a);
  }
  return out;
}

const streamURL = /^https?:\/\/(?:www\.)?(?:twitch\.tv\/.+|youtube\.com\/watch\?v=)/;
export const isStreaming = (activities: readonly Activity[]) => activities.some((a) =>
  a.type === ActivityType.STREAMING && a.url != null && streamURL.test(a.url));

export function streamedGameName(activities: readonly Activity[]) {
  return activities.find((a) => a.type === ActivityType.PLAYING && !((a.flags ?? 0) & EMBEDDED_FLAG))?.name;
}
