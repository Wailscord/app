import { Button } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { NitroWheelIcon } from "@/icons";
import { dispatchHeaderShortcut } from "@/keybinds";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { DiscordAPIError } from "@/stores/actions/messages";
import { scheduledLimit } from "@/stores/scheduledMessages";
import { getCurrentUser } from "@/stores/user";
import { openAlert } from "@/views/menus/alert";
import { openModal } from "@/views/menus/shared";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { saveSetting } from "@/views/settings/prefs";

const art = "https://cdn.discordapp.com/assets/content/b8a8fb7e259ff2d910efca1e5ad38dd31166db4c3670c93bcb481eec74d99fc4.svg";

function openLimitOffer() {
  const premiumMax = String(scheduledLimit(2));
  openModal((close) => <IllustratedModal title={t("GNoaxo", { premiumMax })} subtitle={t("YnsakI", { premiumMax })} graphic={proxied(art)} onClose={close}
    footer={<>
      <Button variant="secondary" onClick={() => { close(); navigate("/store"); }}>{t("PcTCB7")}</Button>
      <Button variant="expressive" icon={NitroWheelIcon} onClick={() => { close(); openNitroPurchase(); }}>{t("pj0XBN")}</Button>
    </>} />);
}

export function explainScheduleFailure(error: unknown) {
  if (!(error instanceof DiscordAPIError)) return false;
  if (error.code !== 640003) {
    showToast(t("PsJmUe", { error: error.message }), { kind: "error" });
    return true;
  }
  const max = scheduledLimit(getCurrentUser()?.premium_type);
  if (max < scheduledLimit(2)) openLimitOffer();
  else openAlert({
    title: t("RLdUVh"), body: t("3AMt7r", { max }), cancelText: t("BddRzS"), confirmText: t("lv6bDa"),
    onConfirm() {
      saveSetting(["inbox", "currentTab"], "INBOX_TAB_SCHEDULED");
      dispatchHeaderShortcut("inbox");
    },
  });
  return true;
}
