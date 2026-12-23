import { Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { CheckmarkSmallIcon, FlowerStarIcon, HubIcon, PartnerBadgeIcon, StaffBadgeIcon } from "@/icons";
import type { DiscoverableGuild } from "@/stores/actions/guilds";
import { assetURL, guildBannerURL, guildDiscoverySplashURL, guildIconURL, guildSplashURL } from "@/utils/cdn";
import { getEffectiveTheme } from "@/views/settings/prefs";
import { guildAcronym } from "./ordering";
import "./community.css";

export function CommunityBadge({ guild }: { guild: DiscoverableGuild }) {
  const features = guild.features ?? [];
  const staff = features.includes("INTERNAL_EMPLOYEE_ONLY");
  const hub = features.includes("HUB");
  const verified = features.includes("VERIFIED");
  const partner = features.includes("PARTNERED");
  if (!staff && !hub && !verified && !partner) return null;
  const label = staff ? "lMrv96" : hub ? verified ? "NSYGX0" : "jjUTL+" : verified ? partner ? "TX+iFC" : "iCehw9" : "hfYfEE";
  return <Tooltip text={t(label)}><span className={`community-badge${verified ? " verified" : ""}`}>
    {hub ? <HubIcon size="xxs" /> : <><FlowerStarIcon width={16} height={16} />{staff ? <StaffBadgeIcon size="xxs" /> : verified ? <CheckmarkSmallIcon size="xxs" /> : <PartnerBadgeIcon width={10} height={10} />}</>}
  </span></Tooltip>;
}

export function GuildArt({ guild, fallback, discovery, header }: { guild: DiscoverableGuild; fallback?: boolean; discovery?: boolean | "support"; header?: string }) {
  const support = discovery === "support";
  const splash = guildDiscoverySplashURL(guild, support ? 192 * (globalThis.devicePixelRatio || 1) : 640);
  const cover = discovery
    ? splash ?? assetURL(!support && guild.features?.includes("HUB") ? "c47298d5d6eac3b2.svg" : getEffectiveTheme() === "light" ? "90bd7fcad4aab8ed.svg" : "b00e3f0a7090b61f.svg")
    : header ?? splash ?? guildBannerURL(guild) ?? guildSplashURL(guild, 640)
      ?? (fallback ? assetURL(getEffectiveTheme() === "light" ? "b00e3f0a7090b61f.svg" : "90bd7fcad4aab8ed.svg") : undefined);
  return <div className="community-art">
    {cover && <img className="community-cover" src={cover} alt="" loading="lazy" />}
    <div className="community-icon" aria-hidden>{guild.icon ? <img src={guildIconURL(guild, support ? 50 : 96)} alt="" /> : guildAcronym(guild.name)}</div>
  </div>;
}

export function GuildCounts({ guild }: { guild: DiscoverableGuild }) {
  const membersOnline = guild.approximate_presence_count ?? guild.presence_count;
  const count = guild.approximate_member_count ?? guild.member_count;
  return <div className="community-counts">
    {membersOnline != null && <div className="community-online">{t("LC+S+m", { membersOnline })}</div>}
    {count != null && <div>{t("zRl6XR", { count })}</div>}
  </div>;
}
