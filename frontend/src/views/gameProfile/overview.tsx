import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Clickable, Text } from "@/components/common";
import { GameControllerIcon } from "@/icons";
import { t } from "@/i18n";
import { Markdown, parseMessage } from "@/markdown";
import { proxied } from "@/platform/native";
import { playSound } from "@/stores/notifications";
import { cdnSize } from "@/utils";
import type { GameRecord } from "@/discord/games";
import { CloudPlay } from "@/views/activities/CloudPlay";
import { GameCommunityOverview } from "./communities";
import { GameCommerceOverview } from "./commerce";
import { GameAnnouncements } from "./Announcements";
import { GameMetadata, gameGenreLabels } from "./GameMetadata";
import { GameReviews } from "./GameReviews";
import { LinkAccount } from "./LinkAccount";
import { SimilarGames } from "./SimilarGames";
import { StoreButtons } from "./StoreButtons";
import { fireConfettiFrom } from "@/views/party/confetti";
import { gameAssetURL } from "./media";
import type { GameProfileTab } from "./types";

const discordMobile = "1552821538409939044";

function Cover({ id, src, className }: { id: string; src?: string; className: string }) {
  const clicks = useRef({ count: 0, last: 0 });
  const art = src ? <img src={src} alt="" /> : <GameControllerIcon size="lg" />;
  if (id !== discordMobile) return <div className={className}>{art}</div>;
  return <Clickable className={className} aria-label={t("M2b74O")} onClick={(event) => {
    const last = Date.now(), count = last - clicks.current.last > 10_000 ? 1 : clicks.current.count + 1;
    clicks.current = { count: count % 3, last };
    if (count !== 3) return;
    fireConfettiFrom(event.currentTarget);
    playSound("discodo", 1);
  }}>{art}</Clickable>;
}

export function GameOverview({ game, onClose, onSelectTab, onOpenGame, initialScrollOffset, selectionVersion }: {
  game: GameRecord; onClose: () => void; onSelectTab: (tab: GameProfileTab) => void; onOpenGame: (game: GameRecord) => void; initialScrollOffset?: number; selectionVersion: number;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const background = useRef<HTMLDivElement>(null);
  const [failedMedia, setFailedMedia] = useState<Set<string>>(() => new Set());
  const images = useMemo(() => [
    ...(game.media?.artwork?.map((asset) => gameAssetURL(game.id, asset, 1024)) ?? []),
    ...(game.screenshot_urls?.map((url) => gameAssetURL(game.id, { type: "url", value: url }, 1024)) ?? []),
  ].filter((url): url is string => !!url), [game]);
  const [screenshotSeed] = useState(() => !game.media?.banner && game.screenshot_urls?.length ? Math.random() : 0);
  const screenshot = game.screenshot_urls?.[Math.floor(screenshotSeed * (game.screenshot_urls?.length ?? 0))];
  const banner = gameAssetURL(game.id, game.media?.banner ?? (screenshot ? { type: "url", value: screenshot } : undefined), 1400);
  const cover = gameAssetURL(game.id, game.media?.cover, 256);
  const genres = gameGenreLabels(game);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = selectionVersion === 0 ? Math.max(0, initialScrollOffset ?? 0) : 0;
  }, [initialScrollOffset, selectionVersion]);
  return <>
    {banner && <div className="gameProfileBackdrop" ref={background}>
      <img className="gameProfileBackgroundArt" src={banner} alt="" /><div className="gameProfileBackgroundGradient" />
    </div>}
    <div className="gameProfileOverviewScroll scroller-base scroller-thin" ref={scroller} onScroll={(event) => {
      if (background.current) background.current.style.opacity = String(Math.max(0, 1 - event.currentTarget.scrollTop / 150));
    }}>
      <div className="gameProfileTopSpacer" aria-hidden />
      <header className="gameProfileIdentity">
        <Cover id={game.id} src={cover} className="gameProfileHeroCover" />
        <div className="gameProfileDetails"><Text tag="h1" variant="heading-xxl/semibold">{game.name}</Text>
          {genres && <Text variant="body-md/normal" color="text-muted">{genres}</Text>}</div>
      </header>
      <div className="gameProfileOverviewColumns">
        <main className="gameProfileOverviewMain">
          {(images.length > 0 || !!game.trailers?.length) && <div className="gameProfileMedia">
            {game.trailers?.map((trailer) => {
              const base = `https://cdn.discordapp.com/app-assets/${trailer.application_id}/store/${trailer.id}`;
              return failedMedia.has(trailer.id) ? <Text key={trailer.id} role="alert">{t("F8FvUy")}</Text> : <video key={trailer.id} controls playsInline preload="none"
                src={proxied(`${base}.mp4?size=${cdnSize(trailer.width * (globalThis.devicePixelRatio ?? 1))}`)} poster={proxied(`${base}.webp?size=512`)}
                onError={() => setFailedMedia((failed) => new Set(failed).add(trailer.id))} />;
            })}
            {images.map((url, index) => failedMedia.has(url) ? <Text key={`${url}:${index}`} role="alert">{t("azO1Pe")}</Text> : <img key={`${url}:${index}`} src={url}
              alt={t("COYYrn", { game: game.name })} loading="lazy" onError={() => setFailedMedia((failed) => new Set(failed).add(url))} />)}
          </div>}
          <div className="gameProfileDescriptionRow">
            <Cover id={game.id} src={cover} className="gameProfileInlineCover" />
            {game.description && <div className="gameProfileDescription markup"><Markdown nodes={parseMessage(game.description)} /></div>}
          </div>
          <GameAnnouncements game={game} onClose={onClose} />
          <GameCommerceOverview game={game} onOpen={() => onSelectTab("commerce")} onClose={onClose} />
          <SimilarGames game={game} onOpenGame={onOpenGame} />
        </main>
        <aside className="gameProfileOverviewAside">
          <CloudPlay source={game} surface="game" onClose={onClose} />
          <StoreButtons game={game} />
          <LinkAccount game={game} />
          <GameCommunityOverview game={game} onOpen={() => onSelectTab("communities")} onClose={onClose} />
          <GameReviews game={game} />
          <GameMetadata game={game} genres={genres} />
        </aside>
      </div>
    </div>
  </>;
}
