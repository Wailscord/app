import type { ReactNode } from "react";
import { Checkbox, Heading, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx, useLocale } from "@/i18n";
import { dateFormatter } from "@/i18n/format";
import { CircleErrorIcon, CircleXIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import type { DiscoveryChecklist } from "@/stores/actions/guildDiscovery";
import { getChannel } from "@/stores/channel";
import { channelBarrier, useAccess } from "@/stores/channelAccess";
import { assetURL, timestampFromId } from "@/utils";
import { DiscoveryHealth } from "./DiscoveryHealth";
import "./discoveryRequirements.css";

interface Props { guild: Guild; data: DiscoveryChecklist; onSafety: () => void; header?: ReactNode }

function Requirement({ title, checked, children }: { title: string; checked: boolean | null; children?: ReactNode }) {
  return <li className="guildDiscoveryCheck">
    {checked ? <Checkbox checked displayOnly /> : checked == null ? <CircleErrorIcon size="custom" width={20} height={20} color="var(--yellow-300)" />
      : <CircleXIcon size="custom" width={20} height={20} color="var(--red-400)" />}
    <div><Heading variant="heading-sm/semibold" level={3}>{title}</Heading>
      {children && <Text variant="body-sm/normal" color="text-muted" className="guildDiscoveryExplanation">{children}</Text>}
    </div>
  </li>;
}

function ChannelFinding({ id, guildId, terms }: { id: string; guildId: string; terms: string[] }) {
  const name = useAccess(() => {
    const channel = getChannel(id);
    return channel && channel.guild_id === guildId && !channelBarrier(channel, guildId) ? channel.name : null;
  });
  return name && Array.isArray(terms) ? <div className="guildDiscoveryFinding">#{name}: {terms.join(", ")}</div> : null;
}

function ContentChecks({ data }: Pick<Props, "data">) {
  const flags = data.nsfw_properties;
  if (!flags || !Object.keys(flags).length) return <Requirement title={t("AUUV/x")} checked>{t("wikb1q")}</Requirement>;
  const emphasize = (text: ReactNode, key: string) => <span className="guildDiscoveryCritical" key={key}>{text}</span>;
  return <Requirement title={t("jURyO+")} checked={false}>
    {(flags.channels != null || flags.channels_banned_keywords) && <div>{tx("T+DQYY", { channelHook: emphasize })}</div>}
    {Object.entries(flags.channels_banned_keywords ?? {}).map(([id, terms]) => <ChannelFinding key={id} id={id} guildId={data.guild_id} terms={terms} />)}
    {flags.name != null && <div>{tx("KVD8E3", { nameHook: emphasize })}</div>}
    {flags.description != null && <div>{tx("/W9Kel", { descriptionHook: emphasize })}</div>}
    {(flags.icon != null || flags.discovery_splash != null || flags.invite_splash != null || flags.banner != null) && <div>{t("WVKQ6q")}</div>}
  </Requirement>;
}

function DiscoveryStatus({ data, guild, header }: Pick<Props, "guild" | "data" | "header">) {
  const listed = guild.features.includes("DISCOVERABLE");
  const grace = listed && data.sufficient_without_grace_period && data.grace_period_end_date && Date.parse(data.grace_period_end_date) > Date.now();
  const eligible = guild.features.includes("VERIFIED") || data.sufficient || grace;
  const highlight = (text: ReactNode, key: string) => <span className="guildDiscoveryCritical" key={key}>{text}</span>;
  return <div className="guildDiscoveryStatus">
    <img alt="" width={40} height={40} src={assetURL(eligible ? "eaee201e4840b582.svg" : "47fa1a531cbfd55c.svg")} />
    {header ?? <div><Heading variant={listed && !eligible ? "heading-md/semibold" : "heading-sm/semibold"}>{eligible ? t("XAgDUx") : listed ? tx("n1LDQM", { removedHook: highlight })
      : tx("+6Hylv", { doesNotHook: highlight })}</Heading>
      {listed && !eligible && <Text color="text-subtle" variant="body-sm/medium">{t("Qgaw3d")}</Text>}
    </div>}
  </div>;
}

export function DiscoveryRequirements({ guild, data, onSafety, header }: Props) {
  const locale = useLocale();
  const minMembers = (data.minimum_size ?? 1000).toLocaleString(locale);
  const days = data.minimum_age ?? 0;
  const minimumGuildAge = Math.ceil(days / 7);
  const deadline = new Date(timestampFromId(guild.id));
  deadline.setDate(deadline.getDate() + days);
  const partnered = guild.features.includes("PARTNERED");
  return <section className="guildDiscoveryRequirements">
    <DiscoveryStatus guild={guild} data={data} header={header} />
    {!(header && data.sufficient) && <ul>
      <Requirement title={t(data.safe_environment ? "yvk9py" : "IY/UT/")} checked={data.safe_environment}>
        {data.safe_environment ? t("hSLSM6") : tx("odsGgy", {
          termsURL: "https://discord.com/terms", guidelinesURL: "https://support.discord.com/hc/articles/360035969312",
          $link: (children, key, href) => <a key={key} {...contentLink(href)}>{children}</a>,
        })}
      </Requirement>
      <Requirement title={t(data.size ? "NYovA2" : "wvJwYs", { minMembers })} checked={data.size}>
        {!data.size && t(partnered ? "WH+1Yz" : "a4MYDO", { minMembers })}
      </Requirement>
      <Requirement title={t(data.age ? "PtxOCK" : "JPF5IL")} checked={data.age}>
        {data.age ? t("VT0bQJ", { minimumGuildAge }) : t("jYwM1Y", {
          minimumGuildAge, passDate: dateFormatter(locale, "discovery-age", { dateStyle: "long" }).format(deadline),
        })}
      </Requirement>
      <Requirement checked={data.health_score_pending ? null : data.healthy} title={t(data.health_score_pending ? "G77ud0" : data.healthy ? "95nW0H" : "+GHxPy")}>
        <DiscoveryHealth data={data} />
      </Requirement>
      <ContentChecks data={data} />
      <Requirement checked={data.protected} title={t(data.protected ? "lSXnL9" : "awA3Pb")}>
        {data.protected ? t("QbBJ7R") : tx("kBXInb", { onClick: "safety", $link: (children, key) =>
          <button type="button" className="guildSafetyLink wc-focus-ring" key={key} onClick={onSafety}>{children}</button> })}
      </Requirement>
    </ul>}
  </section>;
}
