import { Anchor, Button } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { t, tx, type TagHandler } from "@/i18n";
import { NitroWheelIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { useExperimentBucket } from "@/stores/experiments";
import { openModal } from "@/views/menus/shared";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { openSettings } from "@/views/settings";

const art = {
  current: "https://cdn.discordapp.com/assets/content/e79d4cfdd618a7a39abcd4d48afd7b216dab54ca862f39d293270af910e517e7.png",
  refresh: "https://cdn.discordapp.com/assets/content/cff6dd799331581d37f6b9e2d2ab99b4b7f4be20387bc4b98062a048bea2c948.svg",
};

function ServerCapUpsell({ onClose }: { onClose: () => void }) {
  const refresh = useExperimentBucket("2026-11-server-cap-upsell-brand-refresh") === 1;
  const perks = () => { onClose(); openSettings("nitro"); };
  const link: TagHandler = (children, key) => <Anchor key={key} onClick={perks}>{children}</Anchor>;
  return <IllustratedModal title={t("CoNXB+")} graphic={proxied(refresh ? art.refresh : art.current)} onClose={onClose}
    subtitle={refresh ? t("m0xavd") : <>{t("m0xavd")} {tx("6Dl5X1", { onAndMore: link })}</>}
    footer={<>
      <Button variant="secondary" onClick={refresh ? perks : onClose}>{t(refresh ? "ZnqyZ2" : "13/7kX")}</Button>
      <Button variant="expressive" icon={NitroWheelIcon} onClick={() => { onClose(); openNitroPurchase(); }}>{t("pj0XBN")}</Button>
    </>} />;
}

export function openServerCapUpsell() {
  openModal((close) => <ServerCapUpsell onClose={close} />);
}
