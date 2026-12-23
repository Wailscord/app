import { Heading, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { CheckmarkLargeIcon, XSmallIcon } from "@/icons";
import { t, type MessageKey } from "@/i18n";
import { useExperimentBucket } from "@/stores/experiments";
import "./tierTable.css";

export const boostTierLimits = [
  { boosts: 0, emoji: 50, stickers: 5, sounds: 8, framerate: 30, resolution: "720p", bitrate: 96, upload: 10, seats: 50 },
  { boosts: 2, emoji: 100, stickers: 15, sounds: 24, framerate: 60, resolution: "720p", bitrate: 128, upload: 10, seats: 50 },
  { boosts: 7, emoji: 150, stickers: 30, sounds: 36, framerate: 60, resolution: "1080p", bitrate: 256, upload: 50, seats: 150 },
  { boosts: 14, emoji: 250, stickers: 60, sounds: 48, framerate: 60, resolution: "1080p", bitrate: 384, upload: 100, seats: 300 },
] as const;
type Limits = typeof boostTierLimits[number];

function perkRows(advertised: string): [MessageKey, (limits: Limits, tier: number) => string | number | boolean][] {
  return [
    ["tIiwuj", ({ emoji }) => emoji],
    ["3iccet", ({ stickers }) => stickers],
    ["+smCv9", ({ sounds }) => sounds],
    ["SMYauD", ({ resolution, framerate }, tier) => t("zZ6Rdi", { resolution: tier >= 2 ? advertised : resolution, framerate })],
    ["/79IDj", ({ bitrate }) => t("w1gmLt", { bitrate })],
    ["R1U2xC", ({ upload }) => t("pIn7Af", { size: upload })],
    ["f6vfso", ({ seats }) => seats],
    ["qDqUME", (_, tier) => tier >= 1],
    ["uwqgbu", (_, tier) => tier >= 1],
    ["zxsDxc", (_, tier) => tier >= 2 && t(tier === 2 ? "2TNS3n" : "l+S46U")],
    ["bHa+Ee", (_, tier) => tier >= 2],
    ["QV6MZQ", (_, tier) => tier >= 3],
  ];
}
const levels = ["mx8j2m", "nzXtaS", "h33/uW", "BfF6ED"] as const;

export function BoostTierTable({ guild, hideHeading, hideTier0 }: { guild?: Guild; hideHeading?: boolean; hideTier0?: boolean }) {
  const advertised = useExperimentBucket("2026-04-server-boost-copy-1440p") === 1 ? "1440p" : "1080p";
  const tiers = boostTierLimits.map((limits, tier) => ({ limits, tier })).filter(({ tier }) => tier || !hideTier0);
  const current = guild?.premium_tier ?? 0;
  const recommended = guild ? current < 2 ? 2 : 3 : undefined;
  return <section className="boostTiers">
    {!hideHeading && <Heading variant="heading-xxl/semibold">{t("9GGb9k")}</Heading>}
    <div className="boostTiersScroll"><table>
      <thead><tr>
        <th scope="col"><Heading variant="heading-lg/semibold" color="text-default" level={3}>{t("F5MY0k")}</Heading></th>
        {tiers.map(({ limits, tier }) => <th key={tier} scope="col" data-recommended={tier === recommended || undefined}>
          {tier === recommended && <Text tag="span" className="boostTiersBadge" variant="body-xs/semibold" color="text-overlay-light">{t(current === 3 ? "d849Up" : "dZeX1z")}</Text>}
          <Heading variant="heading-lg/semibold" color="text-default" level={3}>{t(levels[tier])}</Heading>
          <Text variant="body-sm/medium" color="text-muted">{t("pob/cL", { subscriptions: limits.boosts })}</Text>
        </th>)}
      </tr></thead>
      <tbody>{perkRows(advertised).map(([label, read]) => <tr key={label}>
        <th scope="row"><Text variant="body-md/medium" color="text-muted">{t(label)}</Text></th>
        {tiers.map(({ limits, tier }) => {
          const value = read(limits, tier);
          return <td key={tier} data-recommended={tier === recommended || undefined}>{value === true ? <CheckmarkLargeIcon color="var(--icon-feedback-positive)" aria-label={t("p89ACt")} />
            : value === false ? <XSmallIcon color="var(--icon-muted)" aria-label={t("gm1Vej")} />
            : <Text variant={tier ? "body-md/semibold" : "body-md/medium"} color={tier ? "text-strong" : "text-muted"}>{value}</Text>}</td>;
        })}
      </tr>)}</tbody>
    </table></div>
  </section>;
}
