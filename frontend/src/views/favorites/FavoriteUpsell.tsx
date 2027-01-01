import { Button, TextBadge } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { t } from "@/i18n";
import { NitroWheelIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { MAX_FAVORITES } from "@/stores/favorites";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { openFavorites } from "./actions";
import { favoritesArt } from "./art";

export function FavoriteUpsell({ limit, onClose }: { limit: number; onClose: () => void }) {
  return <IllustratedModal title={t("hINqUs")} graphic={proxied(favoritesArt)} onClose={onClose}
    subtitle={<><TextBadge>{t("oW0eUd")}</TextBadge> {t("D7S0Zo", { count: limit, maxCount: MAX_FAVORITES })}</>}
    footer={<>
      <Button variant="secondary" onClick={() => { onClose(); openFavorites(); }}>{t("PprSsy")}</Button>
      <Button variant="expressive" icon={NitroWheelIcon} onClick={() => { onClose(); openNitroPurchase(); }}>{t("pj0XBN")}</Button>
    </>} />;
}
