import { useEffect } from "react";
import { Anchor, Text } from "@/components/common";
import type { User } from "@/discord/types";
import { getLocale, t, tx } from "@/i18n";
import { loadRecentActivity, recentEntries, useRecentActivity } from "@/stores/recentActivity";
import { useActivities, useStatus } from "@/stores/presence";
import { displayActivities } from "@/views/members/activity";
import { ActivityCards } from "../activities";
import { BodySection } from "../BodySection";
import { StreamCard, useVoicePresence, VoiceCard } from "../VoiceCard";
import { ActivityMenu } from "./ActivityMenu";
import { NoActivity, NoOwnActivity } from "./EmptyTab";
import { RecentCard } from "./RecentCard";
import "./activity.css";

const help = () => `https://support.discord.com/hc/${getLocale().toLowerCase()}/articles/7931156448919`;

function Loading() {
  return <div className="pa-cards" aria-busy="true">{Array.from({ length: 8 }, (_, index) =>
    <div key={index} className="pa-loading" aria-hidden><span /><span /></div>)}</div>;
}

interface Props { user: User; name: string; self: boolean; hidden: boolean; onClose(): void }

export function ActivityTab({ user, name, self, hidden, onClose }: Props) {
  const { entries, loading } = useRecentActivity(user.id);
  const activities = displayActivities(useActivities(user.id));
  const offline = ["offline", "invisible"].includes(useStatus(user.id));
  const { stream, voice } = useVoicePresence(user.id);
  const card = { userId: user.id, surface: "modal" as const, onClose, menu: <ActivityMenu user={user} onClose={onClose} /> };
  const live = offline ? [] : activities, past = hidden ? [] : recentEntries(entries, activities, Date.now());
  const found = past.length > 0, now = live.length > 0 || !!stream || !!voice;
  useEffect(() => { void loadRecentActivity(user.id).catch(() => undefined); }, [user.id]);
  if (!now && !found) return loading ? <Loading /> : self ? <NoOwnActivity onClose={onClose} /> : <NoActivity user={user} name={name} onClose={onClose} />;
  return <div className="pa-tab">
    {now && <BodySection title={t("J6STd9")} surface="modal"><ul className="pa-cards">
      {stream && <li><StreamCard {...card} channel={stream.channel} stream={stream.voice} /></li>}
      {live.length > 0 && <li className="pa-cards"><ActivityCards activities={live} user={user} surface="modal" hidden={hidden} onClose={onClose} /></li>}
      {voice && <li><VoiceCard {...card} channel={voice} /></li>}
    </ul></BodySection>}
    {found && <BodySection title={t("jzgEoL")} surface="modal">
      {self && <Text variant="body-sm/normal" color="text-subtle">{tx("4bk9Ak", {
        learnMoreHook: (text, key) => <Anchor key={key} href={help()}>{text}</Anchor>,
      })}</Text>}
      <ul className="pa-cards">{past.map((entry) => <li key={entry.id}><RecentCard userId={user.id} entry={entry} onClose={onClose}
        menu={<ActivityMenu user={user} entry={entry} onClose={onClose} />} /></li>)}</ul>
    </BodySection>}
  </div>;
}
