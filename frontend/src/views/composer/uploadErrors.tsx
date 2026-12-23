import { Button } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { t, tx } from "@/i18n";
import { proxied } from "@/platform/native";
import { refreshed } from "@/stores/copyRefresh";
import { getCurrentUser } from "@/stores";
import { limitLabel, maximumBatchMB, sizeHelp, type FileProblem } from "@/views/forum/files";
import { openAlert } from "@/views/menus/alert";
import { navigate } from "@/router";
import { openModal } from "@/views/menus/shared";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { NitroButton, NitroOfferBanner } from "@/views/nitroSubscription/NitroOffer";
import { openSettings } from "@/views/settings/store";
import "./uploadErrors.css";

const video = "https://cdn.discordapp.com/assets/content/951fb14c4f181e23caa1730b070ffd1b04bf13850e686221fc596c3d7fd7b234.mov";

function openLargeFileOffer(maxMB: number) {
  openModal((close) => <IllustratedModal className="largeFileOffer" title={t("9C+41g")} graphic={undefined} onClose={close}
    subtitle={t("+R2TzS", { maxSize: limitLabel(maxMB), premiumMaxSize: limitLabel(maximumBatchMB()) })}
    footer={<>
      <Button variant="secondary" onClick={() => { close(); openSettings("nitro"); }}>{t("ZnqyZ2")}</Button>
      <NitroButton onClick={() => { close(); openNitroPurchase(); }}>{t("pj0XBN")}</NitroButton>
    </>}>
    <video aria-hidden src={proxied(video)} autoPlay loop muted playsInline />
    <NitroOfferBanner>{tx("F4qoD7", { planName: t("lG6a5x"), premiumMaxSize: limitLabel(maximumBatchMB()),
      $link: (label, key) => <button key={key} type="button" onClick={() => { close(); navigate("/store"); }}>{label}</button> })}</NitroOfferBanner>
  </IllustratedModal>);
}

export function openUploadError({ title, help, overMB }: FileProblem) {
  if (overMB != null && getCurrentUser()?.premium_type !== 2) return openLargeFileOffer(overMB);
  openAlert({ title, body: help, confirmText: t("NX+WJN") });
}

export function uploadProblem(code: number | undefined, maxMB: number): FileProblem | undefined {
  const failed = t(refreshed("B3vFdU", "srWQky"));
  switch (code) {
    case 40005: return { title: t("/tGlcj"), help: sizeHelp(maxMB) };
    case 30015: return { title: t("wOr6hB"), help: t("qqyp/e", { limit: 10 }) };
    case 40006: return { title: failed, help: t("9ZpT2C") };
    case 50046: return { title: failed, help: t("zMEjJg") };
    case 30053: return { title: failed, help: t("DYFPg2", { maxSizeMb: 500 }) };
    case 50146: return { title: failed, help: t("bQldfH") };
    case 50013: return { title: failed, help: t("zl4Weq") };
  }
}
