import { Button, Modal } from "@/components/common";
import { t, tx } from "@/i18n";
import { openModal } from "@/views/menus/shared";
import { saveSetting } from "@/views/settings/prefs";
import { openSettings } from "@/views/settings/store";

export function openLegacyInputNotice() {
  openModal((close) => <Modal title={t("G9HG5O")} onClose={close} subtitle={tx("ZtUieE", {
    openSettingsHook: (children, key) => <button key={key} type="button" className="textLink" onClick={() => { close(); openSettings("appearance"); }}>{children}</button>,
  })} footer={<Button onClick={() => { saveSetting(["textAndImages", "useLegacyChatInput"], false); close(); }}>{t("VdzwlA")}</Button>} />);
}
