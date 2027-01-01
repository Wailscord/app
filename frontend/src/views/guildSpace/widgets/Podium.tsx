import { useId } from "react";
import { Avatar, Text } from "@/components/common";
import { t } from "@/i18n";
import { DenyIcon, EyeSlashIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { isBlocked, isBlockedOrIgnored, useMember, useRelationshipStore, useUser } from "@/stores";
import { displayName, userAvatarURL } from "@/utils";
import { openUserProfileModal } from "@/views/profile";
import { RankMedal } from "./gameViews";
import type { LeaderboardEntry } from "./model";

const PILLAR = "M0 4C0 1.79 1.79 0 4 0H92C94.21 0 96 1.79 96 4V126.29C96 127.73 95.23 129.05 93.98 129.76L49.98 154.87C48.75 155.57 47.25 155.57 46.02 154.87L2.02 129.76C.77 129.05 0 127.73 0 126.29V4Z";
const WINNER = "M0 4C0 1.79 1.79 0 4 0H116C118.21 0 120 1.79 120 4V155.4C120 156.92 119.15 158.3 117.8 158.98L61.8 187.1C60.67 187.67 59.33 187.67 58.2 187.1L2.2 158.98C.85 158.3 0 156.92 0 155.4V4Z";
const PLACES = [
  { width: 120, height: 188, path: WINNER, tint: "#FFB06F", border: ["#E3C784", "#846416", "#D0B679"], ring: "607118ac1eb0343b" },
  { width: 96, height: 155.4, path: PILLAR, tint: "#8993FA", border: ["#D7E7F1", "#5884A0", "#D7E7F1"], ring: "cec3154aa136b491" },
  { width: 96, height: 155.4, path: PILLAR, tint: "#FF6831", border: ["#FFB97B", "#A96830", "#FFB97B"], ring: "2e0f6ee6b4671439" },
];

function PillarShape({ rank }: { rank: number }) {
  const id = useId();
  const { width, height, path, tint, border } = PLACES[rank - 1];
  return <svg className="hubPillarShape" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden>
    <defs>
      <radialGradient id={`${id}tint`} cx=".5" cy="0" r="1"><stop stopColor={tint} /><stop offset="1" stopColor={tint} stopOpacity="0" /></radialGradient>
      <linearGradient id={`${id}border`} x1=".06" y1="0" x2=".4" y2="1">{border.map((color, index) => <stop key={index} offset={index / 2} stopColor={color} />)}</linearGradient>
      <clipPath id={`${id}clip`}><path d={path} /></clipPath>
    </defs>
    <path d={path} fill="var(--background-surface-high)" />
    <path d={path} fill={`url(#${id}tint)`} fillOpacity=".25" stroke={`url(#${id}border)`} strokeWidth="2" clipPath={`url(#${id}clip)`} />
  </svg>;
}

function Pillar({ guildId, entry, metric, games }: { guildId: string; entry: LeaderboardEntry; metric: string; games: string }) {
  const user = useUser(entry.user_id);
  const member = useMember(guildId, entry.user_id);
  useRelationshipStore((state) => state.v);
  const hidden = isBlockedOrIgnored(entry.user_id), blocked = isBlocked(entry.user_id);
  const HiddenIcon = blocked ? DenyIcon : EyeSlashIcon;
  return <div className={`hubPillar place${entry.rank}`} role="listitem">
    <button type="button" disabled={!user || hidden} onClick={() => openUserProfileModal(entry.user_id, guildId, "activity")}>
      <PillarShape rank={entry.rank} />
      <span className="hubPillarAvatar">
        {hidden ? <span className="hubRedacted"><HiddenIcon size={entry.rank === 1 ? "md" : "sm"} /></span> : <Avatar size={entry.rank === 1 ? 72 : 40} src={user ? userAvatarURL(user, false, 128) : undefined} aria-hidden />}
        <img src={proxied(`https://discord.com/assets/${PLACES[entry.rank - 1].ring}.svg`)} alt="" />
      </span>
      <span className="hubPillarText">
        <Text tag="span" variant="body-sm/semibold" color={hidden ? "text-subtle" : "text-default"} lineClamp={1}>{hidden ? t(blocked ? "I3YOjC" : "CfMzwe") : displayName(user, member)}</Text>
        <Text tag="span" variant="body-xs/medium" color="text-default" lineClamp={1} title={games}>{metric}</Text>
      </span>
      <RankMedal rank={entry.rank} className="hubMedal" />
    </button>
  </div>;
}

export function Podium({ guildId, entries, metric, games }: { guildId: string; entries: LeaderboardEntry[]; metric: (entry: LeaderboardEntry) => string; games: (entry: LeaderboardEntry) => string }) {
  return <div className="hubPodium" role="list" aria-label={t("wKXLfQ")}>
    <img className="hubPodiumArt" src={proxied("https://discord.com/assets/df4c2af7174fe116.png")} alt="" />
    {entries.map((entry) => <Pillar key={entry.user_id} guildId={guildId} entry={entry} metric={metric(entry)} games={games(entry)} />)}
  </div>;
}
