import { Button, Modal, closeContextMenu } from "@/components/common";
import { t, tx, type MessageKey } from "@/i18n";
import { DiscordAPIError } from "@/stores/actions/messages";
import { openModal } from "@/views/menus/shared";
import { openSettings } from "@/views/settings/store";

const ERRORS: Record<number, MessageKey> = {
  30002: "tnBalD", 80007: "VNLneq", 40068: "EouHwv", 340007: "EouHwv", 30059: "sIGo1i", 30078: "k1K15p",
};

export function requestErrorText(error: DiscordAPIError, discordTag: string) {
  return error.code === 80000 ? tx("Oxe6Ur", { discordTag }) : t(ERRORS[error.code ?? 0] ?? "paDJBM");
}

function details(error: unknown, tag: string, block: boolean) {
  const okay = { confirm: t("BddRzS") };
  if (!(error instanceof DiscordAPIError)) return { title: t(block ? "R0RpRX" : "6moJ8s"), body: t("VQeOps"), ...okay };
  if (error.status === 429) return block ? { title: t("Whhv4w"), body: t("GX91jv"), ...okay }
    : { title: t("3D5eox"), body: t("TuJriJ"), confirm: t("DppXIx") };
  if (error.status === 403 && error.code === 40002) {
    return { title: t("Gqf33E"), body: t("GHOBdx"), confirm: t("HbTSE6"), action: () => openSettings("account") };
  }
  const body = error.status >= 500 ? t("Bm7DFg") : block ? t(error.code === 30059 ? "sIGo1i" : "fEptJP") : requestErrorText(error, tag);
  return { title: t(block ? "R0RpRX" : "6moJ8s"), body, ...okay };
}

export function gameRequestError(error: unknown) {
  const body = error instanceof DiscordAPIError && error.body?.message || t("fEptJP");
  openModal((close) => <Modal size="small" title={t("328j/I")} subtitle={body} onClose={close}
    footer={<Button autoFocus onClick={close}>{t("BddRzS")}</Button>} />);
}

export function showRequestError(error: unknown, tag: string, block: boolean) {
  const { title, body, confirm, action } = details(error, tag, block);
  closeContextMenu();
  openModal((close) => <Modal size="small" title={title} subtitle={body} onClose={close}
    footer={<Button autoFocus onClick={() => { close(); action?.(); }}>{confirm}</Button>} />);
}
