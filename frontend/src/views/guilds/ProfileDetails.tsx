import { useMemo, useRef, type ReactNode } from "react";
import { Heading, Text, Tooltip, cx } from "@/components/common";
import { useClipped } from "@/components/common/useClipped";
import { canOpenGameProfile, type GameRecord } from "@/discord/games";
import { getLocale, t } from "@/i18n";
import { FireIcon } from "@/icons";
import type { GuildProfile } from "@/stores/actions/guilds";
import { getCachedGame, useGameRecords } from "@/stores/actions/statusGames";
import { useGuild } from "@/stores/guild";
import { useCurrentUser } from "@/stores/user";
import { guildDiscoverySplashURL, guildIconURL } from "@/utils/cdn";
import { openBoostPerks } from "@/views/guildSpace/boosts/BoostPerks";
import { rgbHex } from "@/utils/profileColors";
import { dateFromId, snowflake } from "@/utils/snowflake";
import { gameAssetURL } from "@/views/gameProfile/media";
import { openGameProfile } from "@/views/gameProfile/open";
import { useAvatarPalette } from "@/views/profile/useAvatarPalette";
import { CommunityBadge, GuildCounts } from "./Community";
import { GuildBadge } from "./GuildBadge";
import { guildAcronym } from "./ordering";
import { TagLabel } from "./ServerTag";
import { ProfileTraits } from "./ProfileTraits";
import "./community.css";
import "./serverProfile.css";

const SHOWN_GAMES = 5;
const HIGH_ACTIVITY = 2;

interface ProfileGame { id: string; game: GameRecord; icon: string; busy: boolean }

function ProfileArt({ guild }: { guild: GuildProfile }) {
  const icon = guildIconURL(guild, 64);
  const [primary] = useAvatarPalette(icon);
  const banner = guild.features?.includes("DISCOVERABLE") && guildDiscoverySplashURL(guild, 512 * (globalThis.devicePixelRatio || 1));
  return <div className="community-art" style={{ color: guild.brand_color_primary || (icon && rgbHex(primary)) || undefined }}>
    {banner && <img className="community-cover" src={banner} alt="" />}
    <div className="community-icon" aria-hidden>{icon ? <img src={icon} alt="" /> : guildAcronym(guild.name)}</div>
  </div>;
}

function useProfileGames({ game_application_ids, game_activity }: GuildProfile) {
  const ids = useMemo(() => game_application_ids?.filter(snowflake).sort((a, b) =>
    (game_activity?.[b]?.activity_score ?? 0) - (game_activity?.[a]?.activity_score ?? 0)) ?? [], [game_application_ids, game_activity]);
  useGameRecords(ids);
  return ids.flatMap((id): ProfileGame[] => {
    const game = getCachedGame(id);
    const icon = game && gameAssetURL(id, game.media?.icon, 32);
    return icon ? [{ id, game, icon, busy: game_activity?.[id]?.activity_level === HIGH_ACTIVITY }] : [];
  });
}

function GameIcon({ id, game, icon, busy, named, close }: ProfileGame & { named?: boolean; close?: () => void }) {
  const viewer = useCurrentUser();
  const content = <>
    <img alt="" src={icon} />
    {busy && <span className="discovery-profileGameBusy"><FireIcon size="custom" width={10} height={10} color="var(--orange-330)" /></span>}
  </>;
  const entry = viewer && canOpenGameProfile(game, viewer.nsfw_allowed)
    ? <button type="button" className="discovery-profileGame" aria-label={game.name} onClick={() => { close?.(); openGameProfile(id, { game }); }}>{content}</button>
    : <span className="discovery-profileGame" role="img" aria-label={game.name}>{content}</span>;
  return named ? entry : <Tooltip text={game.name} position="bottom">{entry}</Tooltip>;
}

function MoreGames({ games }: { games: ProfileGame[] }) {
  return <Tooltip position="bottom" labelChild={false} text={<span className="discovery-profileMoreGames">{games.map(({ id, game, icon }) =>
    <span key={id}><img alt="" src={icon} /><Text tag="span" variant="body-xs/medium" color="interactive-text-active">{game.name}</Text></span>)}</span>}>
    <span className="discovery-profileGame discovery-profileGameMore" tabIndex={0} role="img" aria-label={games.map(({ game }) => game.name).join(", ")}>
      <img alt="" src={games[0].icon} />
      <Text tag="span" variant="body-xs/normal" color="text-overlay-light">+{games.length}</Text>
    </span>
  </Tooltip>;
}

function ProfileGames({ games, collapsed, close }: { games: ProfileGame[]; collapsed?: boolean; close?: () => void }) {
  const rest = games.slice(SHOWN_GAMES);
  return <div className={cx("discovery-profileGames", games.length === 1 && "single")} inert={collapsed}>
    {games.slice(0, SHOWN_GAMES).map((entry) => <GameIcon key={entry.id} {...entry} named={games.length === 1} close={close} />)}
    {games.length === 1 && <Text tag="span" variant="body-sm/medium">{games[0].game.name}</Text>}
    {rest.length > 0 && <MoreGames games={rest} />}
  </div>;
}

function ProfileName({ name, visit }: { name: string; visit?: () => void }) {
  const label = useRef<HTMLHeadingElement>(null);
  const clipped = useClipped(label, "x", name);
  return <Tooltip text={name} shouldShow={clipped} labelChild={false}>
    <Heading ref={label} level={3} variant="heading-sm/semibold" className="discovery-profileName">
      {visit ? <button className="guildInviteName wc-focus-ring" type="button" onClick={visit}>{name}</button> : name}
    </Heading>
  </Tooltip>;
}

export function ProfileDetails({ guild, art, close, visit, collapsed, children }: {
  guild: GuildProfile; art?: ReactNode; close?: () => void; visit?: () => void; collapsed?: boolean; children?: ReactNode;
}) {
  const { id, name, traits, features = [], description, tag, badge_hash, premium_tier, premium_subscription_count } = guild;
  const member = !!useGuild(id);
  const games = useProfileGames(guild);
  const shownTraits = useMemo(() => traits?.filter((trait) => trait.position >= 0 && trait.position < 5 && trait.label)
    .sort((a, b) => a.position - b.position) ?? [], [traits]);
  const created = dateFromId(id).toLocaleDateString(getLocale(), { year: "numeric", month: "short" });
  return <>
    {art ?? <ProfileArt guild={guild} />}
    <div className="discovery-profileDetails">
      <div className="discovery-profileHeader">
        <div className="discovery-profileTitle">
          <ProfileName name={name} visit={visit} />
          {features.includes("HUB") ? <CommunityBadge guild={guild} /> : <GuildBadge size={18}
            guild={{ features, premium_tier, premium_subscription_count }} onBoost={member && !collapsed ? () => { close?.(); openBoostPerks(id); } : undefined} />}
          {tag && <TagLabel tag={{ id, tag, badge: badge_hash }} />}
        </div>
        <GuildCounts guild={guild} />
        <Text variant="body-sm/normal" color="text-subtle">{t("zb2Q56", { createdAtDate: created })}</Text>
      </div>
      {(description || games.length > 0 || shownTraits.length > 0) && <div className="discovery-profileBody">
        {description && <Text variant="body-sm/normal" color="text-subtle">{description}</Text>}
        {games.length > 0 && <ProfileGames games={games} collapsed={collapsed} close={close} />}
        {shownTraits.length > 0 && <ProfileTraits traits={shownTraits} />}
      </div>}
      {children}
    </div>
  </>;
}
