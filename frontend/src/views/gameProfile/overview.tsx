import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Clickable, Text } from "@/components/common";
import type { GameRecord } from "@/discord/games";
import { t } from "@/i18n";
import { TrophyIcon } from "@/icons";
import { playSound } from "@/stores/notifications";
import { assetURL } from "@/utils/cdn";
import { CloudPlay } from "@/views/activities/CloudPlay";
import { DiscoveryCover } from "@/views/discoverGames/shared";
import { fireConfettiFrom } from "@/views/party/confetti";
import { GameAnnouncements } from "./Announcements";
import { GameCommerceOverview } from "./commerce";
import { GameCommunityOverview } from "./communities";
import { GameDescription } from "./GameDescription";
import { GameMetadata, gameGenreLabels } from "./GameMetadata";
import { GameReviews } from "./GameReviews";
import { LinkAccount } from "./LinkAccount";
import { gameAssetURL } from "./media";
import { MediaGallery } from "./MediaGallery";
import { SimilarGames } from "./SimilarGames";
import { StoreButtons } from "./StoreButtons";
import type { GameProfileTab } from "./types";

const discordMobile = "1552821538409939044";
const twoColumnWidth = 800;

interface OverviewProps {
  game: GameRecord; onClose: () => void; onSelectTab: (tab: GameProfileTab) => void; onOpenGame: (game: GameRecord) => void;
}

function Cover({ game, className }: { game: GameRecord; className: string }) {
  const clicks = useRef({ count: 0, last: 0 });
  const art = <DiscoveryCover game={game} size="large" imageSize={256} />;
  if (game.id !== discordMobile) return <div className={className}>{art}</div>;
  return <Clickable className={className} aria-label={t("M2b74O")} onClick={(event) => {
    const last = Date.now(), count = last - clicks.current.last > 10_000 ? 1 : clicks.current.count + 1;
    clicks.current = { count: count % 3, last };
    if (count !== 3) return;
    fireConfettiFrom(event.currentTarget);
    playSound("discodo", 1);
  }}>{art}</Clickable>;
}

function Identity({ game, cover }: { game: GameRecord; cover: boolean }) {
  const genres = gameGenreLabels(game);
  return <header className="gameProfileIdentity">
    {cover && <Cover game={game} className="gameProfileHeroCover" />}
    <div className="gameProfileDetails">
      {game.l30_rank != null && <span className="gameProfileRank">
        <TrophyIcon size="xxs" color="currentColor" />
        <Text tag="span" variant="body-xs/semibold" color="none">{t("ehZXlZ", { rank: game.l30_rank })}</Text>
      </span>}
      <div className="gameProfileTitle">
        <Text tag="h1" variant="heading-xxl/semibold" color="text-strong">{game.name}</Text>
        {game.id === discordMobile && <img src={assetURL("25c27c1328c986f6.svg")} alt="" draggable={false} />}
      </div>
      {genres && <Text variant="body-md/normal" color="text-muted">{genres}</Text>}
    </div>
  </header>;
}

function MainSections({ game, onClose, onSelectTab, onOpenGame }: OverviewProps) {
  return <>
    <GameAnnouncements game={game} onClose={onClose} />
    <GameCommerceOverview game={game} onOpen={() => onSelectTab("commerce")} onClose={onClose} />
    <SimilarGames game={game} onOpenGame={onOpenGame} />
  </>;
}

function TwoColumns(props: OverviewProps) {
  const { game, onClose } = props;
  return <div className="gameProfileOverviewColumns">
    <main className="gameProfileOverviewMain">
      <div className="gameProfileSections">
        <MediaGallery game={game} />
        {game.description && <GameDescription description={game.description} lines={8} />}
      </div>
      <MainSections {...props} />
    </main>
    <aside className="gameProfileOverviewAside">
      <CloudPlay source={game} surface="game" onClose={onClose} />
      <div className="gameProfileSections">
        <StoreButtons game={game} />
        <LinkAccount game={game} />
        <GameCommunityOverview game={game} onClose={onClose} />
        <GameReviews game={game} />
        <GameMetadata game={game} />
      </div>
    </aside>
  </div>;
}

function OneColumn(props: OverviewProps) {
  const { game, onClose } = props;
  return <main className="gameProfileOneColumn gameProfileSections">
    <MediaGallery game={game} />
    <div className="gameProfileSummary">
      <Cover game={game} className="gameProfileInlineCover" />
      <div>
        <StoreButtons game={game} />
        {game.description && <GameDescription description={game.description} lines={5} />}
      </div>
    </div>
    <LinkAccount game={game} />
    <GameCommunityOverview game={game} onClose={onClose} />
    <MainSections {...props} />
    <GameReviews game={game} />
    <GameMetadata game={game} />
  </main>;
}

export function GameOverview({ initialScrollOffset, selectionVersion, ...props }: OverviewProps & { initialScrollOffset?: number; selectionVersion: number }) {
  const { game } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const background = useRef<HTMLDivElement>(null);
  const [twoColumns, setTwoColumns] = useState(true);
  const [screenshotSeed] = useState(Math.random);
  const screenshots = game.screenshot_urls ?? [];
  const screenshot = screenshots[Math.floor(screenshotSeed * screenshots.length)];
  const banner = gameAssetURL(game.id, game.media?.banner ?? (screenshot ? { type: "url", value: screenshot } : undefined), 1400);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = selectionVersion === 0 ? Math.max(0, initialScrollOffset ?? 0) : 0;
  }, [initialScrollOffset, selectionVersion]);
  useEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setTwoColumns(entry.contentRect.width >= twoColumnWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return <>
    {banner && <div className="gameProfileBackdrop" ref={background}>
      <img className="gameProfileBackgroundArt" src={banner} alt="" /><div className="gameProfileBackgroundGradient" />
    </div>}
    <div className="gameProfileOverviewScroll scroller-base scroller-auto" ref={scroller} onScroll={(event) => {
      if (background.current) background.current.style.opacity = String(Math.max(0, 1 - event.currentTarget.scrollTop / 150));
    }}>
      <div className="gameProfileTopSpacer" aria-hidden />
      <Identity game={game} cover={twoColumns} />
      {twoColumns ? <TwoColumns {...props} /> : <OneColumn {...props} />}
    </div>
  </>;
}
