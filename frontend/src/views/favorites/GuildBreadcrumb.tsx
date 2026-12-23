import { Clickable, Tooltip } from "@/components/common";
import { ChevronSmallRightIcon } from "@/icons";
import { channelPath, isFavoritesRoute, navigate, useRoute } from "@/router";
import { useGuild } from "@/stores";
import { guildIconURL } from "@/utils";
import { guildAcronym } from "@/views/guilds/ordering";
import "./favorites.css";

export function GuildBreadcrumb({ guildId, channelId }: { guildId?: string | null; channelId: string }) {
  const guild = useGuild(guildId);
  const favorites = isFavoritesRoute(useRoute());
  if (!favorites || !guild) return null;
  const icon = guildIconURL(guild, 40);
  return <Tooltip text={guild.name} position="bottom">
    <Clickable className="fav_breadcrumb" aria-label={guild.name} onClick={() => navigate(channelPath(guild.id, channelId), { exact: true })}>
      {icon ? <img src={icon} alt="" draggable={false} /> : <span className="fav_breadcrumbIcon" aria-hidden>{guildAcronym(guild.name)}</span>}
      <ChevronSmallRightIcon className="headerCaret" size="xs" />
    </Clickable>
  </Tooltip>;
}
