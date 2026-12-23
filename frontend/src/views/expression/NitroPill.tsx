import { Button, cx, Text } from "@/components/common";
import { t, tx } from "@/i18n";

export function NitroPill({ text, visible, onOpen }: { text: "gMVjeS" | "eontIh"; visible: boolean; onOpen(): void }) {
  return <div className={cx("emojiNitroPill", visible && "shown")} inert={!visible}>
    <Text variant="body-sm/medium">{tx(text, { nitroTierName: t("Ipxkog"),
      $link: (children, key) => <button key={key} type="button" className="anchor" onClick={onOpen}>{children}</button> })}</Text>
    <Button size="small" onClick={onOpen}>{t("BmJkbd")}</Button>
  </div>;
}
