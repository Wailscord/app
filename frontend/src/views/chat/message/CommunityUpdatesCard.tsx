import { Heading, Text, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { assetURL } from "@/utils/cdn";
import "./communityUpdatesCard.css";

export function CommunityUpdatesCard() {
  return <div className="communityUpdatesCard" role="dialog" aria-label={t("xfAlNx")}>
    <img alt="" src={assetURL("132ece5c9994a31e.png")} />
    <header><Tooltip text={t("oMx98L")}><img alt="" width={16} height={16} src={assetURL("a5041f91a8a7f1d5.svg")} /></Tooltip>
      <Heading variant="heading-sm/semibold">{t("xfAlNx")}</Heading></header>
    <Text variant="body-sm/normal">{t("BUZ0sl")}</Text>
    <Text variant="body-sm/normal">{t("w5beJH")}</Text>
  </div>;
}
