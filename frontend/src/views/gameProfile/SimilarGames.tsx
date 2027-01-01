import { useMemo } from "react";
import { Tooltip } from "@/components/common";
import type { GameRecord } from "@/discord/games";
import { t } from "@/i18n";
import { useGameRecords } from "@/stores/actions/statusGames";
import { snowflake } from "@/utils/snowflake";
import { excludedSimilarGames } from "@/views/discoverGames/personal";
import { DiscoveryCover, ShelfList, discoveryGameVisible } from "@/views/discoverGames/shared";
import { useBoardResource } from "@/views/profile/boardChoicesData";
import { Placeholder, ProfileShelf, ProfileShelfSkeleton } from "./ProfileShelf";

export function SimilarGames({ game, onOpenGame }: { game: GameRecord; onOpenGame: (game: GameRecord) => void }) {
  const available = !excludedSimilarGames[game.id];
  const result = useBoardResource<{ similar_games?: string[] }>(available ? `/content-inventory/users/@me/similar-games/${game.id}` : null);
  const ids = useMemo(() => {
    const listed = result?.data?.similar_games;
    return Array.isArray(listed) ? [...new Set(listed)].filter((id) => snowflake(id) && id !== game.id && !excludedSimilarGames[id]) : [];
  }, [result, game.id]);
  const records = useGameRecords(ids);
  if (!available) return null;
  if (!result) return <ProfileShelfSkeleton titleWidth={124} count={8} item={<Placeholder className="gameProfileSimilar" />} />;
  const games = ids.flatMap((id) => { const other = records.get(id)?.game; return other && discoveryGameVisible(other) ? [other] : []; });
  if (!games.length) return null;
  return <ProfileShelf title={t("6rLyQB")}><div className="gameProfileSimilarRow"><ShelfList title={t("6rLyQB")}>{games.map((other) => <Tooltip key={other.id} text={other.name} labelChild={false}>
    <button type="button" className="gameProfileSimilar wc-focus-ring" aria-label={t("8QLQB+", { gameName: other.name })} onClick={() => onOpenGame(other)}>
      <DiscoveryCover className="gameProfileSimilarCover" game={other} size="small" imageSize={256} />
    </button>
  </Tooltip>)}</ShelfList></div></ProfileShelf>;
}
