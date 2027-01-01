import { Text } from "@/components/common";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { useUser } from "@/stores/user";
import { userAvatarURL } from "@/utils";
import { badgeArt, badgeId, badgeTier, type DirectoryBadge } from "./directory";
import "./badgeComparison.css";

function monthsSince(date: Date, now: Date) {
  const months = (now.getUTCFullYear() - date.getUTCFullYear()) * 12 + now.getUTCMonth() - date.getUTCMonth();
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months + 1, 0)).getUTCDate();
  const anniversary = new Date(date);
  anniversary.setUTCDate(1);
  anniversary.setUTCMonth(date.getUTCMonth() + months);
  anniversary.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return now < anniversary ? months - 1 : months;
}

function tenure(obtained: string | null | undefined, now = new Date()) {
  const date = new Date(obtained ?? "");
  if (Number.isNaN(date.getTime())) return;
  const total = monthsSince(date, now), years = Math.floor(total / 12), months = total % 12;
  if (total < 0) return;
  return years && months ? t("X3Qd8c", { years, months }) : years ? t("PClsrw", { years }) : months ? t("kridzK", { months }) : t("0GsO43");
}

export function badgeMetric(badge: DirectoryBadge) {
  const id = badge.badge_id, stat = (unit: string) => badge.stats?.find((entry) => entry.unit === unit)?.value;
  if (id === badgeId.nitro || id === badgeId.booster) return tenure(badge.obtained_at);
  if (id === badgeId.gameVariety) {
    const count = stat("games");
    return count == null ? undefined : t("r/EUap", { count });
  }
  if (id === badgeId.streaming || id === badgeId.gameTime) {
    const hours = stat("hours");
    return hours == null ? undefined : t("xCjYxK", { hours });
  }
  return badge.info_label || undefined;
}

export const comparable = (badge: DirectoryBadge, mine: DirectoryBadge | undefined): mine is DirectoryBadge =>
  !!mine?.owned && badge.owned && !!badgeTier(mine, mine.current_tier) && !!badgeTier(badge, badge.current_tier) && !!badgeMetric(badge) && !!badgeMetric(mine);

function Side({ badge, userId, name, open }: { badge: DirectoryBadge; userId: string; name: string; open?(): void }) {
  const user = useUser(userId), tier = badgeTier(badge, badge.current_tier);
  const art = badgeArt(tier?.simple_icon_url, tier?.complex_icon_static_url, badge.simple_icon_url, badge.complex_icon_static_url);
  const owner = <>{user && <img src={userAvatarURL(user, false, 32)} alt="" />}<Text tag="span" variant="body-xs/medium" color="text-subtle" lineClamp={1}>{name}</Text></>;
  return <div>
    {art && <img src={proxied(art)} alt="" draggable={false} />}
    <Text variant="body-xs/semibold" lineClamp={2} className="abd-metric">{badgeMetric(badge)}</Text>
    {open ? <button type="button" className="abd-side wc-focus-ring" aria-label={`${t("LuZzxn")}: ${t("msyp90")}`} onClick={open}>{owner}</button> : <div className="abd-side">{owner}</div>}
  </div>;
}

export function BadgeComparison({ badge, mine, viewer, owner, name, openMine }: {
  badge: DirectoryBadge; mine: DirectoryBadge; viewer: string; owner: string; name: string; openMine(): void;
}) {
  return <div className="abd-comparison">
    <Side badge={mine} userId={viewer} name={t("LuZzxn")} open={openMine} />
    <Side badge={badge} userId={owner} name={name} />
  </div>;
}
