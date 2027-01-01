import { cx, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { nitroWishlistSku } from "@/stores/actions/wishlist";
import { NitroButton } from "@/views/nitroSubscription/NitroOffer";
import { WishlistButton } from "@/views/profile/WishlistButton";

export function NitroPill({ text, visible, onOpen }: { text: "gMVjeS" | "eontIh" | "tw/SSq"; visible: boolean; onOpen(): void }) {
  return <div className={cx("emojiNitroPill", visible && "shown")} inert={!visible}>
    <Text variant="body-sm/medium" color="text-strong">{tx(text, { nitroTierName: t("Ipxkog"),
      $link: (children, key) => <button key={key} type="button" className="anchor" onClick={onOpen}>{children}</button> })}</Text>
    <div className={cx("nitroPillWish", text === "tw/SSq" && "theme-dark")}><WishlistButton skuId={nitroWishlistSku} productName={t("lG6a5x")} size="sm" /></div>
    <NitroButton size="small" short onClick={onOpen}>{t("BmJkbd")}</NitroButton>
  </div>;
}
