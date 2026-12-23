import type { ReactNode } from "react";
import { Anchor, Button } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { t, tx, type MessageKey } from "@/i18n";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { openModal } from "@/views/menus/shared";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { closeSettings, openSettings } from "@/views/settings/store";
import { NitroButton } from "./NitroOffer";

const content = "https://cdn.discordapp.com/assets/content/";

interface UpsellProps { title: MessageKey; subtitle: ReactNode; graphic: ReactNode; secondary: MessageKey; onSecondary?(): void; onClose(): void }
function NitroUpsell({ title, subtitle, graphic, secondary, onSecondary, onClose }: UpsellProps) {
  return <IllustratedModal title={t(title)} subtitle={subtitle} graphic={graphic} onClose={onClose} footer={<>
    <Button variant="secondary" onClick={() => { onClose(); onSecondary?.(); }}>{t(secondary)}</Button>
    <NitroButton onClick={() => { onClose(); openNitroPurchase(); }}>{t("pj0XBN")}</NitroButton>
  </>} />;
}

export function openSuperReactionUpsell() {
  openModal((close) => <NitroUpsell title="N4SCJ0" graphic={proxied("/assets/ac8ab79ce1412299.gif")} secondary="f3Pet9" onClose={close}
    subtitle={tx("JmbS+T", { $link: (label, key) => <Anchor key={key} onClick={() => { close(); openSettings("nitro"); }}>{label}</Anchor> })} />);
}
export function openStreamQualityUpsell() {
  openModal((close) => <NitroUpsell title="ewxv3J" subtitle={t("qlsCDB")} secondary="ZnqyZ2" onClose={close} onSecondary={() => navigate("/store")}
    graphic={<video autoPlay loop muted playsInline aria-hidden src={proxied(`${content}e9f3bfe2ad22ab1d7d5b5fb99c6c4af10b09eba8465b7afab2edc902fdf5feb5.mov`)} />} />);
}
export function openProfileUpsell() {
  openModal((close) => <NitroUpsell title="reVc0M" subtitle={t("KckEj7")} graphic={proxied(`${content}47cc9b4a38d020f9f0bf747920f0a9b0d02109a9eb9a15510e7a08b7fb106350.svg`)}
    secondary="PcTCB7" onClose={close} onSecondary={() => { closeSettings(); navigate("/store"); }} />);
}
