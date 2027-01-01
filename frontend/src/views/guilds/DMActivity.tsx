import { useEffect, useState, type ReactNode } from "react";
import { cx } from "@/components/common";
import type { Activity, User, VoiceState } from "@/discord/types";
import { getChannel, getDiscoverableVoiceState, isListedConversation, isVoiceChannel, useActivities, useVoiceStateStore } from "@/stores";
import { channelBarrier, useAccess } from "@/stores/channelAccess";
import { useExperimentBucket } from "@/stores/experiments";
import { snowflake, timestampFromId } from "@/utils/snowflake";
import { useLiveVoice } from "@/views/audio/liveVoice";
import { ActivityStatus } from "@/views/members/ActivityStatus";
import { voiceDuration } from "./VoiceStatus";

type Peer = { user: User; animate: boolean; large?: boolean; fallback?: ReactNode };

export function VisibleVoice({ user, animate, large, fallback, state, activities: given, quest }: Peer & { state: VoiceState; activities?: readonly Activity[]; quest?: boolean }) {
  const channel = useAccess(() => {
    const c = getChannel(state.channel_id);
    if (!c || (c.guild_id ?? null) !== (state.guild_id ?? null)) return;
    if (c.guild_id ? !isVoiceChannel(c) : !isListedConversation(c)) return;
    if (!channelBarrier(c, c.guild_id ?? null)) return c;
  });
  const own = useActivities(user.id);
  const activities = given ?? own;
  const grouped = useExperimentBucket("2026-11-voice-activity-status-group") === 1;
  return <ActivityStatus activities={activities} userId={user.id} bot={user.bot} animateEmoji={animate} large={large} fallback={fallback} quest={quest}
    voice={channel && { channel, streaming: !!state.self_stream, grouped }} />;
}

export function DMActivity({ user, animate, large, fallback }: Peer) {
  const state = useVoiceStateStore(() => getDiscoverableVoiceState(user.id));
  const activities = useActivities(user.id);
  if (state) return <VisibleVoice user={user} animate={animate} large={large} fallback={fallback} state={state} />;
  return activities.length ? <ActivityStatus activities={activities} userId={user.id} bot={user.bot} animateEmoji={animate} large={large} fallback={fallback} /> : fallback;
}

function Timer({ start, plated }: { start: number; plated: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const elapsed = Math.max(0, Math.floor((now - start) / 1000));
  const hours = Math.floor(elapsed / 3600);
  const minutes = Math.floor((elapsed % 3600) / 60);
  return <span className={cx("dm_callDuration body-xs/normal", plated && "dm_callDurationPlated")} role="timer" aria-label={voiceDuration(start / 1000, now)}>
    {hours ? `${hours}:${String(minutes).padStart(2, "0")}` : minutes}:{String(elapsed % 60).padStart(2, "0")}
  </span>;
}

export function DMCallDuration({ channelId, messageId, plated }: { channelId: string; messageId: string; plated: boolean }) {
  const connected = useLiveVoice((s) => s.call?.channelId === channelId);
  const enabled = useExperimentBucket("2026-10-gdm-duration-timer") === 1;
  if (!connected || !enabled || !snowflake(messageId)) return null;
  return <Timer key={messageId} start={timestampFromId(messageId)} plated={plated} />;
}
