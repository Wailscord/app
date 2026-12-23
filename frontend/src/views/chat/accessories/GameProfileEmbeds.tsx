import { Text } from "@/components/common";
import { canOpenGameProfile } from "@/discord/games";
import { ChevronSmallRightIcon, TrophyIcon, UnknownGameIcon } from "@/icons";
import { t } from "@/i18n";
import { renderEmbeds, useCurrentUser, useUserSetting } from "@/stores";
import { useGameRecord } from "@/stores/actions/statusGames";
import { gameAssetURL } from "@/views/gameProfile/media";
import { openGameProfile } from "@/views/gameProfile/open";
import { ObscuredMedia } from "./attachments";

function GameProfileCard({ id }: { id: string }) {
  const game = useGameRecord(id);
  const user = useCurrentUser();
  if (!user || !game || !canOpenGameProfile(game, user.nsfw_allowed)) return null;
  const icon = gameAssetURL(id, game.media?.icon, 80);
  const screenshot = game.screenshot_urls?.[0];
  const banner = gameAssetURL(id, game.media?.banner, 300) ?? (screenshot && gameAssetURL(id, { type: "url", value: screenshot }, 300));
  return <button type="button" className="gameProfileEmbed wc-focus-ring" aria-label={t("8QLQB+", { gameName: game.name })}
    onClick={(event) => { event.stopPropagation(); openGameProfile(id, { game }); }}>
    {banner && <img className="gameEmbedBanner" src={banner} alt="" draggable={false} />}
    {icon ? <img className="gameEmbedIcon" src={icon} alt="" draggable={false} /> :
      <span className="gameEmbedIcon fallback" aria-hidden><UnknownGameIcon size="lg" /></span>}
    <span className="gameEmbedContent">
      <Text tag="span" variant="heading-sm/semibold" color="text-strong" lineClamp={1}>{game.name}</Text>
      {game.l30_rank != null && <Text tag="span" variant="body-xs/medium" className="gameEmbedRank">
        <TrophyIcon size="xxs" />{t("ehZXlZ", { rank: game.l30_rank })}
      </Text>}
    </span>
    <span className="button sm overlay-secondary" aria-hidden><span className="buttonChildrenWrapper"><ChevronSmallRightIcon size="xs" /></span></span>
  </button>;
}

export function GameProfileEmbeds({ ids, spoiler, edited }: { ids: string[]; spoiler: boolean; edited: string | null }) {
  const visible = useUserSetting(renderEmbeds);
  if (!visible) return null;
  return ids.map((id) => spoiler
    ? <ObscuredMedia key={`${id}:${edited}`} spoiler><GameProfileCard id={id} /></ObscuredMedia>
    : <GameProfileCard key={id} id={id} />);
}
