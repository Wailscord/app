import { defineStore, readJSON, touch, writeJSON } from "./core";

const KEY = "GameUpsellStore", DAY = 86_400_000;
interface Dismissal { at: number; times: number }

const useGameUpsells = defineStore(() => ({ v: 0, dismissed: readJSON<Record<string, Dismissal>>(KEY, {}) }));

export function linkOfferDue(dismissed: Record<string, Dismissal>, game: string, now: number) {
  for (const { at } of Object.values(dismissed)) if (now < at + DAY) return false;
  const last = dismissed[game];
  return !last || now >= last.at + Math.min(DAY * 2 ** (last.times - 1), 28 * DAY);
}

export function useLinkOffer(game: string | undefined) {
  const { dismissed } = useGameUpsells();
  return !!game && linkOfferDue(dismissed, game, Date.now());
}

export function dismissLinkOffer(game: string) {
  const { dismissed } = useGameUpsells.getState();
  useGameUpsells.setState({ dismissed: { ...dismissed, [game]: { at: Date.now(), times: (dismissed[game]?.times ?? 0) + 1 } } });
  writeJSON(KEY, useGameUpsells.getState().dismissed);
  touch(useGameUpsells);
}
