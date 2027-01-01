import { Clickable, Text } from "@/components/common";
import { t } from "@/i18n";
import { isJoinedGuild } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { guildIconURL } from "@/utils/cdn";
import { guildAcronym } from "@/views/guilds/ordering";
import { visitDiscoveredServer } from "@/views/guilds/visitDiscoveredServer";

interface Props {
  guild: { id: string; name: string; icon?: string; discoverable: boolean; online?: number };
  animate?: boolean;
  joinShown?: boolean;
  close(): void;
}

export function SourceGuildIdentity({ guild, animate = false, joinShown, close }: Props) {
  const joined = useAccess(() => isJoinedGuild(guild.id));
  const reachable = joined || guild.discoverable;
  const icon = reachable && guild.icon ? guildIconURL({ id: guild.id, icon: guild.icon }, 32, animate) : undefined;
  const face = icon ? <img src={icon} alt="" /> : <span aria-hidden="true">{guildAcronym(guild.name)}</span>;
  const name = <Text variant="heading-sm/semibold" lineClamp={1}>{guild.name}</Text>;
  const visit = () => { close(); visitDiscoveredServer(guild.id); };
  return <div className="sourceGuildIdentity">
    {reachable ? <Clickable className="sourceGuildIcon" aria-label={guild.name} onClick={visit}>{face}</Clickable> : face}
    <div>
      {reachable ? <Clickable onClick={visit}>{name}</Clickable> : name}
      {guild.discoverable && guild.online != null ? <div className="sourceGuildStatus">
        <Text tag="span" variant="body-xs/normal">{t("LC+S+m", { membersOnline: guild.online })}</Text>
        <span className="sourceGuildDot" aria-hidden="true" />
        {joined || joinShown ? <Text tag="span" variant="body-xs/normal">{t("inyJqO")}</Text>
          : <Clickable className="sourceGuildJoin" onClick={visit}><Text tag="span" variant="body-xs/normal" color="text-link">{t("riu2R5")}</Text></Clickable>}
      </div> : <Text variant="body-xs/normal">{t("H29mx4")}</Text>}
    </div>
  </div>;
}
