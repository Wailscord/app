import { cx, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { NitroButton } from "@/views/nitroSubscription/NitroOffer";

export function NitroPill({ text, visible, onOpen }: { text: "gMVjeS" | "eontIh" | "tw/SSq"; visible: boolean; onOpen(): void }) {
  return <div className={cx("emojiNitroPill", visible && "shown")} inert={!visible}>
    <Text variant="body-sm/medium" color="text-strong">{tx(text, { nitroTierName: t("Ipxkog"),
      $link: (children, key) => <button key={key} type="button" className="anchor" onClick={onOpen}>{children}</button> })}</Text>
    <NitroButton size="small" short onClick={onOpen}>{t("BmJkbd")}</NitroButton>
  </div>;
}
