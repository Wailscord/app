import { Button, Heading, Popout, Text } from "@/components/common";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { channelPath, navigate } from "@/router";
import { useMember, useUser } from "@/stores";
import { useCanViewGuildSpace } from "@/stores/guildSpaceAccess";
import { displayName } from "@/utils/names";
import { leaderboardStanding, type LeaderboardData } from "./leaderboardStanding";
import "@/views/chat/message/headerBadges.css";

const content = "https://cdn.discordapp.com/assets/content/";
const pictures = {
  leader: "2babfb296a4477affb8d33a3373319a8d5032f7bbaa5c679f35aa3a879547499.png",
  winner: "e3ff12ce9ff6af64661e245a86c558e608cffbcb918af93a1114fe79804d7861.png",
  streak: "3a44b1a9c01ae23b5f8363cd164a8ca92a10d5170d80e89f2727b2a52a8a246e.png",
};
const picture = (kind: keyof typeof pictures) => proxied(content + pictures[kind]);

export function useLeaderboardStanding(guildId: string | null | undefined, userId: string) {
  const member = useMember(guildId, userId);
  const visible = useCanViewGuildSpace(guildId ?? "");
  return visible ? leaderboardStanding(member?.member_gaming_leaderboard_data as LeaderboardData | null | undefined) : undefined;
}

export function LeaderboardBadge({ guildId, userId }: { guildId: string; userId: string }) {
  const standing = useLeaderboardStanding(guildId, userId);
  const user = useUser(userId), member = useMember(guildId, userId);
  if (!standing) return null;
  const { kind, stat, title, detail } = standing;
  const label = detail ? `${title}. ${detail}` : title;
  return <Popout position="top" align="center" renderPopout={({ closePopout }) => <div className="headerBadgePopout" role="dialog"
    aria-label={t(kind === "leader" ? "HervnJ" : "LRh/OJ", { username: user ? displayName(user, member) : userId, statName: stat })}>
    <div className="headerBadgeInfo">
      <img src={picture(kind)} alt="" width={48} height={48} />
      <div><Heading variant="heading-sm/semibold">{title}</Heading>{detail && <Text variant="body-sm/normal" color="text-muted">{detail}</Text>}</div>
    </div>
    <Button size="small" variant="secondary" fullWidth onClick={() => { closePopout(); navigate(channelPath(guildId, "guild-space")); }}>{t("npZ6IB")}</Button>
  </div>}>
    <button type="button" className="roleIconBadge leaderboardBadge" aria-label={label}><img src={picture(kind)} alt="" width={16} height={16} /></button>
  </Popout>;
}
