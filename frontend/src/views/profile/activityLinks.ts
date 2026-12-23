import { Browser } from "@wailsio/runtime";
import { isActivityRecord } from "@/discord/embeddedActivities";
import type { Activity } from "@/discord/types";
import { isMock } from "@/platform/native";
import { api } from "@/stores/actions/messages";
import { useChannelStore } from "@/stores/channel";
import { useLurkingStore } from "@/stores/lurking";
import { getActivities, getStatus, usePresenceStore } from "@/stores/presence";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { useVoiceStateStore } from "@/stores/voiceState";
import { snowflake } from "@/utils/snowflake";
import { confirmActivityLink } from "@/views/links/ConfirmExternalLink";
import { ActivityType } from "@/views/members/activity";
import { useStreamerMode } from "@/views/settings/streamerMode";

const resolved = new WeakMap<Activity, { userId: string; generation: number; owner: object; urls: unknown[] }>();

export async function openActivityButton(activity: Activity, userId: string, index: number, current?: () => boolean): Promise<void> {
  const account = getCurrentUserId();
  const owner = useUserStore.getState().authSession;
  const { generation, sessionId } = useLurkingStore.getState();
  const label = activity.buttons?.[index];
  if (!owner || !sessionId || !account || !snowflake(userId) || account === userId || !Number.isInteger(index) || index < 0 || index > 1 ||
    typeof label !== "string" || !label.trim() || document.hidden) return;

  const review = new AbortController();
  const check = () => {
    const live = useLurkingStore.getState();
    const status = getStatus(userId);
    if (!live.connected || live.generation !== generation || live.sessionId !== sessionId || getCurrentUserId() !== account ||
      useUserStore.getState().authSession !== owner || status === "offline" || status === "invisible" || isBlockedOrIgnored(userId) ||
      !getActivities(userId).includes(activity) || activity.buttons?.[index] !== label || document.hidden || current?.() === false) review.abort();
  };
  check();
  if (review.signal.aborted) return;
  const stopPresence = usePresenceStore.subscribe(check), stopRelationship = useRelationshipStore.subscribe(check);
  const stopLogin = useUserStore.subscribe(check), stopGateway = useLurkingStore.subscribe(check);
  const stopSource = current && [useChannelStore.subscribe(check), useVoiceStateStore.subscribe(check), useStreamerMode.subscribe(check)];
  document.addEventListener("visibilitychange", check);
  try {
    const { metadata, session_id: session, application_id: app } = activity;
    let urls: unknown;
    if (isActivityRecord(metadata) && Object.keys(metadata).length > 0) {
      urls = metadata.button_urls;
    } else {
      const cached = resolved.get(activity);
      if (cached?.userId === userId && cached.generation === generation && cached.owner === owner) urls = cached.urls;
      else {
        if (typeof session !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(session) ||
          !(snowflake(app) || app == null && activity.type === ActivityType.LISTENING)) return;
        const data = await api<unknown>("GET", `/users/${userId}/sessions/${session}/activities/${app ?? 0}/metadata`, undefined, undefined, undefined, review.signal);
        check();
        if (review.signal.aborted || !isActivityRecord(data)) return;
        urls = data.button_urls;
        if (Array.isArray(urls)) resolved.set(activity, { userId, generation, owner, urls });
      }
    }
    if (!Array.isArray(urls) || typeof urls[index] !== "string") return;
    const href = await confirmActivityLink(urls[index], account, review.signal);
    check();
    if (!href || review.signal.aborted) return;
    if (isMock) window.open(href, "_blank", "noopener,noreferrer");
    else await Browser.OpenURL(href);
  } finally {
    document.removeEventListener("visibilitychange", check);
    stopGateway(); stopLogin(); stopRelationship(); stopPresence();
    stopSource?.forEach(stop => stop());
  }
}
