import { useId, type ComponentType } from "react";
import { Text, Tooltip } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { BoostGemIcon, CheckmarkSmallIcon, ExperimentalWebBadgeIcon, FlowerStarIcon, HomeIcon, PartnerBadgeIcon, StaffBadgeIcon, type IconProps } from "@/icons";
import { gate, joinMode, listed, manual } from "@/stores/actions/serverAccessPolicy";
import "./guildBadge.css";

export type BadgeGuild = Pick<Guild, "features" | "premium_tier" | "premium_subscription_count">;
interface Badge { icon?: ComponentType<IconProps>; color?: string; ink?: string; title: string; subtitle?: string; description?: string }

const levels = [undefined, "nzXtaS", "h33/uW", "BfF6ED"] as const;
const green = "var(--green-360)";

export function guildBadge({ features }: Pick<Guild, "features">): Badge | null {
  const has = (feature: string) => features.includes(feature);
  const community = has("COMMUNITY"), open = community && joinMode(features) === "discovery";
  const description = t(open ? "op2cJ6" : has(gate) && has(manual) ? "YwZfbt" : "TME4LJ");
  const title = t(open ? "SiZQ0N" : "K7iRig");
  const verified = has("VERIFIED"), partnered = has("PARTNERED");
  if (has("INTERNAL_EMPLOYEE_ONLY")) return { icon: StaffBadgeIcon, color: green, title: t("lMrv96"), subtitle: t("lMrv96"), description: t("lMrv96") };
  if (verified) return { icon: CheckmarkSmallIcon, color: green, title, subtitle: t(partnered ? "TX+iFC" : "iCehw9"), description };
  if (partnered) return { icon: PartnerBadgeIcon, color: "var(--brand-500)", title, subtitle: t("hfYfEE"), description };
  if (open && has(listed)) return { title: t("SiZQ0N"), description: t("op2cJ6") };
  return community ? { icon: HomeIcon, color: "var(--guild-badge-community)", ink: "var(--guild-badge-community-ink)", title, description } : null;
}

function BoostShape() {
  return <svg className="guildBadgeGem" width={18} height={18} viewBox="0 0 17 22" fill="white" aria-hidden>
    <path opacity=".55" d="M8.5 3.8 4.86 7.44v5.12L8.5 16.2l3.64-3.64V7.44L8.5 3.8Zm1.82 8L8.5 13.63l-1.82-1.82V8.19L8.5 6.37l1.82 1.82v3.61Z" />
    <path opacity=".8" d="M6.68 8.19v3.62l1.82 1.82 1.82-1.82V8.19L8.5 6.37 6.68 8.19Z" />
    <path d="M8.5 3.8v2.57l1.82 1.82 1.82-.75L8.5 3.8Z" />
  </svg>;
}

function BadgeDetails({ badge: { title, subtitle, description }, level, boosts }: { badge: Badge; level?: string; boosts: number }) {
  return <span className="guildBadgeTooltip">
    <span className="guildBadgeBody">
      <Text tag="span" variant="body-xs/semibold" color="interactive-text-active">{title}</Text>
      {subtitle && <Text tag="span" variant="body-xs/medium" color="text-muted">{subtitle}</Text>}
      {description && <Text tag="span" variant="body-xs/medium" color="text-muted">{description}</Text>}
    </span>
    {(level || boosts > 0) && <span className="guildBadgeBoosts">
      <span><BoostShape /><Text tag="span" variant="body-xs/semibold" color="text-overlay-light">{level ?? t("LcKgJd")}</Text></span>
      <span><Text tag="span" variant="body-xs/semibold" color="text-overlay-light">{tx("dR/SVH", { count: boosts })}</Text></span>
    </span>}
  </span>;
}

function BadgeArt({ badge: { icon: Icon, color, ink = "white" }, boosted, size }: { badge: Badge; boosted: boolean; size: number }) {
  const gradient = useId();
  if (!Icon) return <ExperimentalWebBadgeIcon size="custom" width={size} height={size} color="var(--badge-inverted-background)" secondaryColor="var(--badge-inverted-text)" />;
  const community = Icon === HomeIcon, premium = community && boosted;
  const inner = Math.floor(size * .75) - (community ? 2 : 0);
  return <>
    {premium && <svg className="guildBadgeGradient" aria-hidden><linearGradient id={gradient} gradientTransform="rotate(45)">
      <stop offset="0" stopColor="var(--premium-tier-2-purple)" /><stop offset="1" stopColor="var(--premium-tier-2-pink)" />
    </linearGradient></svg>}
    <FlowerStarIcon width={size} height={size} color={premium ? `url(#${gradient})` : color} />
    <Icon size="custom" width={inner} height={inner} color={premium ? "white" : ink} />
  </>;
}

export function GuildBadge({ guild, size = 16, onBoost }: { guild: BadgeGuild; size?: number; onBoost?: () => void }) {
  const id = useId();
  const badge = guildBadge(guild), boosts = guild.premium_subscription_count ?? 0, key = levels[guild.premium_tier ?? 0];
  const boosted = !!key || boosts > 0;
  if (!badge) return boosted ? <Tooltip position="bottom" labelChild={false} text={<><strong>{t(key ?? "c2wsn6")}</strong><br />{t("If4iTS", { subscriberCount: boosts })}</>}>
    <span className="guilds-guildBadge" role="img" aria-label={t(key ?? "c2wsn6")}><BoostGemIcon size="xs" color="var(--guild-boosting-pink)" /></span></Tooltip> : null;
  const details = <BadgeDetails badge={badge} level={key && t(key)} boosts={boosts} />;
  const shared = { className: "guilds-guildBadge", style: { width: size, height: size }, "aria-label": badge.subtitle ?? badge.title, "aria-describedby": id };
  const art = <BadgeArt badge={badge} boosted={boosted} size={size} />;
  return <><Tooltip text={details} position="bottom" tooltipClassName="guildBadgeLayer" labelChild={false}>
    {boosted && onBoost ? <button type="button" {...shared} onClick={(event) => { event.stopPropagation(); onBoost(); }}>{art}</button>
      : <span role="img" {...shared}>{art}</span>}
  </Tooltip><span id={id} hidden>{details}</span></>;
}
