import { Button, Heading, Text } from "@/components/common";
import { t } from "@/i18n";
import { PlusMediumIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { favoritesArt } from "./art";
import { openFavoritePicker } from "./dialogs";
import "./favorites.css";

export function EmptyFavorites() {
  return <div className="fav_empty">
    <img src={proxied(favoritesArt)} width={197} height={107} alt="" draggable={false} />
    <div>
      <Heading level={2} variant="heading-xl/semibold" className="fav_emptyText">{t("wh+Rz1")}</Heading>
      <Text variant="body-md/normal" className="fav_emptyText">{t("+SuGKb")}</Text>
    </div>
    <Button icon={PlusMediumIcon} onClick={() => openFavoritePicker()}>{t("6kk0gM")}</Button>
  </div>;
}
