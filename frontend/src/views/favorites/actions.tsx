import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { StarIcon } from "@/icons";
import { channelPath, isFavoritesRoute, navigate } from "@/router";
import { addFavorites, resetFavorites, showFavorites, type FavoriteLimit, type FavoriteTarget } from "@/stores/actions/favorites";
import { DiscordAPIError } from "@/stores/actions/messages";
import { FAVORITES } from "@/stores/favorites";
import { openAlert } from "@/views/menus/alert";
import { openModal } from "@/views/menus/shared";
import { FavoriteUpsell } from "./FavoriteUpsell";

export function saveFavorite(change: Promise<unknown>) {
  void change.catch((error: unknown) => {
    if (error instanceof DOMException && error.name === "AbortError") return;
    if (!(error instanceof DiscordAPIError) || error.status !== 403) return console.error("[favorites] save failed", error);
    openAlert({ title: t("iufib1"), body: t("eAn6z2") });
  });
}

export function showFavoriteLimit({ limit, canUpsell }: FavoriteLimit) {
  if (canUpsell) openModal((close) => <FavoriteUpsell limit={limit} onClose={close} />);
  else openAlert({ title: t("+XYXtZ"), body: t("JaIyFi", { count: limit }) });
}

export function addToFavorites(ids: readonly string[], target: FavoriteTarget) {
  saveFavorite(addFavorites(ids, target).then(({ added, reached }) => {
    if (reached) showFavoriteLimit(reached);
    if (added) showToast(t("4tSWQg"), undefined, StarIcon);
  }));
}

const leave = () => { if (isFavoritesRoute()) navigate(channelPath(null)); };

export function toggleFavoritesServer(visible: boolean) {
  if (!visible) leave();
  saveFavorite(showFavorites(visible));
}

export function clearFavorites() {
  leave();
  saveFavorite(resetFavorites());
}

export const openFavorites = () => navigate(channelPath(FAVORITES));
