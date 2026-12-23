import { useMemo, type ReactNode } from "react";
import { Text, Tooltip } from "@/components/common";
import { canOpenGameProfile } from "@/discord/games";
import { getLocale, t } from "@/i18n";
import type { GuildProfile } from "@/stores/actions/guilds";
import { useGameRecord } from "@/stores/actions/statusGames";
import { useCurrentUser } from "@/stores/user";
import { dateFromId, snowflake } from "@/utils/snowflake";
import { gameAssetURL } from "@/views/gameProfile/media";
import { openGameProfile } from "@/views/gameProfile/open";
import { CommunityBadge, GuildArt, GuildCounts } from "./Community";
import { TagLabel } from "./ServerTag";
import { ProfileTraits } from "./ProfileTraits";
import "./serverProfile.css";

function ProfileGame({ id, close }: { id: string; close?: () => void }) {
  const game = useGameRecord(id);
  const viewer = useCurrentUser();
  if (!game || !viewer || !canOpenGameProfile(game, viewer.nsfw_allowed)) return null;
  const icon = gameAssetURL(id, game.media?.icon, 32);
  if (!icon) return null;
  return <Tooltip text={game.name}><button type="button" aria-label={game.name} onClick={() => { close?.(); openGameProfile(id, { game }); }}>
    <img alt="" src={icon} width={24} height={24} />
  </button></Tooltip>;
}

export function ProfileDetails({ guild, art, close, visit, collapsed, children }: {
  guild: GuildProfile; art?: ReactNode; close?: () => void; visit?: () => void; collapsed?: boolean; children?: ReactNode;
}) {
  const { id, traits, game_activity } = guild;
  const games = guild.game_application_ids?.filter(snowflake).sort((a, b) =>
    (game_activity?.[b]?.activity_score ?? 0) - (game_activity?.[a]?.activity_score ?? 0));
  const visibleTraits = useMemo(() => traits?.filter((trait) => trait.position >= 0 && trait.position < 5 && trait.label)
    .sort((a, b) => a.position - b.position), [traits]);
  const created = dateFromId(id).toLocaleDateString(getLocale(), { year: "numeric", month: "short" });
  return <>
    {art ?? <GuildArt guild={guild} />}
    <div className="discovery-profileDetails">
      <h3>
        {visit ? <button className="guildInviteName wc-focus-ring" type="button" onClick={visit}>{guild.name}</button> : guild.name}
        <CommunityBadge guild={guild} />
        {guild.tag && <TagLabel tag={{ id, tag: guild.tag, badge: guild.badge_hash }} size={16} />}
      </h3>
      <GuildCounts guild={guild} />
      <Text variant="body-sm/normal" color="text-subtle">{t("zb2Q56", { createdAtDate: created })}</Text>
      {guild.description && <Text variant="body-sm/normal" color="text-subtle">{guild.description}</Text>}
      {!!games?.length && <div className="discovery-profileGames" inert={collapsed}>{games.map((game) => <ProfileGame key={game} id={game} close={close} />)}</div>}
      {!!visibleTraits?.length && <ProfileTraits traits={visibleTraits} />}
      {children}
    </div>
  </>;
}
