import { useLayoutEffect, useRef } from "react";
import { isActivityRecord } from "@/discord/embeddedActivities";
import type { MemberActivityEntry } from "@/discord/memberActivity";
import { spotifyEpisode } from "@/discord/spotify";
import type { Activity } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { api } from "@/stores/actions/messages";
import { codedLinkSession } from "@/stores/codedLinks";
import { getActivities } from "@/stores/presence";
import { isBlockedOrIgnored } from "@/stores/relationship";
import { snowflake } from "@/utils/snowflake";
import { spotifyLink } from "@/views/members/activity/ActivityMedia";

type Media = Extract<MemberActivityEntry, { content_type: 5 }>["extra"]["entries"][number]["media"];

export function useSpotifyResource(userId: string, activity: Activity | undefined, current: () => boolean, link: (href: string) => void, media?: Media) {
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => { pending.current?.abort(); pending.current = null; }, [userId, activity, media]);
  return (index?: number) => {
    const kind = index != null ? "artist" : activity && spotifyEpisode(activity) ? "show" : "album";
    const valid = () => current() && !isBlockedOrIgnored(userId) && (!activity || getActivities(userId).includes(activity));
    const target = (data: unknown) => isActivityRecord(data) ? spotifyLink(kind, index == null ? data.album_id : Array.isArray(data.artist_ids) && data.artist_ids[index]) : undefined;
    const href = target(activity?.metadata) ?? spotifyLink(kind, index == null ? media?.external_parent_id : media?.artists?.[index]?.external_id);
    if (href) return () => { if (valid()) link(href); };
    if (!activity) return;
    const sessionId = activity.session_id, appId = activity.application_id ?? "0";
    if (typeof sessionId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(sessionId) || appId !== "0" && !snowflake(appId) || !snowflake(userId)) return;
    return () => {
      if (pending.current || !valid()) return;
      const request = pending.current = new AbortController();
      const signal = AbortSignal.any([codedLinkSession(), request.signal]);
      void api<unknown>("GET", `/users/${userId}/sessions/${sessionId}/activities/${appId}/metadata`, undefined, undefined, undefined, signal).then(data => {
        if (signal.aborted || !valid()) return;
        const url = target(data);
        if (url) link(url);
        else showToast(t("RW4lJz"), { kind: "error" });
      }).catch(() => { if (!signal.aborted && valid()) showToast(t("RW4lJz"), { kind: "error" }); })
        .finally(() => { if (pending.current === request) pending.current = null; });
    };
  };
}
