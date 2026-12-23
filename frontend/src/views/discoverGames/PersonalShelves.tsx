import { useEffect, useId, useState } from "react";
import { Text } from "@/components/common/Text";
import { t } from "@/i18n";
import { useDataConsents } from "@/stores/actions/consent";
import { useLurkingStore } from "@/stores/lurking";
import { useActivities } from "@/stores/presence";
import { useUserStore } from "@/stores/user";
import { relativeTime } from "@/utils/dates";
import { openGameProfile } from "@/views/gameProfile/open";
import { loadPersonalShelves, usePersonalGames, type RecentGame } from "./personal";
import { DiscoveryCover, GameShelf } from "./shared";
import "./personal.css";

function RecentDetails({ entry: { game, playedAt, applicationId }, userId, id }: { entry: RecentGame; userId: string; id: string }) {
  const playing = useActivities(userId).some((activity) => activity.type === 0 &&
    (activity.application_id === game.id || activity.application_id === applicationId));
  const preview = usePersonalGames((state) => state.session.updates.get(game.id)?.preview);
  const [failed, setFailed] = useState<string>();
  const media = preview?.image?.src !== failed ? preview?.image : undefined;
  return <span className="discoveryRecentDetails">
    <Text tag="span" variant="body-md/semibold" lineClamp={1}>{game.name}</Text>
    <span id={id} className="discoveryRecentDescription">
      <Text tag="span" variant="body-sm/normal" color="text-subtle">
        {playing ? t("2trLAT") : t("cFBsWj", { when: relativeTime(playedAt) })}
      </Text>
      {preview && <span className="discoveryRecentUpdate">
        {media && <img key={media.src} src={media.src} alt={media.alt}
          loading="lazy" draggable={false} onError={() => setFailed(media.src)} />}
        <Text tag="span" variant="body-sm/normal" lineClamp={2}>{preview.text || t("509stF")}</Text>
      </span>}
    </span>
  </span>;
}

export function PersonalShelves() {
  const prefix = useId();
  const userId = useUserStore((state) => state.currentUserId);
  const connected = useLurkingStore((state) => state.connected);
  const enabled = useDataConsents((state) => state.values?.personalization === true) && connected;
  const { session, recent, because, retryAt } = usePersonalGames();
  useEffect(() => {
    if (userId && enabled) void loadPersonalShelves();
  }, [session, userId, enabled]);
  useEffect(() => {
    if (!userId || !enabled || !retryAt) return;
    const timer = window.setTimeout(() => void loadPersonalShelves(), Math.max(0, Math.ceil(retryAt - Date.now())));
    return () => window.clearTimeout(timer);
  }, [userId, enabled, retryAt]);
  if (!enabled || !userId) return null;
  return <>
    {(recent === undefined || recent.length > 0) && <GameShelf title={t("Pc6FRV")} loading={recent === undefined}>
      {recent?.map((entry) => {
        const { game } = entry;
        const description = `${prefix}-${game.id}`;
        return <button key={game.id} type="button" className="discoveryRecentGame wc-focus-ring"
          onClick={() => openGameProfile(game.id, { game })} aria-label={t("8QLQB+", { gameName: game.name })} aria-describedby={description}>
          <span className="discoveryRecentCover"><DiscoveryCover game={game} size="large" imageSize={256} /></span>
          <RecentDetails entry={entry} userId={userId} id={description} />
        </button>;
      })}
    </GameShelf>}
    {because !== null && <GameShelf title={because ? t("E5vkHs", { gameName: because.seed.name }) : ""} loading={because === undefined}>
      {because?.games.map((game) => <button key={game.id} type="button" className="discoveryRelatedGame wc-focus-ring"
        onClick={() => openGameProfile(game.id, { game })} aria-label={t("8QLQB+", { gameName: game.name })}>
        <span className="discoveryRelatedCover"><DiscoveryCover game={game} size="large" className="discoveryRelatedArt" /></span>
        <Text tag="span" variant="body-md/medium" lineClamp={1}>{game.name}</Text>
      </button>)}
    </GameShelf>}
  </>;
}
