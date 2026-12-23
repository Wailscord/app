import { canonicalGameId, canOpenGameProfile, type GameRecord } from "@/discord/games";
import type { MainActivityPrompt } from "@/discord/mainActivity";
import { api } from "@/stores/actions/messages";
import { loadApplication } from "@/stores/applications";
import { getCurrentUser } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";

export type GameProfilePrompt = Extract<MainActivityPrompt, { type: "gameProfile" }>;

export async function resolveActivityGame(target: GameProfilePrompt, check: () => void, signal: AbortSignal) {
  const current = () => { signal.throwIfAborted(); check(); };
  current();
  let id = target.gameId;
  if (target.applicationId != null) {
    if (id != null || !snowflake(target.applicationId)) return;
    const application = await loadApplication(target.applicationId, true);
    current();
    id = canonicalGameId(application);
  }
  if (!snowflake(id)) return;
  const rows = await api<GameRecord[]>("GET", "/games", undefined, { game_ids: [id] }, undefined, signal);
  current();
  const game = rows.find((row) => row.id === id);
  const user = getCurrentUser();
  if (user && game?.name && canOpenGameProfile(game, user.nsfw_allowed === true)) return game;
}
