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

export function GuildBadge({ guild }: { guild: BadgeGuild }) {
  const id = useId();
  const badge = guildBadge(guild), boosts = guild.premium_subscription_count ?? 0, level = levels[guild.premium_tier ?? 0];
  if (!badge) return level || boosts ? <Tooltip labelChild={false} text={<><strong>{t(level ?? "c2wsn6")}</strong><br />{t("If4iTS", { subscriberCount: boosts })}</>}>
    <span className="guilds-guildBadge" role="img" aria-label={t(level ?? "c2wsn6")}><BoostGemIcon size="xs" color="var(--guild-boosting-pink)" /></span></Tooltip> : null;
  const { icon: Icon, color, ink = "white", title, subtitle, description } = badge;
  const details = <span className="guildBadgeTooltip">
    <Text tag="span" variant="body-xs/semibold" color="interactive-text-active">{title}</Text>
    {subtitle && <Text tag="span" variant="body-xs/medium" color="text-muted">{subtitle}</Text>}
    {description && <Text tag="span" variant="body-xs/medium" color="text-muted">{description}</Text>}
    {(level || boosts > 0) && <span className="guildBadgeBoosts">{level && <Text tag="span" variant="body-xs/semibold" color="text-overlay-light"><BoostGemIcon size="xxs" />{t(level)}</Text>}
      <Text tag="span" variant="body-xs/semibold" color="text-overlay-light">{tx("dR/SVH", { count: boosts })}</Text></span>}
  </span>;
  return <><Tooltip text={details} labelChild={false}>
    <span className="guilds-guildBadge" role="img" aria-label={subtitle ?? title} aria-describedby={id}>
      {Icon ? <><FlowerStarIcon width={16} height={16} color={color} /><Icon size="custom" width={Icon === HomeIcon ? 9 : 12} height={Icon === HomeIcon ? 9 : 12} color={ink} /></>
        : <ExperimentalWebBadgeIcon size="custom" width={16} height={16} />}
    </span>
  </Tooltip><span id={id} hidden>{details}</span></>;
}
