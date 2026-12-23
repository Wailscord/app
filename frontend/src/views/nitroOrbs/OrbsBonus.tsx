import { Button } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { getLocale, t } from "@/i18n";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { openModal } from "@/views/menus/shared";
import { closeSettings } from "@/views/settings/store";

const art = "https://cdn.discordapp.com/assets/content/d10c8e811697992fc3186c034d2767ec2c93ab49f8c742eb640f4bd1b10a0c8e.svg";

export function openOrbsBonus(amount: number) {
  const orbAmount = amount.toLocaleString(getLocale());
  openModal((close) => {
    const go = (path: string) => { close(); closeSettings(); navigate(path); };
    return <IllustratedModal title={t("O2/Bj8", { orbAmount })} subtitle={t("qiZPb6", { orbAmount })} graphic={proxied(art)} onClose={close} footer={<>
      <Button variant="secondary" onClick={() => go("/store")}>{t("AnlV9W")}</Button>
      <Button onClick={() => go("/shop?tab=orbs")}>{t("OhOWfI")}</Button>
    </>} />;
  });
}
