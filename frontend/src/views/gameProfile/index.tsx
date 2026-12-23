import { useEffect, useState } from "react";
import { Button, Modal, TabBar, Text, type TabBarItem } from "@/components/common";
import { GameControllerIcon } from "@/icons";
import { t } from "@/i18n";
import { errorText } from "@/platform/native";
import { onRouteChange } from "@/router";
import { gameShopTarget } from "./commerce/gameShopTarget";
import { useCurrentUser } from "@/stores";
import { api } from "@/stores/actions/messages";
import { canOpenGameProfile, type GameRecord } from "@/discord/games";
import { GameCommunities, useGameCommunitiesAvailable } from "./communities";
import { GameCommerce, GameCommerceHeaderActions, GameCommerceTabLabel, useGameCommerceAvailable } from "./commerce";
import { GameHeaderActions } from "./HeaderActions";
import { gameAssetURL } from "./media";
import { GameOverview } from "./overview";
import type { GameProfileTab } from "./types";
import "./gameProfile.css";

export interface GameProfileProps {
  owner: string;
  gameId: string;
  initialGame?: GameRecord;
  initialTab?: GameProfileTab;
  initialScrollOffset?: number;
  onOpen?: () => void;
  onClose: () => void;
}

export default function GameProfile(props: GameProfileProps) {
  const [game, setGame] = useState<GameRecord>();
  if (!game) return <GameProfileLoader {...props} onOpenGame={setGame} />;
  const { owner, onOpen, onClose } = props;
  return <GameProfileLoader key={game.id} owner={owner} gameId={game.id} initialGame={game} onOpen={onOpen} onClose={onClose} onOpenGame={setGame} />;
}

type OpenGame = { onOpenGame: (game: GameRecord) => void };

function GameProfileLoader({ owner, gameId, initialGame, initialTab, initialScrollOffset, onOpen, onClose, onOpenGame }: GameProfileProps & OpenGame) {
  const user = useCurrentUser();
  const [attempt, setAttempt] = useState(0);
  const [resource, setResource] = useState<{ game?: GameRecord; error?: string }>(() => ({ game: initialGame?.id === gameId ? initialGame : undefined }));
  useEffect(() => {
    if (!user || user.id !== owner) onClose();
  }, [user?.id, owner, onClose]);
  useEffect(() => {
    if (initialGame?.id === gameId || !user || user.id !== owner) return;
    let active = true;
    api<GameRecord[]>("GET", "/games", undefined, { game_ids: [gameId] }).then((games) => {
      const game = Array.isArray(games) ? games.find((game) => game.id === gameId) : undefined;
      if (!game) throw new Error(t("F8FvUy"));
      if (active) setResource({ game });
    }).catch((error: unknown) => { if (active) setResource({ error: errorText(error) }); });
    return () => { active = false; };
  }, [gameId, initialGame, user?.id, owner, attempt]);
  if (!user || user.id !== owner) return null;
  if (resource.error) return <Modal title={initialGame?.name ?? t("GIWFlF")} onClose={onClose}>
    <Text role="alert">{resource.error}</Text><Button onClick={() => { setResource({}); setAttempt((value) => value + 1); }}>{t("w3ND8L")}</Button>
  </Modal>;
  const game = resource.game;
  if (!game) return null;
  if (!canOpenGameProfile(game, user.nsfw_allowed)) return <Modal title={t("GIWFlF")} onClose={onClose}><Text>{t("F8FvUy")}</Text></Modal>;
  return <GameProfileContent game={game} initialTab={initialTab} initialScrollOffset={initialScrollOffset} onOpen={onOpen} onClose={onClose} onOpenGame={onOpenGame} />;
}

function GameProfileContent({ game, initialTab = "overview", initialScrollOffset, onOpen, onClose, onOpenGame }: OpenGame & {
  game: GameRecord; initialTab?: GameProfileTab; initialScrollOffset?: number; onOpen?: () => void; onClose: () => void;
}) {
  useEffect(() => { onOpen?.(); }, [onOpen]);
  const hasCommunities = useGameCommunitiesAvailable(game);
  const hasCommerce = useGameCommerceAvailable(game);
  useEffect(() => onRouteChange((route) => {
    if (route.name === "shop" && gameShopTarget(route.search)) onClose();
  }), [onClose]);
  const [requestedTab, setRequestedTab] = useState(initialTab);
  const [pageIndex, setPageIndex] = useState(0);
  const [selectionVersion, setSelectionVersion] = useState(0);
  const selectedTab = requestedTab === "communities" && !hasCommunities || requestedTab === "commerce" && !hasCommerce ? "overview" : requestedTab;
  const selectTab = (tab: GameProfileTab) => {
    setRequestedTab(tab);
    setSelectionVersion((version) => version + 1);
    if (tab !== "commerce") setPageIndex(0);
  };
  const items: TabBarItem[] = [{ id: "overview", label: t("qHmbyh") }];
  if (hasCommunities) items.push({ id: "communities", label: t("3xFZEo") });
  if (hasCommerce) items.push({ id: "commerce", label: <GameCommerceTabLabel game={game} selectedPageIndex={selectedTab === "commerce" ? pageIndex : -1}
    onSelectPage={(page) => { setPageIndex(page); selectTab("commerce"); }} /> });
  const icon = gameAssetURL(game.id, game.media?.icon, 24);
  return <Modal className="gameProfileModal" aria-label={game.name} size="xxl" onClose={onClose}>
    <div className="gameProfileSurface">
      <header className="gameProfileNavigation">
        <div className="gameProfileDock">{icon ? <img src={icon} alt="" /> : <GameControllerIcon size="sm" />}</div>
        <TabBar className="gameProfileTabs" items={items} selected={selectedTab} onSelect={(tab) => {
          if (tab === "overview" || tab === "communities" || tab === "commerce") selectTab(tab);
        }} aria-label={game.name} />
        {selectedTab === "commerce" ? <GameCommerceHeaderActions game={game} onClose={onClose} /> : <GameHeaderActions game={game} />}
      </header>
      <div className="gameProfilePanel" role="tabpanel" aria-label={t(selectedTab === "communities" ? "3xFZEo" : selectedTab === "commerce" ? "apFNLU" : "qHmbyh")}>
        {selectedTab === "overview" && <GameOverview game={game} onClose={onClose} onSelectTab={selectTab} onOpenGame={onOpenGame}
          selectionVersion={selectionVersion} initialScrollOffset={initialScrollOffset} />}
        {selectedTab === "communities" && <GameCommunities game={game} onClose={onClose} />}
        {selectedTab === "commerce" && <GameCommerce game={game} pageIndex={pageIndex} />}
      </div>
    </div>
  </Modal>;
}
