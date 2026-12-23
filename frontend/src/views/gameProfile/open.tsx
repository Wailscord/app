import { lazy, Suspense } from "react";
import type { GameRecord } from "@/discord/games";
import { getCachedGame } from "@/stores/actions/statusGames";
import { getCurrentUserId } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import type { GameProfileTab } from "./types";

const GameProfile = lazy(() => import("./index"));

export function openGameProfile(gameId: string, options: {
  initialTab?: GameProfileTab;
  initialScrollOffset?: number;
  game?: GameRecord;
} = {}): void {
  const owner = getCurrentUserId();
  if (!owner) return;
  const game = options.game ?? getCachedGame(gameId);
  openModal((onClose) => <Suspense fallback={null}><GameProfile owner={owner} gameId={gameId} initialGame={game}
    initialTab={options.initialTab} initialScrollOffset={options.initialScrollOffset} onClose={onClose} /></Suspense>);
}
