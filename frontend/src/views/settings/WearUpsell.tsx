import { Anchor, Button, Text } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { t, tx, type MessageKey } from "@/i18n";
import { NitroWheelIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import type { WearKind } from "@/stores/actions/profileInventory";
import { Kind } from "@/stores/actions/shop";
import { openModal } from "@/views/menus/shared";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { NitroAffinity } from "@/views/nitroSubscription/NitroAffinity";
import { closeSettings } from "./store";

const content = "https://cdn.discordapp.com/assets/content/";
interface Copy { link: "aFR/EI" | "eWNONM" | "G6b8TF"; title: MessageKey; body: MessageKey; art?: string }
const copy: Partial<Record<WearKind, Copy>> = {
  [Kind.decoration]: { link: "aFR/EI", title: "JI7uhc", body: "5XvsdZ", art: "2fd9dc63d23dcb51a4b7b8f909b0d63df0e834220eb50c2a879d48bed16c3e3a.png" },
  [Kind.effect]: { link: "eWNONM", title: "sYm15X", body: "Hza+Bu", art: "6326cf60bce2b7971476c1ef3f126eaab52fdc65113b2ce596dc6f560adabc4f.png" },
  [Kind.nameplate]: { link: "G6b8TF", title: "k7UN4k", body: "0/QPxO" },
};

export function WearUpsell({ kind, onClose }: { kind: WearKind; onClose(): void }) {
  const text = copy[kind];
  if (!text) return null;
  const open = () => openModal((close) => <IllustratedModal title={t(text.title)} subtitle={t(text.body)} graphic={text.art && proxied(content + text.art)} onClose={close} footer={<>
    <Button variant="secondary" onClick={() => { close(); onClose(); closeSettings(); navigate("/store"); }}>{t("PcTCB7")}</Button>
    <Button icon={NitroWheelIcon} onClick={() => { close(); openNitroPurchase(); }}>{t("pj0XBN")}</Button>
  </>}>{kind !== Kind.nameplate && <NitroAffinity />}</IllustratedModal>);
  return <div className="wearUpsell">
    <NitroWheelIcon size="md" />
    <Text variant="body-md/medium">{tx(text.link, { $link: (children, key) => <Anchor key={key} onClick={open}>{children}</Anchor> })}</Text>
  </div>;
}
