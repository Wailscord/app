import { Button, Modal, Text, Tooltip } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t, tx, type TagHandler } from "@/i18n";
import { NitroWheelIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { useExperimentBucket } from "@/stores/experiments";
import { navigate } from "@/router";
import { openModal } from "@/views/menus/shared";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { NitroButton, NitroOfferBanner } from "@/views/nitroSubscription/NitroOffer";
import { openSettings } from "@/views/settings/store";
import { draftFileAction } from "./submit";

const art = "/assets/content/71434d6165d424a507d31be66e432476085b844eb057084509afb67c43deb129.svg";

function link(onClick: () => void): TagHandler {
  return (label, key) => <button key={key} type="button" className="messageLengthLink wc-focus-ring" onClick={onClick}>{label}</button>;
}

export function showLongerMessages(attach?: () => void) {
  openModal((close) => <Modal paddingSize="lg" className="messageLengthModal" onClose={close}
    title={<><img src={proxied(art)} alt="" />{t(attach ? "TZT3sJ" : "SeL3ec")}</>}
    footer={<>
      <Button variant="secondary" onClick={() => { close(); attach?.(); }}>{t(attach ? "Fnsb1t" : "13/7kX")}</Button>
      <NitroButton onClick={() => { close(); openNitroPurchase(); }}>{t("pj0XBN")}</NitroButton>
    </>}>
    <div className="body-md/normal">{tx(attach ? "QhcEAL" : "AVVUse", {
      maxLength: 2000, $link: link(() => { close(); openSettings("nitro"); }),
    })}</div>
    <NitroOfferBanner>{tx("GUHtE3", { premiumMaxMessageLength: 4000, $link: link(() => { close(); navigate("/store"); }) })}</NitroOfferBanner>
  </Modal>);
}

export function showMessageLimit(channel: Channel, currentLength: number, maxLength: number, canAttach: boolean) {
  if (maxLength === 2000 && canAttach) {
    const attach = draftFileAction(channel, "limit");
    if (attach) return showLongerMessages(attach);
  }
  openModal((close) => <Modal title={t("l8rYLt")} size="small" onClose={close} footer={<Button onClick={close}>{t("BddRzS")}</Button>}>
    <Text variant="body-md/normal">{t("FfjF15", { maxLength, currentLength })}</Text>
  </Modal>);
}

function LengthNudge({ refresh }: { refresh: boolean }) {
  const values = { $link: link(() => showLongerMessages()) };
  if (refresh) return <div className="messageLengthBanner">
    <Text variant="body-sm/normal">{tx("dDIU0a", values)}</Text>
    <NitroButton size="small" onClick={() => openNitroPurchase()}>{t("pj0XBN")}</NitroButton>
  </div>;
  return <div className="messageLengthNudge">
    <NitroWheelIcon width={18} height={18} />
    <Text variant="body-sm/normal">{tx("BNAIBU", values)}</Text>
  </div>;
}

export function CharacterCount({ remaining, maximum, selectOverflow }: { remaining: number; maximum?: number; selectOverflow?: () => void }) {
  const refresh = useExperimentBucket("2026-12-word-count-upsell-brand-refresh") === 1 && maximum === 2000;
  const flair = maximum === 4000 && remaining < 2000 && remaining >= 0;
  const showNumber = maximum == null || remaining <= maximum / 10;
  const description = t("qH8uFW", { count: remaining });
  const tooltip = remaining < 0 ? t("YSRIqa") : remaining === 0 ? t("tU6YQ7") : description;
  return <div className="characterCount" data-refresh={refresh || undefined}>
    <div className="flairContainer">
      {flair && <Tooltip text={t("vcvHa0", { maxLength: maximum })}>
        <span className="premiumFlair"><NitroWheelIcon size="md" /></span>
      </Tooltip>}
      {showNumber && <Tooltip text={tooltip} labelChild={false}>
        {remaining < 0 && selectOverflow
          ? <button type="button" className="characterCountSelect body-sm/semibold wc-focus-ring" onClick={selectOverflow}
              aria-label={t("t3256f", { count: remaining })}>{remaining}</button>
          : <span aria-hidden className="body-sm/semibold" style={{ color: remaining >= 0 ? "var(--text-default)" : "var(--text-feedback-critical)", fontVariantNumeric: "tabular-nums" }}>{remaining}</span>}
      </Tooltip>}
    </div>
    <span className="hiddenVisually" aria-live="polite">{description}</span>
    {maximum === 2000 && <LengthNudge refresh={refresh} />}
  </div>;
}
